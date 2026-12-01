"""
Purchasing (M5b): vendors, purchase orders, goods received (with the purchase invoice), the vendor ledger
(what is owed) and the reports that go with them.

    vendors          {cafe_id, name, name_lower, phone, gstin, address, archived}
    purchase_orders  {cafe_id, po_no, vendor_id, status: draft|sent|partly_received|received|cancelled,
                      lines: [{ingredient_id, qty_milli, amount_paise, received_milli}], total_paise, notes}
    goods_receipts   {cafe_id, grn_no, vendor_id, po_id?, invoice_no, invoice_date, lines: [{ingredient_id, qty_milli,
                      amount_paise}], tax_paise, total_paise, client_ref (unique), done}
    vendor_ledger    {cafe_id, vendor_id, kind: invoice|payment, amount_paise (+ owed / - paid), key (unique), ref}

Receiving is safe to retry: the receipt is saved first (unique client_ref); each stock posting and the vendor
invoice then have their own keys. A retry after a crash finishes the same receipt and posts nothing twice. A purchase
order's received quantities are recomputed from all its receipts, never incremented.
"""
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import HTTPException, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.inventory import service
from app.timeutil import utcnow


def _oid(value):
    return ObjectId(value) if isinstance(value, str) and ObjectId.is_valid(value) else value


async def next_no(db, cafe_id: str, key: str, prefix: str) -> str:
    doc = await db.counters.find_one_and_update({"cafe_id": cafe_id, "key": key}, {"$inc": {"seq": 1}},
                                                upsert=True, return_document=ReturnDocument.AFTER)
    return f"{prefix}-{int(doc['seq']):05d}"


async def get_vendor(db, cafe_id: str, vendor_id: str) -> Dict[str, Any]:
    vendor = await db.vendors.find_one({"_id": _oid(vendor_id), "cafe_id": cafe_id})
    if not vendor:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor not found")
    return vendor


async def outstanding(db, cafe_id: str, vendor_id: Optional[str] = None) -> Dict[str, int]:
    match: Dict[str, Any] = {"cafe_id": cafe_id}
    if vendor_id:
        match["vendor_id"] = vendor_id
    out: Dict[str, int] = {}
    async for row in db.vendor_ledger.aggregate([{"$match": match}, {"$group": {"_id": "$vendor_id", "sum": {"$sum": "$amount_paise"}}}]):
        out[row["_id"]] = int(row["sum"])
    return out


async def ledger_entry(db, cafe_id: str, vendor_id: str, kind: str, amount_paise: int, key: str, ref: Dict[str, Any], by: str) -> bool:
    try:
        await db.vendor_ledger.insert_one({"cafe_id": cafe_id, "vendor_id": vendor_id, "kind": kind, "amount_paise": int(amount_paise),
                                           "key": key, "ref": ref, "at": utcnow(), "by": by})
        return True
    except DuplicateKeyError:
        return False


# --------------------------------------------------------------------------- purchase orders

def po_view(po: Dict[str, Any], names: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(po["_id"]), "po_no": po.get("po_no"), "vendor_id": po.get("vendor_id"), "status": po.get("status"),
        "notes": po.get("notes") or "", "expected_on": po.get("expected_on"), "total_paise": po.get("total_paise", 0),
        "created_at": po.get("created_at"),
        "lines": [{**l, "name": names.get(l["ingredient_id"], ("?", "g"))[0],
                   "qty_text": service.show(l["qty_milli"], names.get(l["ingredient_id"], ("?", "g"))[1]),
                   "received_text": service.show(int(l.get("received_milli") or 0), names.get(l["ingredient_id"], ("?", "g"))[1])}
                  for l in po.get("lines") or []],
    }


async def refresh_po(db, cafe_id: str, po_id: str) -> Optional[Dict[str, Any]]:
    """Recomputes what has arrived against a purchase order from all its receipts, and its status."""
    po = await db.purchase_orders.find_one({"_id": _oid(po_id), "cafe_id": cafe_id})
    if not po:
        return None
    received: Dict[str, int] = {}
    async for grn in db.goods_receipts.find({"cafe_id": cafe_id, "po_id": str(po["_id"])}):
        for line in grn.get("lines") or []:
            received[line["ingredient_id"]] = received.get(line["ingredient_id"], 0) + int(line["qty_milli"])
    lines = []
    for line in po.get("lines") or []:
        got = min(received.pop(line["ingredient_id"], 0), int(line["qty_milli"])) if line["ingredient_id"] in received else 0
        lines.append({**line, "received_milli": got})
    new_status = po.get("status")
    if new_status != "cancelled":
        if lines and all(int(l["received_milli"]) >= int(l["qty_milli"]) for l in lines):
            new_status = "received"
        elif any(int(l["received_milli"]) > 0 for l in lines):
            new_status = "partly_received"
    await db.purchase_orders.update_one({"_id": po["_id"]}, {"$set": {"lines": lines, "status": new_status, "updated_at": utcnow()}})
    return await db.purchase_orders.find_one({"_id": po["_id"]})


# --------------------------------------------------------------------------- goods received

async def receive(db, cafe_id: str, data: Dict[str, Any], by: str) -> Dict[str, Any]:
    """Records goods received (with its invoice), or finishes one a crash interrupted. Safe to send twice."""
    existing = await db.goods_receipts.find_one({"cafe_id": cafe_id, "client_ref": data["client_ref"]})
    grn = existing
    if grn is None:
        doc = {**data, "cafe_id": cafe_id, "grn_no": await next_no(db, cafe_id, "grn_no", "GRN"),
               "received_at": utcnow(), "by": by, "done": False}
        try:
            res = await db.goods_receipts.insert_one(doc)
            doc["_id"] = res.inserted_id
            grn = doc
        except DuplicateKeyError:  # the same request, sent twice at once
            grn = await db.goods_receipts.find_one({"cafe_id": cafe_id, "client_ref": data["client_ref"]})
    gid = str(grn["_id"])
    for n, line in enumerate(grn.get("lines") or []):
        ingredient = await service.get_ingredient(db, cafe_id, line["ingredient_id"])
        await service.purchase(db, cafe_id, ingredient, int(line["qty_milli"]), int(line["amount_paise"]), f"grn:{gid}:{n}", by,
                               note=f"{grn['grn_no']}" + (f" · invoice {grn['invoice_no']}" if grn.get("invoice_no") else ""))
    await ledger_entry(db, cafe_id, grn["vendor_id"], "invoice", int(grn["total_paise"]), f"grn:{gid}",
                       {"grn_id": gid, "grn_no": grn["grn_no"], "invoice_no": grn.get("invoice_no")}, by)
    if grn.get("po_id"):
        await refresh_po(db, cafe_id, grn["po_id"])
    await db.goods_receipts.update_one({"_id": grn["_id"]}, {"$set": {"done": True}})
    return {**grn, "done": True, "already_recorded": existing is not None}


# --------------------------------------------------------------------------- reports

async def variance(db, cafe_id: str, start, end) -> List[Dict[str, Any]]:
    """Stock-count differences in the period, per ingredient: quantity and value (at the average cost then)."""
    names = {str(i["_id"]): (i.get("name"), i.get("base") or "g") async for i in db.ingredients.find({"cafe_id": cafe_id})}
    out = []
    async for row in db.stock_movements.aggregate([
        {"$match": {"cafe_id": cafe_id, "kind": "count", "at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": "$ingredient_id", "qty": {"$sum": "$qty_milli"}, "value": {"$sum": {"$multiply": ["$qty_milli", "$cost_mp"]}}, "counts": {"$sum": 1}}},
    ]):
        name, base = names.get(row["_id"], ("Removed ingredient", "g"))
        out.append({"ingredient_id": row["_id"], "name": name, "counts": row["counts"], "variance_milli": int(row["qty"]),
                    "variance_text": service.show(int(row["qty"]), base), "variance_paise": int(row["value"]) // 1_000_000})
    return sorted(out, key=lambda r: r["variance_paise"])


async def dead_stock(db, cafe_id: str, days: int) -> List[Dict[str, Any]]:
    """Ingredients in stock that no order has used in `days` days: money sitting on the shelf."""
    from datetime import timedelta

    since = utcnow() - timedelta(days=days)
    used = set(await db.stock_movements.distinct("ingredient_id", {"cafe_id": cafe_id, "kind": "sale", "at": {"$gte": since}}))
    out = []
    async for ing in db.ingredients.find({"cafe_id": cafe_id, "archived": {"$ne": True}, "on_hand_milli": {"$gt": 0}}):
        if str(ing["_id"]) in used:
            continue
        value = int(ing.get("on_hand_milli") or 0) * int(ing.get("avg_cost_mp") or 0) // 1_000_000
        out.append({"ingredient_id": str(ing["_id"]), "name": ing.get("name"), "on_hand_text": service.show(int(ing["on_hand_milli"]), ing.get("base") or "g"),
                    "value_paise": value, "last_movement_at": ing.get("last_movement_at")})
    return sorted(out, key=lambda r: -r["value_paise"])


async def purchases_by_vendor(db, cafe_id: str, start, end) -> List[Dict[str, Any]]:
    vendors = {str(v["_id"]): v.get("name") async for v in db.vendors.find({"cafe_id": cafe_id})}
    owed = await outstanding(db, cafe_id)
    out = []
    async for row in db.goods_receipts.aggregate([
        {"$match": {"cafe_id": cafe_id, "received_at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": "$vendor_id", "total": {"$sum": "$total_paise"}, "receipts": {"$sum": 1}}}]):
        out.append({"vendor_id": row["_id"], "name": vendors.get(row["_id"], "Removed vendor"), "receipts": row["receipts"],
                    "total_paise": int(row["total"]), "outstanding_paise": owed.get(row["_id"], 0)})
    return sorted(out, key=lambda r: -r["total_paise"])
