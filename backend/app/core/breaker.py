"""
Circuit breakers, one per external provider (web push, WhatsApp, PrintNode, Razorpay, AI, later PetPooja and
aggregators). When a provider keeps failing, the breaker "opens": jobs for it are rescheduled instead of hammering it
(and without using up their retries). After a cool-down one trial call is let through ("half-open"); success closes
the breaker, failure opens it again.

State is per process (each server learns on its own within a few calls); it is shown on the jobs page.
"""
import time
from dataclasses import dataclass, field
from typing import Dict, List

FAILURES_TO_OPEN = 5
COOL_DOWN_SECONDS = 30.0


@dataclass
class CircuitBreaker:
    name: str
    failures_to_open: int = FAILURES_TO_OPEN
    cool_down_seconds: float = COOL_DOWN_SECONDS
    failures: int = 0
    opened_at: float = 0.0
    state: str = "closed"  # closed | open | half_open
    _trial_running: bool = field(default=False, repr=False)

    def allow(self) -> bool:
        """Whether a call may go out now."""
        if self.state == "closed":
            return True
        if self.state == "open" and time.monotonic() - self.opened_at >= self.cool_down_seconds:
            self.state = "half_open"
            self._trial_running = False
        if self.state == "half_open" and not self._trial_running:
            self._trial_running = True  # exactly one trial call
            return True
        return False

    def retry_in(self) -> float:
        """Seconds until the breaker lets a trial call through."""
        if self.state != "open":
            return 1.0
        return max(1.0, self.cool_down_seconds - (time.monotonic() - self.opened_at))

    def success(self) -> None:
        self.failures, self.state, self._trial_running = 0, "closed", False

    def failure(self) -> None:
        self.failures += 1
        if self.state == "half_open" or self.failures >= self.failures_to_open:
            self.state, self.opened_at, self._trial_running = "open", time.monotonic(), False


_breakers: Dict[str, CircuitBreaker] = {}


def breaker(name: str) -> CircuitBreaker:
    if name not in _breakers:
        _breakers[name] = CircuitBreaker(name)
    return _breakers[name]


def states() -> List[Dict[str, object]]:
    return [{"provider": b.name, "state": b.state, "failures": b.failures} for b in _breakers.values()]


def reset_all() -> None:
    _breakers.clear()
