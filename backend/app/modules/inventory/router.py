"""Advanced inventory API (M5): raw materials, recipes, stock in/out, counts, ledger, costs. See service.py."""
import uuid
from datetime import datetime, time, timedelta, timezone
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from app.core import flags
from app.database import get_database
from app.modules.auth_tenancy.dependencies import require_roles
from app.modules.auth_tenancy.models import StaffUserResponse, UserRole
from app.modules.inventory import recipes as rcp
from app.modules.inventory import service, setup
from app.modules.inventory.units import BASES, UnitError, show, to_milli
from app.modules.platform.entitlements import gate
from app.modules.platform.service import audit
from app.timeutil import IST, utcnow

router = APIRouter(prefix="/v1/inventory", tags=["Inventory"])
STAFF = require_roles(UserRole.OWNER, UserRole.STAFF)


async def _on(db, user: StaffUserResponse, need_advanced: bool = True) -> None:
    if not await flags.flag_on(db, "inventory.advanced", user.cafe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Advanced inventory is not switched on for this restaurant")
    await gate(db, user, "inventory_advanced")
    if need_advanced and await service.mode(db, user.cafe_id) not in setup.TRACKING:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Choose Smart Simple or Full in Inventory → Setup first.")


def _qty(quantity, unit, ingredient) -> int:
    try:
        return to_milli(quantity, unit, ingredient.get("base") or "g", ingredient.get("pack_milli"))
    except UnitError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


def _who(user: StaffUserResponse) -> str:
    return user.name or user.email


# --------------------------------------------------------------------------- settings

class ModeRequest(BaseModel):
    mode: Literal["simple", "smart", "advanced"]


@router.get("/settings")
async def get_settings(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user, need_advanced=False)
    cafe = await db.cafes.find_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id}, {"inventory_auto_soldout": 1})
    return {"mode": await service.mode(db, user.cafe_id), "auto_sold_out": bool((cafe or {}).get("inventory_auto_soldout"))}


class AutoSoldOut(BaseModel):
    enabled: bool


@router.put("/auto-sold-out")
async def set_auto_sold_out(data: AutoSoldOut, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Dishes go sold out by themselves when a guarded ingredient can't cover one more portion (off by default)."""
    from app.modules.inventory import guard

    await _on(db, user)
    await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id},
                              {"$set": {"inventory_auto_soldout": data.enabled}})
    await audit(db, user, "inventory.auto_sold_out", "cafe", user.cafe_id, {"enabled": data.enabled})
    changed = await guard.refresh(db, user.cafe_id)  # switching off puts every auto-switched dish back
    return {"auto_sold_out": data.enabled, "dishes_changed": len(changed)}


@router.put("/settings")
async def set_mode(data: ModeRequest, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Portions per dish (simple), Smart Simple (key ingredients) or Full (advanced). Switching keeps all data."""
    await _on(db, user, need_advanced=False)
    await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id},
                              {"$set": {"inventory_mode": data.mode}})
    await audit(db, user, "inventory.mode", "cafe", user.cafe_id, {"mode": data.mode})
    return {"mode": data.mode}


# --------------------------------------------------------------------------- setup wizard (levels, key ingredients)

@router.get("/setup")
async def setup_status(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user, need_advanced=False)
    return await setup.status(db, user.cafe_id, await service.mode(db, user.cafe_id))


@router.get("/setup/suggestions")
async def key_suggestions(user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Up to 20 key ingredients worth tracking, each with why (cost used, or the dishes on the menu that need it)."""
    await _on(db, user, need_advanced=False)
    return await setup.suggestions(db, user.cafe_id)


class KeyItem(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    base: Literal["g", "ml", "pcs"] = "g"
    category: str = Field(default="", max_length=40)


class KeyItems(BaseModel):
    items: List[KeyItem] = Field(min_length=1, max_length=60)


@router.post("/setup/key-ingredients")
async def set_key_ingredients(data: KeyItems, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Marks these as key (tracked in Smart Simple), adding the ones that don't exist yet. Safe to send again."""
    await _on(db, user, need_advanced=False)
    now = utcnow()
    for item in data.items:
        name = item.name.strip()
        try:
            await db.ingredients.update_one(
                {"cafe_id": user.cafe_id, "name_lower": name.lower()},
                {"$set": {"key": True, "archived": False},
                 "$setOnInsert": {"name": name, "kind": "raw", "base": item.base, "category": item.category.strip(), "on_hand_milli": 0,
                                  "avg_cost_mp": 0, "created_at": now}},
                upsert=True)
        except DuplicateKeyError:  # two taps at once: the other one made it
            await db.ingredients.update_one({"cafe_id": user.cafe_id, "name_lower": name.lower()}, {"$set": {"key": True, "archived": False}})
    await audit(db, user, "inventory.key_ingredients", "cafe", user.cafe_id, {"names": [i.name for i in data.items]})
    return [service.ingredient_view(i) async for i in db.ingredients.find({"cafe_id": user.cafe_id, "key": True, "archived": {"$ne": True}}).sort("name_lower", 1)]


# --------------------------------------------------------------------------- ingredients

class IngredientIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["raw", "prep"] = "raw"
    base: Literal["g", "ml", "pcs"] = "g"
    category: str = Field(default="", max_length=40)
    pack_size: Optional[str] = Field(default=None, max_length=20)   # in the base's units, e.g. "500" (g)
    min_level: Optional[str] = Field(default=None, max_length=20)
    par_level: Optional[str] = Field(default=None, max_length=20)
    level_unit: Optional[str] = Field(default=None, max_length=10)  # unit of min/par, e.g. "kg"
    key: Optional[bool] = None  # tracked in Smart Simple (default: yes when the restaurant is on Smart Simple)


class IngredientPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    category: Optional[str] = Field(default=None, max_length=40)
    pack_size: Optional[str] = Field(default=None, max_length=20)
    min_level: Optional[str] = Field(default=None, max_length=20)
    par_level: Optional[str] = Field(default=None, max_length=20)
    level_unit: Optional[str] = Field(default=None, max_length=10)
    archived: Optional[bool] = None
    key: Optional[bool] = None
    guard: Optional[bool] = None  # auto sold-out watches this ingredient


def _levels(data, base: str) -> dict:
    out = {}
    unit = data.level_unit or base
    for field, key in (("min_level", "min_milli"), ("par_level", "par_milli")):
        value = getattr(data, field)
        if value is not None:
            out[key] = None if value == "" else _qty(value, unit, {"base": base})
    if data.pack_size is not None:
        out["pack_milli"] = None if data.pack_size == "" else _qty(data.pack_size, base, {"base": base})
    return out


@router.get("/ingredients")
async def list_ingredients(include_archived: bool = False, key_only: bool = False, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    query = {"cafe_id": user.cafe_id, **({} if include_archived else {"archived": {"$ne": True}}), **({"key": True} if key_only else {})}
    return [service.ingredient_view(i) async for i in db.ingredients.find(query).sort("name_lower", 1).limit(2000)]


@router.post("/ingredients")
async def create_ingredient(data: IngredientIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    doc = {"cafe_id": user.cafe_id, "name": data.name.strip(), "name_lower": data.name.strip().lower(), "kind": data.kind,
           "base": data.base, "category": data.category.strip(), "on_hand_milli": 0, "avg_cost_mp": 0,
           "key": data.key if data.key is not None else await service.mode(db, user.cafe_id) == "smart",
           "created_at": utcnow(), **_levels(data, data.base)}
    try:
        res = await db.ingredients.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"'{doc['name']}' already exists")
    doc["_id"] = res.inserted_id
    return service.ingredient_view(doc)


@router.patch("/ingredients/{ingredient_id}")
async def update_ingredient(ingredient_id: str, data: IngredientPatch, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    ing = await service.get_ingredient(db, user.cafe_id, ingredient_id)
    changes = _levels(data, ing.get("base") or "g")
    if data.name is not None:
        changes.update(name=data.name.strip(), name_lower=data.name.strip().lower())
    if data.category is not None:
        changes["category"] = data.category.strip()
    if data.archived is not None:
        changes["archived"] = data.archived  # archived, never deleted: the ledger keeps referring to it
    if data.key is not None:
        changes["key"] = data.key
    if data.guard is not None:
        changes["guard"] = data.guard
    try:
        await db.ingredients.update_one({"_id": ing["_id"]}, {"$set": changes})
    except DuplicateKeyError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Another ingredient has that name")
    if data.guard is not None:
        from app.modules.inventory import guard

        await guard.refresh(db, user.cafe_id)
    return service.ingredient_view(await service.get_ingredient(db, user.cafe_id, ingredient_id))


# --------------------------------------------------------------------------- stock in / out

# The daily routine: today's quick count, wastage reasons, suggested purchases.

@router.get("/today")
async def today(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """The items to count today (key items) and whether each was counted, plus the wastage reasons."""
    from app.modules.inventory import daily

    await _on(db, user)
    level = await service.mode(db, user.cafe_id)
    rows = await daily.tracked(db, user.cafe_id, level)
    start = datetime.combine(daily.today_ist(), time.min, tzinfo=IST).astimezone(timezone.utc)
    counted = set(await db.stock_movements.distinct("ingredient_id", {"cafe_id": user.cafe_id, "kind": "count", "at": {"$gte": start}}))
    return {"items": [{**service.ingredient_view(r), "counted_today": str(r["_id"]) in counted} for r in rows],
            "wastage_reasons": daily.WASTAGE_REASONS}


class CountLine(BaseModel):
    ingredient_id: str = Field(min_length=1, max_length=40)
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)


class CountSheet(BaseModel):
    client_ref: str = Field(min_length=6, max_length=64)
    lines: List[CountLine] = Field(min_length=1, max_length=200)


@router.post("/counts")
async def count_sheet(data: CountSheet, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """Today's count in one go: each line's difference goes to the ledger once (safe to send again)."""
    await _on(db, user)
    out, total = [], 0
    for line in data.lines:
        ing = await service.get_ingredient(db, user.cafe_id, line.ingredient_id)
        result = await service.count(db, user.cafe_id, ing, _qty(line.quantity, line.unit, ing), f"count:{data.client_ref}:{line.ingredient_id}", _who(user))
        total += result["variance_paise"]
        out.append({"ingredient_id": line.ingredient_id, "name": ing.get("name"), **result})
    await audit(db, user, "inventory.count_sheet", "cafe", user.cafe_id, {"lines": len(out), "variance_paise": total})
    return {"lines": out, "variance_paise": total}


class MarginSettings(BaseModel):
    target_food_cost_bp: Optional[int] = Field(default=None, ge=500, le=9000)  # 5% to 90% of the price
    price_alert_bp: Optional[int] = Field(default=None, ge=100, le=10000)  # alert on a rise of 1% to 100%


@router.get("/margins")
async def margin_report(user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Dishes above the target food cost with a suggested price, and recent ingredient price rises with the dishes hit."""
    from app.modules.inventory import margins

    await _on(db, user)
    return await margins.report(db, user.cafe_id)


@router.put("/margins")
async def margin_settings(data: MarginSettings, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    from app.modules.inventory import margins

    await _on(db, user)
    changes = {f"inventory_margins.{k}": v for k, v in data.model_dump(exclude_none=True).items()}
    if changes:
        await db.cafes.update_one({"_id": ObjectId(user.cafe_id) if ObjectId.is_valid(user.cafe_id) else user.cafe_id}, {"$set": changes})
        await audit(db, user, "inventory.margins", "cafe", user.cafe_id, data.model_dump(exclude_none=True))
    return await margins.report(db, user.cafe_id)


@router.get("/suggested-purchases")
async def suggested_purchases(days: int = Query(default=1, ge=1, le=7), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """What to buy for the next N days, each line with its reason; and how accurate past forecasts were."""
    from app.modules.inventory import daily

    await _on(db, user)
    return await daily.suggestions(db, user.cafe_id, await service.mode(db, user.cafe_id), days)


class BatchIn(BaseModel):
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)
    client_ref: str = Field(min_length=6, max_length=64)


@router.post("/ingredients/{ingredient_id}/batch")
async def made_batch(ingredient_id: str, data: BatchIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """One tap: "Made 5 L of gravy". Its inputs come out of stock, the gravy goes in."""
    await _on(db, user)
    prep = await service.get_ingredient(db, user.cafe_id, ingredient_id)
    if prep.get("kind") != "prep":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only preps (gravy, dough …) are made in batches")
    out = await service.make_batch(db, user.cafe_id, prep, _qty(data.quantity, data.unit, prep), data.client_ref, _who(user))
    await audit(db, user, "inventory.batch", "ingredient", ingredient_id, {"made": data.quantity, "unit": data.unit, "cost_paise": out["cost_paise"]})
    return out


class Movement(BaseModel):
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)
    total_paise: Optional[int] = Field(default=None, ge=0, le=100_000_000)  # purchases: what was paid
    reason: Optional[str] = Field(default=None, max_length=120)
    client_ref: Optional[str] = Field(default=None, max_length=64)  # sent again on retry: posted once


def _key(kind: str, user: StaffUserResponse, data: Movement) -> str:
    return f"{kind}:{data.client_ref or uuid.uuid4().hex}"


@router.post("/ingredients/{ingredient_id}/purchase")
async def purchase(ingredient_id: str, data: Movement, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    ing = await service.get_ingredient(db, user.cafe_id, ingredient_id)
    if data.total_paise is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter what the purchase cost")
    after = await service.purchase(db, user.cafe_id, ing, _qty(data.quantity, data.unit, ing), data.total_paise,
                                   _key("purchase", user, data), _who(user), data.reason or "")
    return service.ingredient_view(after)


@router.post("/ingredients/{ingredient_id}/wastage")
async def wastage(ingredient_id: str, data: Movement, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    ing = await service.get_ingredient(db, user.cafe_id, ingredient_id)
    if not (data.reason or "").strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Say why it was thrown away (spoiled, spilt, expired…)")
    qty = _qty(data.quantity, data.unit, ing)
    if qty <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter how much was wasted")
    await service.post(db, user.cafe_id, ing, "wastage", -qty, _key("wastage", user, data), ref={"reason": data.reason.strip()}, by=_who(user))
    await audit(db, user, "inventory.wastage", "ingredient", ingredient_id, {"milli": qty, "reason": data.reason.strip()})
    return service.ingredient_view(await service.get_ingredient(db, user.cafe_id, ingredient_id))


@router.post("/ingredients/{ingredient_id}/count")
async def stock_count(ingredient_id: str, data: Movement, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    ing = await service.get_ingredient(db, user.cafe_id, ingredient_id)
    result = await service.count(db, user.cafe_id, ing, _qty(data.quantity, data.unit, ing), _key("count", user, data), _who(user))
    await audit(db, user, "inventory.count", "ingredient", ingredient_id, {"variance_milli": result["variance_milli"]})
    return {**result, "ingredient": service.ingredient_view(await service.get_ingredient(db, user.cafe_id, ingredient_id))}


@router.get("/movements")
async def movements(ingredient_id: Optional[str] = None, kind: Optional[str] = Query(default=None, max_length=20), cursor: Optional[str] = None,
                    limit: int = Query(default=50, ge=1, le=200), user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    """The ledger, newest first; `kind` narrows it (e.g. wastage). Each line carries its value at the cost when posted."""
    await _on(db, user)
    query = {"cafe_id": user.cafe_id}
    if ingredient_id:
        query["ingredient_id"] = ingredient_id
    if kind:
        query["kind"] = kind
    if cursor:
        if not ObjectId.is_valid(cursor):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid cursor")
        query["_id"] = {"$lt": ObjectId(cursor)}
    rows = await db.stock_movements.find(query).sort("_id", -1).limit(limit).to_list(limit)
    bases = {str(i["_id"]): (i.get("name"), i.get("base") or "g") async for i in db.ingredients.find({"cafe_id": user.cafe_id}, {"name": 1, "base": 1})}
    items = [{"id": str(r["_id"]), "ingredient_id": r["ingredient_id"], "name": bases.get(r["ingredient_id"], ("?", "g"))[0],
              "kind": r["kind"], "qty_milli": r["qty_milli"], "qty_text": show(r["qty_milli"], bases.get(r["ingredient_id"], ("?", "g"))[1]),
              "value_paise": abs(int(r["qty_milli"])) * int(r.get("cost_mp") or 0) // 1_000_000,
              "ref": r.get("ref") or {}, "at": r.get("at"), "by": r.get("by")} for r in rows]
    return {"items": items, "next_cursor": items[-1]["id"] if len(items) == limit else None}


@router.post("/rebuild")
async def rebuild(apply: bool = False, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Recomputes stock from the ledger: lists differences; `apply=true` fixes them (audit-logged)."""
    await _on(db, user)
    diffs = await service.rebuild(db, user.cafe_id, apply)
    if apply and diffs:
        await audit(db, user, "inventory.rebuild", "cafe", user.cafe_id, {"fixed": len(diffs)})
    return {"differences": diffs, "applied": apply}


# --------------------------------------------------------------------------- recipes

class RecipeLine(BaseModel):
    ingredient_id: str = Field(min_length=1, max_length=40)
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)


class RecipeIn(BaseModel):
    lines: List[RecipeLine] = Field(default_factory=list, max_length=60)
    yield_quantity: Optional[str] = Field(default=None, max_length=20)  # preps: how much one batch makes
    yield_unit: Optional[str] = Field(default=None, max_length=10)
    wastage_percent: Optional[str] = Field(default=None, max_length=8)
    batch: Optional[bool] = None  # preps: made ahead in batches and taken from their own stock


async def _check_target(db, cafe_id: str, target: str) -> Optional[dict]:
    """Validates 'item:<id>', 'variant:<id>:<vid>', 'addon:<id>:<aid>' or 'prep:<ingredient id>'; returns the prep."""
    kind, _, rest = target.partition(":")
    parts = rest.split(":")
    if kind in ("item", "variant", "addon"):
        item = await db.menu_items.find_one({"_id": ObjectId(parts[0]) if ObjectId.is_valid(parts[0]) else parts[0], "cafe_id": cafe_id})
        ok = bool(item) and (kind == "item" and len(parts) == 1
                             or kind == "variant" and len(parts) == 2 and any(str(v.get("id")) == parts[1] for v in item.get("variants") or [])
                             or kind == "addon" and len(parts) == 2 and any(str(a.get("id")) == parts[1] for a in item.get("add_ons") or []))
        if ok:
            return None
    elif kind == "prep" and len(parts) == 1:
        prep = await db.ingredients.find_one({"_id": ObjectId(parts[0]) if ObjectId.is_valid(parts[0]) else parts[0], "cafe_id": cafe_id, "kind": "prep"})
        if prep:
            return prep
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recipe target not found")


@router.get("/recipes")
async def list_recipes(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return [{"target": r["target"], "lines": r.get("lines") or [], "yield_milli": r.get("yield_milli"),
             "wastage_bp": r.get("wastage_bp") or 0, "version": r.get("version", 1), "batch": bool(r.get("batch"))}
            async for r in db.recipes.find({"cafe_id": user.cafe_id})]


@router.put("/recipes/{target}")
async def save_recipe(target: str, data: RecipeIn, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await _save_recipe(db, user, target, data)


async def _save_recipe(db, user: StaffUserResponse, target: str, data: RecipeIn) -> dict:
    """Validates and saves one recipe as a new version (the old versions stay)."""
    prep = await _check_target(db, user.cafe_id, target)
    lines = []
    for line in data.lines:
        ing = await db.ingredients.find_one({"_id": ObjectId(line.ingredient_id) if ObjectId.is_valid(line.ingredient_id) else line.ingredient_id,
                                             "cafe_id": user.cafe_id})
        if not ing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A recipe line uses an unknown ingredient")
        qty = _qty(line.quantity, line.unit, ing)
        if qty <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Enter how much {ing.get('name')} it takes")
        lines.append({"ingredient_id": str(ing["_id"]), "qty_milli": qty})
    doc = {"lines": lines, "wastage_bp": 0, "updated_at": utcnow(), "updated_by": _who(user)}
    if data.wastage_percent not in (None, ""):
        try:
            doc["wastage_bp"] = max(0, min(5000, round(float(data.wastage_percent) * 100)))
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Wastage is a percentage, e.g. 5")
    if prep is not None:
        if not data.yield_quantity:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Say how much one batch makes")
        doc["yield_milli"] = _qty(data.yield_quantity, data.yield_unit, prep)
    recipes = await service._recipes(db, user.cafe_id)
    if prep is not None:
        # New prep recipes are made in batches by default; an existing one keeps what it had until changed (D1).
        doc["batch"] = data.batch if data.batch is not None else bool((recipes.get(target) or {"batch": True}).get("batch"))
    try:
        rcp.check_cycles({**recipes, target: {**doc}}, target)
    except rcp.RecipeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    version = int((recipes.get(target) or {}).get("version") or 0) + 1
    await db.recipes.update_one({"cafe_id": user.cafe_id, "target": target}, {"$set": {**doc, "version": version}}, upsert=True)
    await db.recipe_versions.insert_one({"cafe_id": user.cafe_id, "target": target, "version": version, **doc})
    return {"target": target, "version": version, "lines": lines, "yield_milli": doc.get("yield_milli"), "wastage_bp": doc["wastage_bp"],
            "batch": bool(doc.get("batch"))}


class DraftRequest(BaseModel):
    dish_ids: List[str] = Field(min_length=1, max_length=25)


@router.post("/recipes/ai-draft")
async def draft_recipes(data: DraftRequest, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Draft recipes for up to 25 dishes from their names, for the owner to review. Nothing is saved."""
    from app.modules.inventory import recipe_ai
    from app.ratelimit import check_rate_limit

    await _on(db, user)
    await gate(db, user, "ai_menu_tools", "AI recipe drafts")
    wait = check_rate_limit(f"recipe-ai:{user.cafe_id}", 20, 3600)
    if wait is not None:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="That's a lot of drafts this hour. Try again a little later.",
                            headers={"Retry-After": str(wait)})
    try:
        drafts = await recipe_ai.draft(db, user.cafe_id, data.dish_ids, smart=await service.mode(db, user.cafe_id) == "smart")
    except recipe_ai.DraftError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE if "unavailable" in str(exc) or "configured" in str(exc)
                            else status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"drafts": drafts}


class BulkLine(BaseModel):
    ingredient_id: Optional[str] = Field(default=None, max_length=40)
    name: Optional[str] = Field(default=None, max_length=80)  # a new ingredient, added when saving
    base: Literal["g", "ml", "pcs"] = "g"
    quantity: str = Field(min_length=1, max_length=20)
    unit: Optional[str] = Field(default=None, max_length=10)


class BulkRecipe(BaseModel):
    dish_id: str = Field(min_length=1, max_length=40)
    lines: List[BulkLine] = Field(min_length=1, max_length=40)


class BulkRecipes(BaseModel):
    recipes: List[BulkRecipe] = Field(min_length=1, max_length=100)


@router.post("/recipes/bulk")
async def save_recipes(data: BulkRecipes, user: StaffUserResponse = Depends(require_roles(UserRole.OWNER)), db=Depends(get_database)):
    """Saves reviewed recipes in one go, adding the new ingredients they name (key ones on Smart Simple)."""
    await _on(db, user)
    smart = await service.mode(db, user.cafe_id) == "smart"
    saved, failed = [], []
    for recipe in data.recipes:
        lines = []
        for line in recipe.lines:
            ing_id = line.ingredient_id
            if not ing_id:
                name = (line.name or "").strip()
                if not name:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A new ingredient needs a name")
                await db.ingredients.update_one(
                    {"cafe_id": user.cafe_id, "name_lower": name.lower()},
                    {"$setOnInsert": {"name": name, "kind": "raw", "base": line.base, "category": "", "on_hand_milli": 0, "avg_cost_mp": 0,
                                      "key": smart, "created_at": utcnow()}}, upsert=True)
                ing_id = str((await db.ingredients.find_one({"cafe_id": user.cafe_id, "name_lower": name.lower()}, {"_id": 1}))["_id"])
            lines.append(RecipeLine(ingredient_id=ing_id, quantity=line.quantity, unit=line.unit))
        try:
            saved.append(await _save_recipe(db, user, f"item:{recipe.dish_id}", RecipeIn(lines=lines)))
        except HTTPException as exc:
            failed.append({"dish_id": recipe.dish_id, "error": exc.detail})
    await audit(db, user, "inventory.recipes_bulk", "cafe", user.cafe_id, {"saved": len(saved), "failed": len(failed)})
    return {"saved": len(saved), "failed": failed}


@router.delete("/recipes/{target}")
async def delete_recipe(target: str, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    res = await db.recipes.delete_one({"cafe_id": user.cafe_id, "target": target})  # past versions stay in recipe_versions
    return {"deleted": bool(res.deleted_count)}


# --------------------------------------------------------------------------- reports

def _range(start: Optional[str], end: Optional[str]):
    today = utcnow().astimezone(IST).date()
    try:
        a = datetime.strptime(start, "%Y-%m-%d").date() if start else today
        b = datetime.strptime(end, "%Y-%m-%d").date() if end else a
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Dates look like 2026-12-01")
    lo = datetime.combine(a, time.min, tzinfo=IST).astimezone(timezone.utc)
    hi = datetime.combine(b, time.min, tzinfo=IST).astimezone(timezone.utc) + timedelta(days=1)
    return lo, hi


@router.get("/reports/dish-costs")
async def report_dish_costs(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await service.dish_costs(db, user.cafe_id)


@router.get("/reports/food-cost")
async def report_food_cost(start: Optional[str] = None, end: Optional[str] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await service.food_cost(db, user.cafe_id, *_range(start, end))


@router.get("/reports/consumption")
async def report_consumption(start: Optional[str] = None, end: Optional[str] = None, user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    return await service.consumption(db, user.cafe_id, *_range(start, end))


@router.get("/reports/low-stock")
async def report_low_stock(user: StaffUserResponse = Depends(STAFF), db=Depends(get_database)):
    await _on(db, user)
    rows = [service.ingredient_view(i) async for i in db.ingredients.find({"cafe_id": user.cafe_id, "archived": {"$ne": True}, "min_milli": {"$ne": None}})]
    low = [r for r in rows if r["low"]]
    for r in low:  # how much to buy to get back to par (or to twice the minimum when no par is set)
        doc = await db.ingredients.find_one({"_id": ObjectId(r["id"])}, {"par_milli": 1, "min_milli": 1, "base": 1})
        target = doc.get("par_milli") or (int(doc.get("min_milli") or 0) * 2)
        r["suggest_milli"] = max(0, int(target) - r["on_hand_milli"])
        r["suggest_text"] = show(r["suggest_milli"], doc.get("base") or "g")
    return low


@router.get("/units")
async def units():
    return {"bases": list(BASES), "units": {"g": ["kg", "g"], "ml": ["l", "ml"], "pcs": ["pcs", "dozen"]}}
