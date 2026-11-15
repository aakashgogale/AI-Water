"""Optional delivery through PrintNode (printnode.com): their client on the restaurant's PC prints our raw bytes."""
import base64
from typing import Any, Dict, List, Optional

import httpx

API = "https://api.printnode.com"
TIMEOUT = httpx.Timeout(10.0)


class PrintNodeError(Exception):
    pass


def _auth(api_key: str) -> httpx.BasicAuth:
    return httpx.BasicAuth(api_key, "")


async def list_printers(api_key: str) -> List[Dict[str, Any]]:
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        res = await client.get(f"{API}/printers", auth=_auth(api_key))
    if res.status_code == 401:
        raise PrintNodeError("PrintNode rejected the API key.")
    if res.status_code >= 400:
        raise PrintNodeError(f"PrintNode error {res.status_code}")
    return [
        {
            "id": p.get("id"),
            "name": p.get("name"),
            "computer": (p.get("computer") or {}).get("name"),
            "state": p.get("state"),
        }
        for p in res.json()
    ]


async def submit(api_key: str, printer_id: int, payload: bytes, title: str, idempotency_key: str) -> int:
    body = {
        "printerId": int(printer_id),
        "title": title[:100],
        "contentType": "raw_base64",
        "content": base64.b64encode(payload).decode("ascii"),
        "source": "HelloTable KOT",
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        res = await client.post(
            f"{API}/printjobs", json=body, auth=_auth(api_key), headers={"X-Idempotency-Key": idempotency_key[:100]}
        )
    if res.status_code >= 400:
        raise PrintNodeError(f"PrintNode refused the job ({res.status_code}): {res.text[:200]}")
    return int(res.json())


async def job_state(api_key: str, job_id: int) -> Optional[str]:
    """Latest state of a PrintNode job: new, sent_to_client, queued, in_progress, done, error, expired..."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        res = await client.get(f"{API}/printjobs/{int(job_id)}/states", auth=_auth(api_key))
    if res.status_code >= 400:
        return None
    states = [s for group in res.json() for s in group]
    if not states:
        return None
    return sorted(states, key=lambda s: s.get("createTimestamp") or "")[-1].get("state")
