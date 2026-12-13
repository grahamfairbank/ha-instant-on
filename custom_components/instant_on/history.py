"""Daily data totals per client, for the Top talkers 1 / 7 / 30 day views.

Instant On only reports each client's data for the last 24 hours (or since it connected, if that's more recent), and
ignores any request for a longer period. So once a day the integration saves that 24-hour total for every client and
keeps 90 days of them; the 7-, 30- and 90-day views add up the saved days.

Wired clients report the traffic of the switch port they sit behind, so clients sharing a port are one "flow", the
same as in the live Top talkers list. Wireless clients are keyed by MAC.
"""
from __future__ import annotations

from collections.abc import Callable
import time
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN, client_mac, flow_rank, is_wireless, port_member, shared_port

KEEP_DAYS = 90
SNAPSHOT_EVERY = 86400 - 600  # once a day; a little slack so the save time doesn't drift with the poll interval
SAVE_DELAY = 30
TOP = 8


def _bytes(c: dict[str, Any], key: str) -> int:
    """This client's data total in the period Instant On reports (24 h, or since it connected)."""
    val = (c.get("dataTraffic") or {}).get(key)
    if val is None:
        val = c.get(key)
    return int(val or 0)


def flow_key(c: dict[str, Any]) -> str | None:
    port = (c.get("connectedToPorts") or [{}])[0]
    if is_wireless(c) or not port.get("deviceId"):
        return client_mac(c)
    return f"{port.get('deviceId')}#{port.get('portNumber')}"


def daily_flows(clients: dict[str, dict], label: Callable | None = None) -> dict[str, dict[str, Any]]:
    """Each flow's data in the last 24 hours, with what the card needs to show it. Includes clients that left."""
    out: dict[str, dict[str, Any]] = {}
    for c in clients.values():
        if not (key := flow_key(c)):
            continue
        lab = label(c) if label else {}
        name = lab.get("name") or c.get("name") or c.get("hostName") or client_mac(c)
        down = _bytes(c, "downstreamDataTransferredInBytes")
        up = _bytes(c, "upstreamDataTransferredInBytes")
        rank = flow_rank(c, lab)
        if key in out:
            row = out[key]
            if rank < row["_rank"]:  # name the port after its best-known client, not whichever the API listed first
                row["names"].insert(0, name)
                row["members"].insert(0, port_member(c, lab, name))
                row.update(_rank=rank, kind=lab.get("kind"), vendor=lab.get("vendor"))
            else:
                row["names"].append(name)
                row["members"].append(port_member(c, lab, name))
            # Same port, same figures; keep the largest in case one client's report is older.
            row["down"], row["up"] = max(row["down"], down), max(row["up"], up)
            continue
        port = (c.get("connectedToPorts") or [{}])[0]
        wireless = is_wireless(c)
        out[key] = {
            "_rank": rank,
            "names": [name],
            "members": [port_member(c, lab, name)],
            "kind": lab.get("kind"),
            "vendor": lab.get("vendor"),
            "type": "wireless" if wireless else "wired",
            "via": c.get("deviceName"),
            "port": None if wireless else port.get("portNumber"),
            "band": c.get("wirelessBand"),
            "down": down,
            "up": up,
        }
    return out


def top_rows(flows: dict[str, dict[str, Any]], limit: int = TOP) -> list[dict[str, Any]]:
    rows = [f for f in flows.values() if f["down"] + f["up"] > 0]
    rows.sort(key=lambda f: f["down"] + f["up"], reverse=True)
    out = []
    for f in rows[:limit]:
        # Data saved before 0.8.5 has names only, no vendors; list those names without a guess at what the port is.
        members = f.get("members") or [{"name": n, "vendor": None, "virtual": False} for n in f["names"]]
        wired = f.get("type") == "wired" and len(members) > 1
        out.append({
            "name": f["names"][0],
            "others": len(f["names"]) - 1,
            "shared": (shared_port(members) if f.get("members") else "switch") if wired else None,
            "members": members if wired else None,
            **{k: f.get(k) for k in ("type", "via", "port", "band", "kind", "vendor", "down", "up")},
        })
    return out


class TalkerHistory:
    """Saved daily totals for every site of one config entry."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store: Store = Store(hass, 1, f"{DOMAIN}.talkers.{entry_id}")
        # site id -> {"last": epoch, "days": [{"at": epoch, "flows": {key: [down, up]}}], "meta": {key: {...}}}
        self.sites: dict[str, dict[str, Any]] = {}

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        if isinstance(data.get("sites"), dict):
            self.sites = data["sites"]

    def record(self, site_id: str, clients: dict[str, dict], label: Callable | None = None, now: float | None = None) -> bool:
        """Save today's totals if a day has passed since the last save. Returns True when it saved."""
        now = now or time.time()
        site = self.sites.setdefault(site_id, {"last": 0, "days": [], "meta": {}})
        if now - site.get("last", 0) < SNAPSHOT_EVERY:
            return False
        flows = daily_flows(clients, label)
        site["days"] = [*site.get("days", []), {"at": int(now), "flows": {k: [f["down"], f["up"]] for k, f in flows.items()}}][-KEEP_DAYS:]
        site["last"] = int(now)
        meta = site.setdefault("meta", {})
        meta.update({k: {x: f[x] for x in ("names", "members", "kind", "vendor", "type", "via", "port", "band")} for k, f in flows.items()})
        kept = {k for day in site["days"] for k in day["flows"]}
        site["meta"] = {k: v for k, v in meta.items() if k in kept}
        self._store.async_delay_save(lambda: {"sites": self.sites}, SAVE_DELAY)
        return True

    def period(self, site_id: str, days: int, live: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
        """Top flows over the last `days` saved days, with how many days are actually saved."""
        site = self.sites.get(site_id) or {}
        saved = (site.get("days") or [])[-days:]
        totals: dict[str, list[int]] = {}
        for day in saved:
            for key, (down, up) in day["flows"].items():
                t = totals.setdefault(key, [0, 0])
                t[0] += down
                t[1] += up
        flows: dict[str, dict[str, Any]] = {}
        for key, (down, up) in totals.items():
            # Prefer today's names (they improve as name lookups finish), else the ones saved with the data.
            info = (live or {}).get(key) or (site.get("meta") or {}).get(key) or {"names": [key], "type": "wired"}
            flows[key] = {**info, "down": down, "up": up}
        return {"days": len(saved), "since": saved[0]["at"] if saved else None, "rows": top_rows(flows)}

    async def async_remove(self) -> None:
        await self._store.async_remove()
