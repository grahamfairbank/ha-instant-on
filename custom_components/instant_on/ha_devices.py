"""Line Instant On clients up with the devices Home Assistant already knows, by MAC address.

Home Assistant is the source of truth for what a device is called and which room it's in; Instant On says how it's
connected. So a client that matches a Home Assistant device (a Sonos, a camera, a TV) takes that device's name, and
its "Network link" device can follow that device's room. Clients that match nothing are "not in Home Assistant":
anything new on the network that you haven't set up, and the integration can tell you when one first appears.
"""
from __future__ import annotations

import logging
import time
from typing import Any

from homeassistant.components import persistent_notification
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.storage import Store

from .const import DOMAIN, client_mac, is_online, is_wireless

_LOGGER = logging.getLogger(__name__)

EVENT_NEW_CLIENT = f"{DOMAIN}_new_client"


def device_entry_ids(dev: dr.DeviceEntry) -> set[str]:
    """The config entries behind a device. Home Assistant 2026.11+ gives each device one (`config_entry_id`); reading
    the old `config_entries` there costs a stack inspection per read, which adds up to seconds across a registry."""
    if (eid := getattr(dev, "config_entry_id", None)) is not None:
        return {eid}
    return set(getattr(dev, "config_entries", ()))


def owned_only_by_us(hass: HomeAssistant, dev: dr.DeviceEntry) -> bool:
    """True when every integration behind this device is Instant On (its own trackers, APs, switches)."""
    entries = [hass.config_entries.async_get_entry(eid) for eid in device_entry_ids(dev)]
    return all(e is None or e.domain == DOMAIN for e in entries)


class HaDevices:
    """MAC -> Home Assistant device index, rebuilt only when the device or area registry changes."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self.hass = hass
        self.entry_id = entry_id
        self._index: dict[str, dict[str, Any]] | None = None
        self._store: Store = Store(hass, 1, f"{DOMAIN}.seen.{entry_id}")
        self._seen: dict[str, int] | None = None  # MAC -> first seen; None until loaded

    async def async_load(self) -> None:
        data = await self._store.async_load()
        self._seen = data.get("seen", {}) if isinstance(data, dict) else None  # None: first run, learn silently

    @callback
    def async_listen(self) -> list:
        """Mark the index stale when devices or areas change. Returns the unsubscribe callbacks."""
        @callback
        def stale(_: Event) -> None:
            self._index = None

        bus = self.hass.bus
        return [bus.async_listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, stale), bus.async_listen(ar.EVENT_AREA_REGISTRY_UPDATED, stale)]

    def _ours(self, dev: dr.DeviceEntry) -> bool:
        """True when every integration behind this device is Instant On (its own trackers, APs, switches)."""
        return owned_only_by_us(self.hass, dev)

    def _build(self) -> dict[str, dict[str, Any]]:
        areas = ar.async_get(self.hass)
        out: dict[str, dict[str, Any]] = {}
        for dev in dr.async_get(self.hass).devices:  # iterating yields entries (mapping use is deprecated and slow)
            if dev.disabled_by or self._ours(dev):
                continue
            macs = [dr.format_mac(v) for k, v in dev.connections if k == dr.CONNECTION_NETWORK_MAC]
            if not macs:
                continue
            area = areas.async_get_area(dev.area_id) if dev.area_id else None
            info = {"device_id": dev.id, "name": dev.name_by_user or dev.name, "area_id": dev.area_id, "area": area.name if area else None}
            for mac in macs:
                out.setdefault(mac, info)
        return out

    def lookup(self, mac: str | None) -> dict[str, Any] | None:
        """The Home Assistant device with this MAC address, if any other integration set one up."""
        if not mac:
            return None
        if self._index is None:
            self._index = self._build()
        return self._index.get(dr.format_mac(mac))

    # ------------------------------------------------------------------ after each poll
    @callback
    def sync_links(self, rooms: bool) -> int:
        """Keep each client's network link device named after the Home Assistant device it matches (a name you
        gave it yourself always wins) and, when `rooms` is on, in the same room."""
        reg = dr.async_get(self.hass)
        moved = 0
        for dev in dr.async_entries_for_config_entry(reg, self.entry_id):
            if any(len(i) >= 2 and i[0] == DOMAIN for i in dev.identifiers):
                continue  # sites, APs and switches: their room is the user's choice
            mac = next((v for k, v in dev.connections if k == dr.CONNECTION_NETWORK_MAC), None)
            match = self.lookup(mac)
            if not match:
                continue
            changes: dict[str, Any] = {}
            if match["name"] and dev.name != match["name"]:
                changes["name"] = match["name"]
            if rooms and match["area_id"] and dev.area_id != match["area_id"]:
                changes["area_id"] = match["area_id"]
                moved += 1
            if changes:
                reg.async_update_device(dev.id, **changes)
        if moved:
            _LOGGER.debug("Moved %d network link device(s) to their device's room", moved)
        return moved

    @callback
    def check_new(self, clients: list[dict[str, Any]], label, notify: bool) -> list[dict[str, Any]]:
        """Tell the user about clients never seen before that Home Assistant doesn't know. Returns them."""
        now = int(time.time())
        macs = {m: c for c in clients if (m := client_mac(c))}
        if self._seen is None:  # first run: everything already on the network counts as known
            self._seen = dict.fromkeys(macs, now)
            self._store.async_delay_save(lambda: {"seen": self._seen}, 10)
            return []
        new = [c for m, c in macs.items() if m not in self._seen]
        if not new:
            return []
        for m in (client_mac(c) for c in new):
            self._seen[m] = now
        self._store.async_delay_save(lambda: {"seen": self._seen}, 10)
        unknown = [c for c in new if is_online(c) and not self.lookup(client_mac(c))]
        for c in unknown:
            lab = label(c)
            via = c.get("deviceName") or ""
            port = (c.get("connectedToPorts") or [{}])[0].get("portNumber")
            where = f"{via} port {port}" if port and not is_wireless(c) else via
            data = {"mac": client_mac(c), "name": lab.get("name"), "vendor": lab.get("vendor"), "ip": lab.get("ip"),
                    "connected_to": where or None, "connection": "wireless" if is_wireless(c) else "wired"}
            self.hass.bus.async_fire(EVENT_NEW_CLIENT, data)
            if notify:
                details = " · ".join(str(x) for x in (lab.get("vendor"), data["ip"], f"on {where}" if where else None, data["mac"]) if x)
                persistent_notification.async_create(
                    self.hass,
                    f"**{data['name']}** joined your network and isn't a device in Home Assistant.\n\n{details}\n\n"
                    "If you don't recognize it, check the Instant On app. Turn these messages off in the "
                    "Instant On integration's options.",
                    title="New device on your network",
                    notification_id=f"{DOMAIN}_new_{data['mac']}",
                )
        return unknown
