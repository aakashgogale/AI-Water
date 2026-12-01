"""
The backend's background loops, started by the API (app/main.py) and, optionally, by a separate worker process
(python -m app.worker).

  * Singleton loops (sweepers, schedulers, the health monitor, the outbox relay) each hold a lease (app/core/leases.py)
    so exactly one server runs each, however many API servers are running.
  * The realtime tail runs in every API server: each one pushes events to its own WebSocket connections.

RUN_BACKGROUND (settings): "all" (default, as before: this process runs the loops) or "none" (an API server that
leaves them to a worker). The realtime tail always runs in API servers.
"""
import asyncio
from typing import Callable, List, Tuple

from app.config import settings
from app.core import jobs
from app.core.leases import run_singleton
from app.modules.push import jobs as push_jobs  # noqa: F401  (registers the push.* job handlers)
from app.modules.hub import delivery as hub_delivery  # noqa: F401  (registers the hub.delivery.* job handlers)
from app.modules.hub import inbox as hub_inbox
from app.modules.screens import alerts as order_ready_alerts
from app.modules.hub import service as hub_service  # noqa: F401  (registers the hub.* job handlers, one lane per channel)
from app.modules.announcements.service import run_scheduler as run_announcement_scheduler
from app.modules.billing.service import run_billing_sweeper
from app.modules.briefs.scheduler import run_brief_scheduler
from app.modules.campaigns.service import run_campaign_dispatcher
from app.modules.expenses import service as expenses_service
from app.modules.health.monitor import register_task, run_monitor
from app.modules.inventory import service as inventory_service
from app.modules.loyalty import service as loyalty_service
from app.modules.orders.sweeper import run_sweeper
from app.modules.printing import service as printing_service
from app.modules.privacy.service import run_retention_daily
from app.modules.realtime import outbox as order_outbox
from app.modules.realtime.event_bus import EventBus
from app.modules.reservations import service as reservations_service

# (lease / task name, loop). Each runs on one server at a time.
SINGLETONS: List[Tuple[str, Callable]] = [
    ("unpaid-order-sweeper", run_sweeper),
    ("billing-sweeper", run_billing_sweeper),
    ("daily-summary-scheduler", run_brief_scheduler),
    ("health-monitor", run_monitor),
    ("announcement-scheduler", run_announcement_scheduler),
    ("privacy-retention", run_retention_daily),
    ("campaign-dispatcher", run_campaign_dispatcher),
    ("kot-print-sweeper", printing_service.run_print_sweeper),
    # Publishes kitchen events left on orders by a request that stopped before publishing them.
    ("order-outbox-relay", order_outbox.run_relay),
    # Advanced inventory: brings orders' stock deductions up to date if an event was missed.
    ("inventory-sweeper", inventory_service.run_sweeper),
    # Loyalty: points for orders whose event was missed, and points lapsing after the restaurant's limit.
    ("loyalty-sweeper", loyalty_service.run_sweeper),
    # Reservations: confirmations and reminders on WhatsApp, no-shows, finished tables, stale waitlist entries.
    ("reservations-sweeper", reservations_service.run_sweeper),
    # Expenses: each recurring expense (rent, salaries ...) is created once when its month or week arrives.
    ("recurring-expenses", expenses_service.run_sweeper),
    # Online orders: raises prep time (and pauses platforms, when allowed) while the kitchen is overloaded.
    ("hub-overload-watcher", hub_inbox.run_watcher),
]


def start(db, *, singletons: bool, realtime_tail: bool) -> List[asyncio.Task]:
    """Starts the loops this process should run and registers them with the health monitor."""
    tasks: List[asyncio.Task] = []
    if realtime_tail:
        from app.modules.realtime.router import get_ws_hub

        tasks.append(asyncio.create_task(get_ws_hub().tail_event_store(db), name="realtime-event-tail"))
    if singletons:
        for name, loop in SINGLETONS:
            tasks.append(asyncio.create_task(run_singleton(db, name, lambda loop=loop: loop(db)), name=name))
        # Job workers are not singletons: every background process runs some; each job is claimed by one of them.
        tasks.append(asyncio.create_task(jobs.run_workers(db, settings.JOB_WORKERS), name="job-workers"))
    # KOTs print when an order reaches the kitchen, in whichever process published the event (an API request, or the
    # relay and sweepers in this process). Exactly once per published event.
    EventBus(db).subscribe(printing_service.on_domain_event)
    # Stock deductions and loyalty points follow order events (idempotent; their sweepers are the safety net).
    EventBus(db).subscribe(inventory_service.on_domain_event)
    EventBus(db).subscribe(loyalty_service.on_domain_event)
    # Pickup orders: "your order is ready" on WhatsApp, when the owner has it on.
    EventBus(db).subscribe(order_ready_alerts.on_domain_event)
    for task in tasks:
        register_task(task.get_name(), task)  # the health page alerts if one of these stops
    return tasks


async def stop(tasks: List[asyncio.Task]) -> None:
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
