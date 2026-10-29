from typing import Optional
import certifi
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from app.config import settings
from app.logging import logger

client: Optional[AsyncIOMotorClient] = None
db: Optional[AsyncIOMotorDatabase] = None


async def connect_to_mongodb() -> AsyncIOMotorDatabase:
    global client, db
    masked_uri = settings.MONGODB_URI.split("@")[-1] if "@" in settings.MONGODB_URI else "local"
    logger.info(f"Connecting to MongoDB Atlas cluster at {masked_uri} (db: {settings.MONGODB_DB_NAME})")
    try:
        client = AsyncIOMotorClient(settings.MONGODB_URI, tlsCAFile=certifi.where())
    except Exception:
        client = AsyncIOMotorClient(settings.MONGODB_URI)
    db = client[settings.MONGODB_DB_NAME]
    return db


async def close_mongodb_connection() -> None:
    global client
    if client:
        logger.info("Closing MongoDB connection")
        client.close()
        client = None


def get_database() -> AsyncIOMotorDatabase:
    if db is None:
        raise RuntimeError("Database is not connected. Call connect_to_mongodb() first.")
    return db


async def init_db_indexes(database: AsyncIOMotorDatabase) -> None:
    """Ensure required indexes are created for performance and tenant isolation."""
    try:
        # Cafes
        await database.cafes.create_index([("slug", 1)], unique=True, sparse=True)

        # Tables
        await database.tables.create_index([("cafe_id", 1), ("number", 1)], unique=True)
        await database.tables.create_index([("cafe_id", 1), ("qr_token", 1)], unique=True)

        # Staff Users
        await database.staff_users.create_index([("email", 1)], unique=True)
        await database.staff_users.create_index([("cafe_id", 1), ("role", 1)])

        # Menu Items
        await database.menu_items.create_index([("cafe_id", 1), ("status", 1), ("category", 1)])
        await database.menu_items.create_index([("cafe_id", 1), ("is_available", 1)])

        # Menu Categories
        await database.menu_categories.create_index([("cafe_id", 1), ("sort_order", 1)])

        # Carts (TTL on updated_at: 24h)
        await database.carts.create_index([("session_id", 1)], unique=True)
        await database.carts.create_index([("cafe_id", 1), ("session_id", 1)])
        await database.carts.create_index([("updated_at", 1)], expireAfterSeconds=86400)

        # Orders
        await database.orders.create_index([("cafe_id", 1), ("order_status", 1), ("created_at", -1)])
        await database.orders.create_index([("cafe_id", 1), ("table_id", 1), ("created_at", -1)])
        await database.orders.create_index([("cafe_id", 1), ("session_id", 1), ("created_at", -1)])
        await database.orders.create_index([("idempotency_key", 1)], unique=True, sparse=True)
        # Partial unique index for UTR when provided
        await database.orders.create_index(
            [("cafe_id", 1), ("payments.utr", 1)],
            unique=True,
            sparse=True
        )

        # Bills
        await database.bills.create_index([("cafe_id", 1), ("order_id", 1)], unique=True)
        await database.bills.create_index([("cafe_id", 1), ("bill_number", 1)], unique=True)

        # Events (domain event store with sequence)
        await database.events.create_index([("cafe_id", 1), ("seq", 1)], unique=True)
        await database.events.create_index([("created_at", 1)], expireAfterSeconds=172800)  # 48h TTL

        # Counters (atomic bill numbers and sequence numbers)
        await database.counters.create_index([("cafe_id", 1), ("key", 1)], unique=True)

        # Customer Sessions
        await database.sessions.create_index([("session_id", 1)], unique=True)
        await database.sessions.create_index([("expires_at", 1)], expireAfterSeconds=0)

        # Staff Calls
        await database.staff_calls.create_index([("cafe_id", 1), ("status", 1), ("created_at", 1)])
        await database.staff_calls.create_index([("cafe_id", 1), ("session_id", 1)])
        await database.staff_calls.create_index([("created_at", 1)], expireAfterSeconds=86400, name="staff_calls_ttl")

        # Admin platform fields on cafes
        await database.cafes.create_index([("platform_status", 1)])
        await database.cafes.create_index([("plan", 1)])
        await database.cafes.create_index([("owner_email", 1)])

        # Customers
        await database.customers.create_index([("cafe_id", 1), ("phone", 1)], unique=True)
        await database.customers.create_index([("cafe_id", 1), ("created_at", -1)])

        # Consents
        await database.consents.create_index([("cafe_id", 1), ("phone", 1), ("timestamp", -1)])

        # Deals
        await database.deals.create_index([("cafe_id", 1), ("is_active", 1)])
        await database.deals.create_index([("cafe_id", 1), ("code", 1)], unique=True)

        # Menu Items additional
        await database.menu_items.create_index([("cafe_id", 1), ("category_id", 1), ("sort_order", 1)])

        logger.info("MongoDB indexes verified successfully.")
        await seed_initial_data(database)
    except Exception as e:
        logger.warning(f"Index initialization warning (could be running without live replica set): {e}")


async def seed_initial_data(database: AsyncIOMotorDatabase) -> None:
    """Auto-seeds default platform super admin and initial demo cafe if database is newly initialized."""
    from datetime import datetime, timezone
    from app.modules.auth_tenancy.security import create_qr_token, hash_password
    from bson import ObjectId

    now = datetime.now(timezone.utc)

    # 1. Seed Super Admin (admin@cafeai.com / adminpassword123)
    admin_user = await database.staff_users.find_one({"role": "platform_admin"})
    if not admin_user:
        logger.info("No platform admin found. Seeding default Platform Super Admin...")
        await database.staff_users.insert_one({
            "email": "admin@cafeai.com",
            "name": "Platform Super Admin",
            "hashed_password": hash_password("adminpassword123"),
            "role": "platform_admin",
            "cafe_id": "platform_admin",
            "is_active": True,
            "created_at": now,
        })
        logger.info("Default Platform Admin created: admin@cafeai.com / adminpassword123")

    # 2. Seed Default Demo Cafe
    cafe = await database.cafes.find_one({"slug": "the-good-food-house"})
    if not cafe:
        logger.info("Seeding initial demo cafe 'The Good Food House'...")
        cafe_id = str(ObjectId())
        cafe_doc = {
            "_id": ObjectId(cafe_id),
            "name": "The Good Food House",
            "slug": "the-good-food-house",
            "upi_id": "goodfood@upi",
            "payment_mode": "pay_now",
            "upsell_level": "normal",
            "tax_config": {
                "gst_enabled": True,
                "gst_rate_percent": 5.0,
                "service_charge_percent": 0.0,
                "is_composition_scheme": False,
            },
            "platform_status": "approved",
            "platform_is_active": True,
            "plan": "pro",
            "commission_rate": 5.0,
            "city": "Bengaluru",
            "phone": "+91 98765 43210",
            "address": "12th Main Road, Indiranagar, Bengaluru",
            "currency": "INR",
            "cache_version": 1,
            "created_at": now,
            "updated_at": now,
        }
        await database.cafes.insert_one(cafe_doc)

        # 3. Seed Cafe Owner (owner@goodfoodhouse.com / ownerpassword123)
        await database.staff_users.insert_one({
            "email": "owner@goodfoodhouse.com",
            "name": "Aakash Sharma (Owner)",
            "hashed_password": hash_password("ownerpassword123"),
            "role": "owner",
            "cafe_id": cafe_id,
            "phone": "+91 98765 43210",
            "is_active": True,
            "created_at": now,
        })
        logger.info("Default Cafe Owner created: owner@goodfoodhouse.com / ownerpassword123")

        # 4. Seed 8 Dining Tables with valid QR tokens
        for i in range(1, 9):
            tbl_id = str(ObjectId())
            qr = create_qr_token(cafe_id=cafe_id, table_id=tbl_id, table_number=str(i))
            await database.tables.insert_one({
                "_id": ObjectId(tbl_id),
                "cafe_id": cafe_id,
                "number": str(i),
                "name": f"Table {i}",
                "capacity": 4 if i <= 6 else 6,
                "is_active": True,
                "qr_token": qr,
                "created_at": now,
            })

        # 5. Seed Menu Categories
        categories = [
            {"name": "Burgers & Wraps", "sort_order": 1},
            {"name": "Stone-Baked Pizza", "sort_order": 2},
            {"name": "Beverages & Brews", "sort_order": 3},
            {"name": "Desserts & Shakes", "sort_order": 4},
        ]
        cat_map = {}
        for c in categories:
            cid = str(ObjectId())
            await database.menu_categories.insert_one({
                "_id": ObjectId(cid),
                "cafe_id": cafe_id,
                "name": c["name"],
                "sort_order": c["sort_order"],
                "is_active": True,
                "created_at": now,
            })
            cat_map[c["name"]] = cid

        # 6. Seed Popular Menu Items
        items = [
            {
                "name": "Classic Veg Burger",
                "category_id": cat_map.get("Burgers & Wraps"),
                "category": "Burgers & Wraps",
                "description": "Crispy seasoned vegetable patty, fresh lettuce, and cheese.",
                "price_paise": 14900,
                "is_available": True,
                "dietary": "veg",
                "image_url": "/assets/categories/burger.jpg",
                "sort_order": 1,
            },
            {
                "name": "Paneer Tikka Roll",
                "category_id": cat_map.get("Burgers & Wraps"),
                "category": "Burgers & Wraps",
                "description": "Char-grilled paneer wrapped in flaky paratha with mint chutney.",
                "price_paise": 18900,
                "is_available": True,
                "dietary": "veg",
                "image_url": "/assets/categories/chaap.jpg",
                "sort_order": 2,
            },
            {
                "name": 'Farmhouse Special Pizza (10")',
                "category_id": cat_map.get("Stone-Baked Pizza"),
                "category": "Stone-Baked Pizza",
                "description": "Hand-tossed crust, herb tomato sauce, mozzarella, bell peppers, olives.",
                "price_paise": 38900,
                "is_available": True,
                "dietary": "veg",
                "image_url": "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&auto=format&fit=crop&q=80",
                "sort_order": 3,
            },
            {
                "name": "Cold Coffee with Ice Cream",
                "category_id": cat_map.get("Beverages & Brews"),
                "category": "Beverages & Brews",
                "description": "Rich espresso blended with vanilla gelato and dark chocolate shavings.",
                "price_paise": 16000,
                "is_available": True,
                "dietary": "veg",
                "image_url": "/assets/restaurant_hero_banner.jpg",
                "sort_order": 4,
            },
            {
                "name": "Masala Chai (Kullad)",
                "category_id": cat_map.get("Beverages & Brews"),
                "category": "Beverages & Brews",
                "description": "Slow-brewed Assam CTC with fresh ginger and crushed green cardamom.",
                "price_paise": 4900,
                "is_available": True,
                "dietary": "veg",
                "image_url": "/assets/categories/bhelpuri.jpg",
                "sort_order": 5,
            },
        ]
        for it in items:
            it["_id"] = ObjectId()
            it["cafe_id"] = cafe_id
            it["status"] = "published"
            it["created_at"] = now
            it["updated_at"] = now
            await database.menu_items.insert_one(it)

        logger.info("Initial demo cafe and menu successfully seeded!")
