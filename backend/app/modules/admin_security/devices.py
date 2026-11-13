"""A readable device description from a browser's User-Agent, for the sign-in history."""
import re
from typing import Dict, Optional

_BROWSERS = [
    ("Edge", r"Edg(?:e|A|iOS)?/([\d.]+)"),
    ("Opera", r"(?:OPR|Opera)/([\d.]+)"),
    ("Samsung Internet", r"SamsungBrowser/([\d.]+)"),
    ("Firefox", r"(?:Firefox|FxiOS)/([\d.]+)"),
    ("Chrome", r"(?:Chrome|CriOS)/([\d.]+)"),
    ("Safari", r"Version/([\d.]+).*Safari/"),
]


def describe_device(user_agent: Optional[str]) -> Dict[str, str]:
    ua = user_agent or ""
    browser = "Unknown browser"
    for name, pattern in _BROWSERS:
        m = re.search(pattern, ua)
        if m:
            browser = f"{name} {m.group(1).split('.')[0]}"
            break
    if not ua:
        browser = "Unknown"
    elif browser == "Unknown browser" and re.search(r"python|curl|httpx|postman|okhttp", ua, re.I):
        browser = "API client"

    if re.search(r"iPhone|iPad|iPod", ua):
        os_name = "iOS"
    elif "Android" in ua:
        os_name = "Android"
    elif "Windows" in ua:
        os_name = "Windows"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        os_name = "macOS"
    elif "CrOS" in ua:
        os_name = "ChromeOS"
    elif "Linux" in ua:
        os_name = "Linux"
    else:
        os_name = "Unknown OS"

    if re.search(r"iPad|Tablet", ua) or ("Android" in ua and "Mobile" not in ua):
        kind = "tablet"
    elif re.search(r"Mobile|iPhone|iPod", ua):
        kind = "mobile"
    elif ua and browser != "API client":
        kind = "desktop"
    else:
        kind = "other"

    return {"browser": browser, "os": os_name, "type": kind, "label": f"{browser} on {os_name}"}
