"""
Aggregator Hub PR 5: payout reconciliation catches every planted mismatch (an order left out, an unknown line, wrong
total, wrong commission, wrong commission GST, wrong fees, a net that doesn't add up) and flags nothing else; the
dispute pack lists them with our evidence; profit after commission per order and per dish.
"""
from datetime import datetime, timedelta, timezone

import pytest

from app.core import jobs
from app.core.breaker import reset_all
from app.modules.hub import inbox, recon, registry, service
from app.timeutil import IST
from tests.conftest import bearer
from tests.test_hub_intake import _drain, _send, _setup


@pytest.fixture(autouse=True)
def fresh():
    jobs.reset_for_tests()
    service.register_jobs()
    inbox.register_jobs()
    reset_all()
    registry.reset()
    yield


def _line(o, comm_bp=2000, gst_bp=1800, fees=500, **over):
    total = o["total_paise"]
    comm = total * comm_bp // 10_000
    gst = comm * gst_bp // 10_000
    row = {"order_id": o["channel"]["external_id"], "order_total": total / 100, "commission": comm / 100,
           "commission_gst": gst / 100, "fees": fees / 100, "net_payout": (total - comm - gst - fees) / 100}
    row.update(over)
    return row


def _csv(rows):
    head = "order_id,order_total,commission,commission_gst,fees,net_payout\n"
    return (head + "".join(f"{r['order_id']},{r['order_total']},{r['commission']},{r['commission_gst']},{r['fees']},{r['net_payout']}\n" for r in rows)).encode()


@pytest.mark.asyncio
async def test_every_planted_mismatch_is_caught_and_nothing_else(client, world):
    db, cafe, owner = world["db"], world["cafe_a"], bearer(world["owner_a"])
    info = await _setup(client, world, channels=("swiggy",))
    menu = await db.menu_items.find({"cafe_id": cafe}).to_list(3)
    for n in range(12):
        await _send(client, info["swiggy"], service.mock_payload(menu, f"R-{n:02d}"))
    await _drain(db)
    await db.orders.update_many({"cafe_id": cafe, "channel.key": "swiggy"}, {"$set": {"order_status": "completed"}})
    terms = await client.put("/v1/hub/reconcile/swiggy/terms", json={"commission_percent": 20, "commission_gst_percent": 18, "fees_paise": 500}, headers=owner)
    assert terms.json()["commission_bp"] == 2000
    orders = {o["channel"]["external_id"]: o for o in await db.orders.find({"cafe_id": cafe, "channel.key": "swiggy"}).to_list(20)}
    good = [_line(orders[f"R-{n:02d}"]) for n in range(6)]  # 6 clean lines
    o = orders
    planted = {
        "R-06": ("amount", _line(o["R-06"], order_total=o["R-06"]["total_paise"] / 100 - 20)),
        "R-07": ("commission", _line(o["R-07"], comm_bp=2500)),
        "R-08": ("commission_gst", _line(o["R-08"], gst_bp=0)),  # no GST charged, and the net agrees with that
        "R-09": ("fees", _line(o["R-09"], fees=1500)),
        "R-10": ("net", _line(o["R-10"], net_payout=1.0)),
        "GHOST-1": ("unknown_order", {"order_id": "GHOST-1", "order_total": 99, "commission": 19.8, "commission_gst": 3.56, "fees": 5, "net_payout": 70.64}),
    }
    # R-11 is left out of the file: "not_in_payout".
    rows = good + [row for _, row in planted.values()]
    today = datetime.now(timezone.utc).astimezone(IST).date()
    res = await client.post("/v1/hub/reconcile/swiggy/import", params={"date_from": (today - timedelta(days=1)).isoformat(), "date_to": today.isoformat()},
                            content=_csv(rows), headers={**owner, "content-type": "text/csv"})
    assert res.status_code == 200, res.text
    batch = (await client.get(f"/v1/hub/reconcile/batches/{res.json()['id']}", headers=owner)).json()
    flagged = {r["external_id"]: {f["kind"] for f in r["flags"]} for r in batch["flagged"]}
    expected = {ext: {kind} for ext, (kind, _) in planted.items()}
    expected["R-11"] = {"not_in_payout"}
    # The amount mismatch also shifts commission (computed on our total) and the net check on the platform's numbers;
    # the planted kind must be there, and no clean order may be flagged.
    assert set(flagged) == set(expected)
    for ext, kinds in expected.items():
        assert kinds <= flagged[ext], (ext, flagged[ext])
    assert flagged["R-07"] == {"commission"} and flagged["R-08"] == {"commission_gst"} and flagged["R-09"] == {"fees"} and flagged["R-10"] == {"net"}
    s = batch["summary"]
    assert s["lines"] == 12 and s["flagged"] == 7 and s["overcharged_paise"] > 0 and s["short_paid_paise"] >= o["R-11"]["total_paise"]
    assert len(batch["profit"]["orders"]) == 11 and batch["profit"]["dishes"]
    dispute = await client.get(f"/v1/hub/reconcile/batches/{res.json()['id']}/dispute.csv", headers=owner)
    assert dispute.status_code == 200 and "R-11" in dispute.text and "GHOST-1" in dispute.text and "R-00" not in dispute.text
    # Another restaurant can't open it; staff can't import.
    assert (await client.get(f"/v1/hub/reconcile/batches/{res.json()['id']}", headers=bearer(world["owner_b"]))).status_code in (402, 404)
    assert (await client.post("/v1/hub/reconcile/swiggy/import", params={"date_from": "2026-12-01", "date_to": "2026-12-01"},
                              content=_csv(rows), headers=bearer(world["staff_a"]))).status_code == 403


def test_line_checks_within_tolerance():
    terms = {**recon.DEFAULT_TERMS, "commission_bp": 2000, "fees_paise": 0}
    order = {"total_paise": 10_000}
    line = {"gross_paise": 10_000, "commission_paise": 2_050, "commission_gst_paise": 369, "fees_paise": 0, "net_paise": 7_581}
    assert recon.check_line(line, order, terms) == []  # ₹0.50 off: within ₹1 tolerance
    assert [f["kind"] for f in recon.check_line({**line, "commission_paise": 2_300, "commission_gst_paise": 414, "net_paise": 7_286}, order, terms)] == ["commission"]
    assert recon.check_line(line, None, terms)[0]["kind"] == "unknown_order"
    assert datetime
