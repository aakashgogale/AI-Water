import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from app.modules.auth_tenancy.repository import TenantRepository


class AdminCafeRepository:
    """Unscoped repository for platform admins - queries across all cafes."""

    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db

    @staticmethod
    def _cafe_query(status_filter: Optional[str], plan_filter: Optional[str], search: Optional[str]) -> Dict[str, Any]:
        query: Dict[str, Any] = {}
        if status_filter and status_filter.lower() != "all":
            wanted = status_filter.lower()
            query["platform_status"] = {"$in": ["pending", "pending_approval"]} if wanted in ("pending", "pending_approval") else wanted
        if plan_filter and plan_filter.lower() != "all":
            query["plan"] = plan_filter.lower()
        if search:
            pattern = re.escape(search.strip())
            query["$or"] = [
                {field: {"$regex": pattern, "$options": "i"}}
                for field in ("name", "slug", "owner_email", "email", "phone", "city")
            ]
        return query

    async def get_all_cafes(
        self,
        status_filter: Optional[str] = None,
        plan_filter: Optional[str] = None,
        search: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        query = self._cafe_query(status_filter, plan_filter, search)
        cursor = self.db.cafes.find(query).sort("created_at", -1).skip(skip).limit(limit)
        return await cursor.to_list(length=limit)

    async def count_matching(self, status_filter: Optional[str], plan_filter: Optional[str], search: Optional[str]) -> int:
        return await self.db.cafes.count_documents(self._cafe_query(status_filter, plan_filter, search))

    async def get_cafe_by_id(self, cafe_id: str) -> Optional[Dict[str, Any]]:
        try:
            oid = ObjectId(cafe_id) if ObjectId.is_valid(cafe_id) else cafe_id
        except Exception:
            oid = cafe_id
        return await self.db.cafes.find_one({"_id": oid})

    async def update_cafe(self, cafe_id: str, updates: Dict[str, Any]) -> bool:
        try:
            oid = ObjectId(cafe_id) if ObjectId.is_valid(cafe_id) else cafe_id
        except Exception:
            oid = cafe_id
        updates["updated_at"] = datetime.now(timezone.utc)
        result = await self.db.cafes.update_one({"_id": oid}, {"$set": updates})
        return result.modified_count > 0

    async def active_tables_by_cafe(self, cafe_ids: List[str]) -> Dict[str, int]:
        """Number of tables that currently have an unfinished order, per cafe."""
        if not cafe_ids:
            return {}
        rows = await self.db.orders.aggregate([
            {"$match": {
                "cafe_id": {"$in": cafe_ids},
                "order_status": {"$in": ["awaiting_payment", "new", "preparing", "ready", "served"]},
            }},
            {"$group": {"_id": {"c": "$cafe_id", "t": "$table_number"}}},
        ]).to_list(length=None)
        counts: Dict[str, int] = {}
        for row in rows:
            counts[row["_id"]["c"]] = counts.get(row["_id"]["c"], 0) + 1
        return counts

    async def get_revenue_stats(
        self,
        cafe_id: Optional[str] = None,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        match: Dict[str, Any] = {"order_status": "completed"}
        if cafe_id:
            match["cafe_id"] = cafe_id
        if date_from or date_to:
            match["created_at"] = {}
            if date_from:
                match["created_at"]["$gte"] = date_from
            if date_to:
                match["created_at"]["$lte"] = date_to

        pipeline = [
            {"$match": match},
            {
                "$group": {
                    "_id": None,
                    "total_revenue": {"$sum": "$total_paise"},
                    "total_orders": {"$sum": 1},
                    "avg_order_value": {"$avg": "$total_paise"},
                }
            },
        ]
        results = await self.db.orders.aggregate(pipeline).to_list(length=1)
        if results:
            res = results[0]
            return {
                "total_revenue": int(res.get("total_revenue") or 0),
                "total_orders": int(res.get("total_orders") or 0),
                "avg_order_value": int(res.get("avg_order_value") or 0),
            }
        return {"total_revenue": 0, "total_orders": 0, "avg_order_value": 0}

    async def get_cafe_metrics(self, cafe_id: str) -> Dict[str, Any]:
        """Calculates tables count, total orders and revenue for a cafe."""
        tables_count = await self.db.tables.count_documents({"cafe_id": cafe_id})
        order_stats = await self.get_revenue_stats(cafe_id=cafe_id)
        total_orders = await self.db.orders.count_documents({"cafe_id": cafe_id})
        return {
            "tables_count": tables_count,
            "total_orders": total_orders,
            "total_revenue_paise": order_stats.get("total_revenue", 0),
        }

    async def get_batch_cafe_metrics(self, cafe_ids: List[str]) -> Dict[str, Dict[str, Any]]:
        """Batch aggregates table counts and order stats for multiple cafes."""
        if not cafe_ids:
            return {}

        metrics: Dict[str, Dict[str, Any]] = {
            cid: {"tables_count": 0, "total_orders": 0, "total_revenue_paise": 0}
            for cid in cafe_ids
        }

        # Table counts
        table_pipeline = [
            {"$match": {"cafe_id": {"$in": cafe_ids}}},
            {"$group": {"_id": "$cafe_id", "count": {"$sum": 1}}},
        ]
        table_res = await self.db.tables.aggregate(table_pipeline).to_list(length=len(cafe_ids))
        for item in table_res:
            cid = str(item["_id"])
            if cid in metrics:
                metrics[cid]["tables_count"] = item["count"]

        # Order counts & completed revenue
        order_pipeline = [
            {"$match": {"cafe_id": {"$in": cafe_ids}}},
            {
                "$group": {
                    "_id": "$cafe_id",
                    "total_orders": {"$sum": 1},
                    "total_revenue_paise": {
                        "$sum": {
                            "$cond": [
                                {"$eq": ["$order_status", "completed"]},
                                "$total_paise",
                                0,
                            ]
                        }
                    },
                }
            },
        ]
        order_res = await self.db.orders.aggregate(order_pipeline).to_list(length=len(cafe_ids))
        for item in order_res:
            cid = str(item["_id"])
            if cid in metrics:
                metrics[cid]["total_orders"] = item["total_orders"]
                metrics[cid]["total_revenue_paise"] = item["total_revenue_paise"]

        return metrics


class StaffCallRepository(TenantRepository):
    def __init__(self, db: AsyncIOMotorDatabase):
        super().__init__(db, "staff_calls")

    async def create_call(self, cafe_id: str, data: Dict[str, Any]) -> str:
        doc = {
            "cafe_id": cafe_id,
            "table_number": str(data["table_number"]),
            "reason": data.get("reason", "Assistance Requested"),
            "session_id": data["session_id"],
            "notes": data.get("notes"),
            "status": "open",
            "created_at": datetime.now(timezone.utc),
            "resolved_at": None,
            "resolved_by": None,
        }
        result = await self.collection.insert_one(doc)
        return str(result.inserted_id)

    async def get_open_calls(self, cafe_id: str) -> List[Dict[str, Any]]:
        return await self.find_all(cafe_id, {"status": "open"}, sort=[("created_at", 1)])

    async def get_call_by_id(self, cafe_id: str, call_id: str) -> Optional[Dict[str, Any]]:
        return await self.find_by_id(cafe_id, call_id)

    async def resolve_call(
        self,
        cafe_id: str,
        call_id: str,
        staff_name: str,
        action: str,
    ) -> Optional[Dict[str, Any]]:
        try:
            oid = ObjectId(call_id) if ObjectId.is_valid(call_id) else call_id
        except Exception:
            oid = call_id

        now = datetime.now(timezone.utc)
        is_acknowledge = action.lower().strip() == "acknowledge"
        new_status = "acknowledged" if is_acknowledge else "resolved"

        set_fields: Dict[str, Any] = {
            "status": new_status,
            "updated_at": now,
        }
        if is_acknowledge:
            set_fields["acknowledged_at"] = now
            set_fields["acknowledged_by"] = staff_name
        else:
            set_fields["resolved_at"] = now
            set_fields["resolved_by"] = staff_name

        # Only legal moves: open -> acknowledged -> resolved (resolving straight from open is allowed).
        allowed_from = ["open"] if is_acknowledge else ["open", "acknowledged"]
        result = await self.collection.find_one_and_update(
            {"_id": oid, "cafe_id": cafe_id, "status": {"$in": allowed_from}},
            {"$set": set_fields},
            return_document=ReturnDocument.AFTER,
        )
        return result

    async def get_all_calls_unscoped(
        self,
        cafe_id: Optional[str] = None,
        status: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        query: Dict[str, Any] = {}
        if cafe_id:
            query["cafe_id"] = cafe_id
        wanted = (status or "").lower()
        if wanted == "active":
            query["status"] = {"$in": ["open", "acknowledged"]}
        elif wanted and wanted != "all":
            query["status"] = wanted
        cursor = self.collection.find(query).sort("created_at", -1).skip(skip).limit(limit)
        return await cursor.to_list(length=limit)
