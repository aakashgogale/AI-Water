from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.auth_tenancy.security import create_ws_ticket
from app.modules.platform.service import audit
from app.modules.printing import apps, kot, printnode, service
from app.ratelimit import login_rate_limit
from app.timeutil import ist_day_start, utcnow

router = APIRouter(prefix="/v1/printing", tags=["KOT printing"])
agent_router = APIRouter(prefix="/v1/print-agent", tags=["KOT print devices"])

OWNER = require_roles(UserRole.OWNER)
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)
_bearer = HTTPBearer(auto_error=False)



def _not_found(what: str = "Printer") -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found")


def _printer_out(p: Dict[str, Any], agents: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    agent = agents.get(p.get("agent_id") or "")
    return {
        "id": str(p["_id"]), "name": p.get("name"), "enabled": p.get("enabled", True), "delivery": p.get("delivery", "agent"),
        "agent_id": p.get("agent_id"), "agent_name": agent.get("name") if agent else None,
        "agent_online": service.agent_online(agent) if agent else None,
        "transport": p.get("transport") or {}, "printnode_printer_id": p.get("printnode_printer_id"),
        "profile": kot.resolve_profile(p.get("profile")), "status": p.get("status") or "unknown",
        "last_error": p.get("last_error"), "last_status_at": p.get("last_status_at"),
    }


def _station_out(s: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(s["_id"]), "name": s.get("name"), "printer_id": s.get("printer_id"), "backup_printer_id": s.get("backup_printer_id"),
        "copies": s.get("copies", 1), "categories": s.get("categories") or [], "item_ids": s.get("item_ids") or [],
        "is_default": s.get("is_default", False),
    }


def _agent_out(a: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(a["_id"]), "name": a.get("name"), "platform": a.get("platform"), "version": a.get("version"),
        "online": service.agent_online(a), "last_seen_at": a.get("last_seen_at"), "discovered": a.get("discovered") or [],
    }


# ------------------------------------------------------------------ panel: overview and settings


@router.get("/overview")
async def overview(current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    cafe_id = current_user.cafe_id
    settings = await service.get_settings(db, cafe_id)
    agents = await db.print_agents.find({"cafe_id": cafe_id, "revoked": False}).sort("created_at", 1).to_list(50)
    agent_map = {str(a["_id"]): a for a in agents}
    printers = await service.list_printers(db, cafe_id)
    since = ist_day_start()
    failed = await db.print_jobs.count_documents({"cafe_id": cafe_id, "status": "failed", "created_at": {"$gte": since}})
    return {
        "settings": {**{k: settings[k] for k in service.DEFAULT_SETTINGS}, "printnode_connected": bool(settings.get("printnode_api_key"))},
        "printers": [_printer_out(p, agent_map) for p in printers],
        "stations": [_station_out(s) for s in await service.list_stations(db, cafe_id)],
        "agents": [_agent_out(a) for a in agents],
        "profiles": [{"key": k, **v} for k, v in kot.PROFILES.items()],
        "failed_today": failed,
        "apps": {"android": await apps.latest_android_app()},  # download link for the Android print app
    }


class SettingsPatch(BaseModel):
    auto_print: Optional[bool] = None
    trigger: Optional[Literal["accept", "create"]] = None
    void_kot: Optional[bool] = None
    show_prices: Optional[bool] = None
    printnode_api_key: Optional[str] = Field(default=None, max_length=200)  # "" disconnects
    bill_printer_id: Optional[str] = Field(default=None, max_length=40)  # "" = no bill printer chosen


@router.patch("/settings")
async def update_settings(data: SettingsPatch, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    patch = data.model_dump(exclude_none=True)
    if "printnode_api_key" in patch:
        key = patch["printnode_api_key"].strip()
        if key:
            try:
                await printnode.list_printers(key)
            except printnode.PrintNodeError as exc:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
            except Exception:
                raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Could not reach PrintNode. Try again.")
        patch["printnode_api_key"] = key or None
    if "bill_printer_id" in patch:
        pid = patch["bill_printer_id"].strip()
        if pid and not await db.printers.find_one({"_id": service._oid(pid), "cafe_id": current_user.cafe_id}, {"_id": 1}):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick one of this restaurant's printers.")
        patch["bill_printer_id"] = pid or None
    if patch:
        await db.print_settings.update_one(
            {"cafe_id": current_user.cafe_id}, {"$set": {**patch, "updated_at": utcnow()}, "$setOnInsert": {"cafe_id": current_user.cafe_id}}, upsert=True
        )
    return await overview(current_user, db)


@router.get("/printnode/printers")
async def printnode_printers(current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    key = (await service.get_settings(db, current_user.cafe_id)).get("printnode_api_key")
    if not key:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Connect PrintNode first.")
    try:
        return await printnode.list_printers(key)
    except printnode.PrintNodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


# ------------------------------------------------------------------ panel: printers


class Transport(BaseModel):
    type: Literal["tcp", "windows", "com", "bluetooth", "usb"]
    address: Optional[str] = Field(default=None, max_length=120)  # IP / host, COM port, Bluetooth MAC
    port: Optional[int] = Field(default=None, ge=1, le=65535)
    queue: Optional[str] = Field(default=None, max_length=200)    # Windows printer name
    baud: Optional[int] = Field(default=None, ge=1200, le=921600)


class Profile(BaseModel):
    model: str = kot.DEFAULT_PROFILE
    text_mode: Literal["auto", "text", "image"] = "auto"
    cutter: bool = True
    beeper: bool = True
    dots: Optional[int] = Field(default=None, ge=200, le=1000)
    cpl: Optional[int] = Field(default=None, ge=24, le=80)
    codepage: Literal["cp437", "cp858", "cp850", "cp1252"] = "cp437"


class PrinterIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    delivery: Literal["agent", "printnode"] = "agent"
    agent_id: Optional[str] = None
    transport: Optional[Transport] = None
    printnode_printer_id: Optional[int] = None
    profile: Profile = Field(default_factory=Profile)
    enabled: bool = True


async def _check_printer(db, cafe_id: str, data: PrinterIn) -> None:
    if data.profile.model not in kot.PROFILES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown printer model.")
    if data.delivery == "agent":
        if not data.agent_id or not data.transport:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick the device this printer is connected to, and how.")
        agent = await db.print_agents.find_one({"_id": service._oid(data.agent_id), "cafe_id": cafe_id, "revoked": False})
        if not agent:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That print device is not paired with this restaurant.")
        t = data.transport
        if t.type == "tcp" and not t.address:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter the printer's IP address.")
        if t.type == "windows" and not t.queue:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick the Windows printer.")
        if t.type in ("com", "bluetooth") and not t.address:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick the port or Bluetooth printer.")
    elif not data.printnode_printer_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick the PrintNode printer.")


def _printer_doc(data: PrinterIn) -> Dict[str, Any]:
    doc = data.model_dump()
    if doc.get("transport") and doc["transport"]["type"] == "tcp" and not doc["transport"].get("port"):
        doc["transport"]["port"] = 9100
    if data.delivery == "printnode":
        doc["agent_id"] = None
        doc["transport"] = None
    return doc


async def _overview_printer(db, cafe_id: str, printer_id) -> Dict[str, Any]:
    p = await db.printers.find_one({"_id": service._oid(str(printer_id)), "cafe_id": cafe_id})
    agents = {str(a["_id"]): a for a in await db.print_agents.find({"cafe_id": cafe_id}).to_list(50)}
    return _printer_out(p, agents)


@router.post("/printers")
async def add_printer(data: PrinterIn, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _check_printer(db, current_user.cafe_id, data)
    if await db.printers.count_documents({"cafe_id": current_user.cafe_id}) >= 30:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A restaurant can have up to 30 printers.")
    res = await db.printers.insert_one({**_printer_doc(data), "cafe_id": current_user.cafe_id, "status": "unknown", "created_at": utcnow()})
    await audit(db, current_user, "printer.added", "printer", str(res.inserted_id), {"name": data.name, "delivery": data.delivery})
    return await _overview_printer(db, current_user.cafe_id, res.inserted_id)


@router.put("/printers/{printer_id}")
async def update_printer(printer_id: str, data: PrinterIn, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _check_printer(db, current_user.cafe_id, data)
    res = await db.printers.update_one(
        {"_id": service._oid(printer_id), "cafe_id": current_user.cafe_id}, {"$set": {**_printer_doc(data), "updated_at": utcnow()}}
    )
    if not res.matched_count:
        raise _not_found()
    return await _overview_printer(db, current_user.cafe_id, printer_id)


@router.delete("/printers/{printer_id}")
async def delete_printer(printer_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    res = await db.printers.delete_one({"_id": service._oid(printer_id), "cafe_id": current_user.cafe_id})
    if not res.deleted_count:
        raise _not_found()
    await db.print_stations.update_many({"cafe_id": current_user.cafe_id, "printer_id": printer_id}, {"$set": {"printer_id": None}})
    await db.print_stations.update_many({"cafe_id": current_user.cafe_id, "backup_printer_id": printer_id}, {"$set": {"backup_printer_id": None}})
    await db.print_settings.update_one({"cafe_id": current_user.cafe_id, "bill_printer_id": printer_id}, {"$set": {"bill_printer_id": None}})
    await db.print_jobs.update_many(
        {"cafe_id": current_user.cafe_id, "printer_id": printer_id, "status": "queued"}, {"$set": {"status": "cancelled"}}
    )
    await audit(db, current_user, "printer.removed", "printer", printer_id, {})
    return {"removed": True}


@router.post("/printers/{printer_id}/test")
async def test_print(printer_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    printer = await db.printers.find_one({"_id": service._oid(printer_id), "cafe_id": current_user.cafe_id})
    if not printer:
        raise _not_found()
    job = await service.create_job(
        db, current_user.cafe_id, printer, kot.test_doc(printer.get("name") or "Printer"),
        kind="test", key=f"test:{printer_id}:{utcnow().timestamp()}",
    )
    return service.public_job(job)


@router.get("/printers/{printer_id}/preview.png")
async def printer_preview(printer_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    printer = await db.printers.find_one({"_id": service._oid(printer_id), "cafe_id": current_user.cafe_id})
    if not printer:
        raise _not_found()
    png = kot.preview_png(kot.test_doc(printer.get("name") or "Printer"), kot.resolve_profile(printer.get("profile")))
    return Response(content=png, media_type="image/png")


@router.get("/preview.png")
async def model_preview(model: str = Query(kot.DEFAULT_PROFILE), current_user: StaffUserResponse = Depends(STAFF)):
    if model not in kot.PROFILES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown printer model.")
    png = kot.preview_png(kot.test_doc("Kitchen"), kot.resolve_profile({"model": model}))
    return Response(content=png, media_type="image/png")


# ------------------------------------------------------------------ panel: stations


class StationIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    printer_id: Optional[str] = None
    backup_printer_id: Optional[str] = None
    copies: int = Field(default=1, ge=1, le=5)
    categories: List[str] = Field(default_factory=list, max_length=100)
    item_ids: List[str] = Field(default_factory=list, max_length=500)
    is_default: bool = False


async def _check_station(db, cafe_id: str, data: StationIn) -> None:
    for pid in (data.printer_id, data.backup_printer_id):
        if pid and not await db.printers.find_one({"_id": service._oid(pid), "cafe_id": cafe_id}, {"_id": 1}):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pick one of this restaurant's printers.")
    if data.backup_printer_id and data.backup_printer_id == data.printer_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The backup printer must be a different printer.")


async def _save_station(db, cafe_id: str, data: StationIn, station_id: Optional[str]) -> str:
    doc = {**data.model_dump(), "categories": [c.strip() for c in data.categories if c.strip()], "updated_at": utcnow()}
    if data.is_default:
        await db.print_stations.update_many({"cafe_id": cafe_id}, {"$set": {"is_default": False}})
    if station_id:
        res = await db.print_stations.update_one({"_id": service._oid(station_id), "cafe_id": cafe_id}, {"$set": doc})
        if not res.matched_count:
            raise _not_found("Station")
        return station_id
    if not await db.print_stations.count_documents({"cafe_id": cafe_id}):
        doc["is_default"] = True  # the first station catches every dish not routed elsewhere
    res = await db.print_stations.insert_one({**doc, "cafe_id": cafe_id, "created_at": utcnow()})
    return str(res.inserted_id)


@router.post("/stations")
async def add_station(data: StationIn, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _check_station(db, current_user.cafe_id, data)
    if await db.print_stations.count_documents({"cafe_id": current_user.cafe_id}) >= 20:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A restaurant can have up to 20 stations.")
    sid = await _save_station(db, current_user.cafe_id, data, None)
    return _station_out(await db.print_stations.find_one({"_id": service._oid(sid)}))


@router.put("/stations/{station_id}")
async def update_station(station_id: str, data: StationIn, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    await _check_station(db, current_user.cafe_id, data)
    await _save_station(db, current_user.cafe_id, data, station_id)
    return _station_out(await db.print_stations.find_one({"_id": service._oid(station_id)}))


@router.delete("/stations/{station_id}")
async def delete_station(station_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    station = await db.print_stations.find_one_and_delete({"_id": service._oid(station_id), "cafe_id": current_user.cafe_id})
    if not station:
        raise _not_found("Station")
    if station.get("is_default"):
        nxt = await db.print_stations.find_one({"cafe_id": current_user.cafe_id}, sort=[("created_at", 1)])
        if nxt:
            await db.print_stations.update_one({"_id": nxt["_id"]}, {"$set": {"is_default": True}})
    return {"removed": True}


# ------------------------------------------------------------------ panel: devices (pairing)


@router.post("/pairing-code")
async def pairing_code(current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    return await service.create_pairing_code(db, current_user.cafe_id, current_user.id)


@router.delete("/agents/{agent_id}")
async def revoke_agent(agent_id: str, current_user: StaffUserResponse = Depends(OWNER), db=Depends(get_database)):
    res = await db.print_agents.update_one(
        {"_id": service._oid(agent_id), "cafe_id": current_user.cafe_id}, {"$set": {"revoked": True, "revoked_at": utcnow()}}
    )
    if not res.matched_count:
        raise _not_found("Device")
    await db.printers.update_many({"cafe_id": current_user.cafe_id, "agent_id": agent_id}, {"$set": {"enabled": False}})
    await audit(db, current_user, "print_agent.revoked", "print_agent", agent_id, {})
    return {"revoked": True}


# ------------------------------------------------------------------ panel: jobs and reprints


@router.get("/jobs")
async def list_jobs(
    order_id: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    limit: int = Query(default=100, ge=1, le=200),
    current_user: StaffUserResponse = Depends(STAFF),
    db=Depends(get_database),
):
    query: Dict[str, Any] = {"cafe_id": current_user.cafe_id}
    if order_id:
        query["order_id"] = order_id
    if status_filter:
        query["status"] = status_filter
    jobs = await db.print_jobs.find(query, {"payload_b64": 0}).sort("created_at", -1).to_list(limit)
    return [service.public_job(j) for j in jobs]


@router.get("/jobs/{job_id}/preview.png")
async def job_preview(job_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    job = await db.print_jobs.find_one({"_id": service._oid(job_id), "cafe_id": current_user.cafe_id})
    if not job:
        raise _not_found("Print job")
    printer = await db.printers.find_one({"_id": service._oid(job.get("printer_id") or "")}) or {}
    return Response(content=kot.preview_png(job.get("doc") or {}, kot.resolve_profile(printer.get("profile"))), media_type="image/png")


@router.post("/jobs/{job_id}/retry")
async def retry_job(job_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    job = await db.print_jobs.find_one_and_update(
        {"_id": service._oid(job_id), "cafe_id": current_user.cafe_id, "status": {"$in": ["failed", "cancelled"]}},
        {"$set": {"status": "queued", "queued_at": utcnow(), "not_before": None, "attempts": 0, "updated_at": utcnow()}},
        return_document=True,
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only a failed print can be retried.")
    await service.dispatch(db, job)
    return service.public_job(job)


@router.post("/orders/{order_id}/reprint")
async def reprint(order_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    order = await db.orders.find_one({"_id": service._oid(order_id), "cafe_id": current_user.cafe_id})
    if not order:
        raise _not_found("Order")
    # Pressing Print again while the KOT is still on its way only queues a duplicate that comes out with it.
    pending = await service.kot_in_flight(db, current_user.cafe_id, order_id)
    if pending:
        label = f"KOT #{pending['kot_no']}" if pending.get("kot_no") else "The KOT"
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{label} is still printing. Give it a few seconds; it retries by itself if the printer doesn't answer.",
        )
    # The first KOT for an order (automatic printing off, or added after the order) is a normal one, not a REPRINT.
    printed = await db.print_jobs.find_one({"cafe_id": current_user.cafe_id, "order_id": order_id, "kind": "kot"}, {"_id": 1})
    jobs = await service.print_order(db, current_user.cafe_id, order, reprint=bool(printed))
    if not jobs:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No printer is set up for this order's dishes. Add one under Printers.")
    await audit(db, current_user, "kot.reprinted", "order", order_id, {"jobs": len(jobs)})
    return [service.public_job(j) for j in jobs]


@router.post("/orders/{order_id}/bill")
async def print_order_bill(order_id: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Prints this order's bill on the bill printer (same bill number and amounts as the on-screen bill)."""
    order = await db.orders.find_one({"_id": service._oid(order_id), "cafe_id": current_user.cafe_id})
    if not order:
        raise _not_found("Order")
    try:
        job = await service.print_order_bill(db, current_user.cafe_id, order)
    except service.NoBillPrinter as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return service.public_job(job)


@router.post("/tables/{number}/bill")
async def print_table_bill(number: str, current_user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Prints one bill for everything the table has open: paid, due and the GST split."""
    try:
        job = await service.print_table_bill(db, current_user.cafe_id, number)
    except service.NoBillPrinter as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return service.public_job(job)


# ------------------------------------------------------------------ print devices (Print Bridge / Android app)


class PairIn(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    name: str = Field(default="Print device", max_length=60)
    platform: Literal["windows", "android", "linux", "mac", "other"] = "other"
    version: Optional[str] = Field(default=None, max_length=30)


@agent_router.post("/pair", dependencies=[Depends(login_rate_limit)])
async def pair(data: PairIn, db=Depends(get_database)):
    result = await service.pair_agent(db, data.code, data.name, data.platform, data.version)
    if not result:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That code is wrong or has expired. Make a new one in the panel under Printers.")
    return result


async def current_agent(credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer), db=Depends(get_database)):
    agent = await service.agent_from_token(db, credentials.credentials if credentials else "")
    if not agent:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This device is not paired, or was removed in the panel.")
    return agent


class Discovered(BaseModel):
    type: Literal["tcp", "windows", "com", "bluetooth", "usb"]
    name: Optional[str] = Field(default=None, max_length=200)
    address: Optional[str] = Field(default=None, max_length=120)
    port: Optional[int] = None
    queue: Optional[str] = Field(default=None, max_length=200)


class PrinterStatus(BaseModel):
    printer_id: str
    status: Literal["online", "offline", "error", "unknown"]
    error: Optional[str] = Field(default=None, max_length=200)


class HeartbeatIn(BaseModel):
    version: Optional[str] = Field(default=None, max_length=30)
    platform: Optional[str] = Field(default=None, max_length=20)
    discovered: Optional[List[Discovered]] = Field(default=None, max_length=100)
    statuses: List[PrinterStatus] = Field(default_factory=list, max_length=50)


@agent_router.post("/heartbeat")
async def agent_heartbeat(data: HeartbeatIn, agent=Depends(current_agent), db=Depends(get_database)):
    body = data.model_dump()
    if data.discovered is None:
        body["discovered"] = None
    return await service.heartbeat(db, agent, body)


@agent_router.get("/jobs")
async def agent_jobs(agent=Depends(current_agent), db=Depends(get_database)):
    return await service.take_jobs(db, agent)


class AckIn(BaseModel):
    ok: bool
    error: Optional[str] = Field(default=None, max_length=300)


@agent_router.post("/jobs/{job_id}/ack")
async def agent_ack(job_id: str, data: AckIn, agent=Depends(current_agent), db=Depends(get_database)):
    if not await service.ack_job(db, agent, job_id, data.ok, data.error):
        raise _not_found("Print job")
    return {"ok": True}


@agent_router.post("/ws-ticket")
async def agent_ws_ticket(agent=Depends(current_agent)):
    return {"ticket": create_ws_ticket(cafe_id=agent["cafe_id"], role="print_agent", user_id=str(agent["_id"]))}
