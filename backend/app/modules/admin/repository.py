from datetime import datetime, time, timezone
from typing import Any, Dict, List, Optional
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from app.modules.auth_tenancy.repository import TenantRepository


class AdminCafeRepository:
    """Unscoped repository for platform admins - queries across all cafes."""

    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db

    async def get_all_cafes(
        self,
        status_filter: Optional[str] = None,
        plan_filter: Optional[str] = None,
        search: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        query: Dict[str, Any] = {}
        if status_filter and status_filter.lower() != "all":
            query["platform_status"] = status_filter.lower()
        if plan_filter and plan_filter.lower() != "all":
            query["plan"] = plan_filter.lower()
        if search:
            query["$or"] = [
                {"name": {"$regex": search, "$options": "i"}},
                {"slug": {"$regex": search, "$options": "i"}},
                {"owner_email": {"$regex": search, "$options": "i"}},
                {"phone": {"$regex": search, "$options": "i"}},
                {"city": {"$regex": search, "$options": "i"}},
            ]
        cursor = self.db.cafes.find(query).sort("created_at", -1).skip(skip).limit(limit)
        return await cursor.to_list(length=limit)

    async def count_cafes(self, query: Optional[Dict[str, Any]] = None) -> int:
        return await self.db.cafes.count_documents(query or {})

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

    async def get_all_orders(
        self,
        cafe_id: Optional[str] = None,
        status: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        query: Dict[str, Any] = {}
        if cafe_id:
            query["cafe_id"] = cafe_id
        if status and status.lower() != "all":
            query["order_status"] = status.lower()
        cursor = self.db.orders.find(query).sort("created_at", -1).skip(skip).limit(limit)
        return await cursor.to_list(length=limit)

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
                "total_revenue": int(res.get("total_revenue", 0)),
                "total_orders": int(res.get("total_orders", 0)),
                "avg_order_value": int(res.get("avg_order_value", 0)),
            }
        return {"total_revenue": 0, "total_orders": 0, "avg_order_value": 0}

    async def get_orders_by_day(
        self,
        cafe_id: Optional[str] = None,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
    ) -> List[Dict[str, Any]]:
        match: Dict[str, Any] = {}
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
                    "_id": {
                        "year": {"$year": "$created_at"},
                        "month": {"$month": "$created_at"},
                        "day": {"$dayOfMonth": "$created_at"},
                    },
                    "orders": {"$sum": 1},
                    "revenue_paise": {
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
            {"$sort": {"_id.year": 1, "_id.month": 1, "_id.day": 1}},
        ]
        return await self.db.orders.aggregate(pipeline).to_list(length=100)

    async def get_top_menu_items(
        self,
        cafe_id: Optional[str] = None,
        limit: int = 10,
    ) -> List[Dict[str, Any]]:
        match: Dict[str, Any] = {"order_status": {"$in": ["completed", "served", "ready"]}}
        if cafe_id:
            match["cafe_id"] = cafe_id
        pipeline = [
            {"$match": match},
            {"$unwind": "$items"},
            {
                "$group": {
                    "_id": "$items.item_id",
                    "name": {"$first": "$items.name"},
                    "total_qty": {"$sum": "$items.quantity"},
                    "total_revenue": {"$sum": "$items.line_total_paise"},
                }
            },
            {"$sort": {"total_qty": -1}},
            {"$limit": limit},
        ]
        return await self.db.orders.aggregate(pipeline).to_list(length=limit)

    async def get_dashboard_overview(self) -> Dict[str, Any]:
        """Calculates overarching platform metrics."""
        now = datetime.now(timezone.utc)
        start_of_today = datetime.combine(now.date(), time.min, tzinfo=timezone.utc)

        total_cafes = await self.db.cafes.count_documents({})
        active_cafes = await self.db.cafes.count_documents({
            "$or": [{"platform_is_active": True}, {"platform_status": "approved"}]
        })
        pending_approvals = await self.db.cafes.count_documents({"platform_status": "pending"})

        # Today's orders and revenue
        orders_today_pipeline = [
            {"$match": {"created_at": {"$gte": start_of_today}}},
            {
                "$group": {
                    "_id": None,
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
        today_res = await self.db.orders.aggregate(orders_today_pipeline).to_list(length=1)
        total_orders_today = today_res[0]["total_orders"] if today_res else 0
        total_revenue_today_paise = today_res[0]["total_revenue_paise"] if today_res else 0

        # All-time orders and revenue
        all_time_pipeline = [
            {
                "$group": {
                    "_id": None,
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
            }
        ]
        all_time_res = await self.db.orders.aggregate(all_time_pipeline).to_list(length=1)
        total_orders_all_time = all_time_res[0]["total_orders"] if all_time_res else 0
        total_revenue_all_time_paise = all_time_res[0]["total_revenue_paise"] if all_time_res else 0

        # Platform commission estimate (5% average of total completed revenue)
        platform_commission_paise = int(total_revenue_all_time_paise * 0.05)

        return {
            "total_cafes": total_cafes,
            "active_cafes": active_cafes,
            "pending_approvals": pending_approvals,
            "total_orders_today": total_orders_today,
            "total_revenue_today_paise": total_revenue_today_paise,
            "total_orders_all_time": total_orders_all_time,
            "total_revenue_all_time_paise": total_revenue_all_time_paise,
            "platform_commission_paise": platform_commission_paise,
        }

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

        result = await self.collection.find_one_and_update(
            {"_id": oid, "cafe_id": cafe_id},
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
        if status and status.lower() != "all":
            query["status"] = status.lower()
        cursor = self.collection.find(query).sort("created_at", -1).skip(skip).limit(limit)
        return await cursor.to_list(length=limit)
