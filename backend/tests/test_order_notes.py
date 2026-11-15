"""The guest's note travels with the order: stored, shown on the board, and in the new-order alert."""
import pytest

from app.modules.orders.service import note_preview
from app.modules.push.service import message_for


def test_note_preview_shortens_and_falls_back_to_dish_notes():
    assert note_preview({"special_instructions": "  Less   spicy, no onion "}) == "Less spicy, no onion"
    long = note_preview({"special_instructions": "x" * 200})
    assert len(long) == 80 and long.endswith("…")
    assert note_preview({"items": [{"special_instructions": "no cheese"}, {"special_instructions": ""}]}) == "Notes on 1 dish"
    assert note_preview({"special_instructions": "", "items": []}) is None


def test_new_order_push_carries_the_note():
    _, msg = message_for("order.created", {"table_number": "4", "total_paise": 24900, "order_id": "o1", "note": "No onion"})
    assert msg["body"].endswith("\nNote: No onion")
    _, plain = message_for("order.created", {"table_number": "4", "total_paise": 24900, "order_id": "o1"})
    assert "Note" not in plain["body"]


@pytest.mark.asyncio
async def test_the_note_reaches_the_board(client, world):
    from tests.conftest import bearer
    db = world["db"]
    item = await db.menu_items.find_one({"cafe_id": world["cafe_a"], "name": "Classic Cold Coffee"})
    body = {"cafe_slug": "cafe-alpha", "table_number": "2", "guest_name": "Ravi", "items": [{"id": str(item["_id"]), "quantity": 1}],
            "payment_method": "counter", "special_instructions": "Less sugar · Diet: Jain"}
    res = await client.post("/v1/public/orders", json=body)
    assert res.status_code == 200, res.text
    board = (await client.get("/v1/board", headers=bearer(world["staff_a"]))).json()
    order = next(o for o in board["orders"] if o["id"] == res.json()["id"])
    assert order["special_instructions"] == "Less sugar · Diet: Jain"
