"""Data coordinator: one cloud poll per interval for all selected sites."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import TimestampDataUpdateCoordinator, UpdateFailed

from .api import InstantOnAuthError, InstantOnClient, InstantOnError
from .const import (
    CONF_FOLLOW_ROOMS,
    CONF_NOTIFY_NEW,
    CONF_SCAN_INTERVAL,
    CONF_SITES,
    DEFAULT_SCAN_INTERVAL,
    DOMAIN,
    client_mac,
    client_name,
)
from .inventory import complete_inventory

_LOGGER = logging.getLogger(__name__)


@dataclass
class SiteData:
    site: dict[str, Any]
    clients: dict[str, dict[str, Any]] = field(default_factory=dict)  # keyed by MAC
    inventory: list[dict[str, Any]] = field(default_factory=list)


class InstantOnCoordinator(TimestampDataUpdateCoordinator[dict[str, SiteData]]):
    """Polls sites (incl. alert counts + health), clients and inventory."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, client: InstantOnClient) -> None:
        interval = entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=timedelta(seconds=interval),
        )
        self.client = client
        self.site_device_ids: dict[str, str] = {}  # site id -> device registry id
        self.internet = None  # InternetCoordinator when internet health is on
        self.namer = None  # ClientNamer when client name lookup is on
        self.history = None  # TalkerHistory: daily data totals for the Top talkers history views
        self.ha = None  # HaDevices: matches clients to Home Assistant devices by MAC
        self.not_in_ha: dict[str, list[dict[str, Any]]] = {}  # site id -> online clients Home Assistant doesn't know
        self._warned_missing: set[str] = set()
        self._known_devices: set[str] | None = None  # sites and devices that have entities

    async def _async_update_data(self) -> dict[str, SiteData]:
        wanted = set(self.config_entry.options.get(CONF_SITES) or self.config_entry.data.get(CONF_SITES, []))
        try:
            sites = await self.client.get_sites()
            result: dict[str, SiteData] = {}
            for site in sites:
                site_id = str(site.get("id"))
                if wanted and site_id not in wanted:
                    continue
                clients, (inventory, meta) = await asyncio.gather(
                    self.client.get_clients(site_id),
                    self.client.get_inventory(site_id),
                )
                inventory, added = complete_inventory(inventory, meta, clients)
                for dev in added:
                    if dev["id"] not in self._warned_missing:
                        self._warned_missing.add(dev["id"])
                        _LOGGER.warning(
                            "Instant On's inventory omits %s (%s); added it from the site's device list with limited details",
                            dev.get("name"), dev.get("model"),
                        )
                result[site_id] = SiteData(
                    site=site,
                    clients={m: c for c in clients if (m := client_mac(c))},
                    inventory=inventory,
                )
            self._check_new_devices(result)
            if self.namer:
                self.namer.schedule([c for sd in result.values() for c in sd.clients.values()])
            if self.history:
                for site_id, sd in result.items():
                    self.history.record(site_id, sd.clients, self.label)
            if self.ha:
                self._check_ha(result)
            return result
        except InstantOnAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except (InstantOnError, TimeoutError, OSError) as err:
            raise UpdateFailed(f"Instant On API error: {err}") from err

    def label(self, client: dict[str, Any]) -> dict[str, Any]:
        """How to show a client: Home Assistant's name and room when a Home Assistant device has its MAC, else the
        best name the lookups found (or Instant On's)."""
        if self.namer:
            lab = self.namer.label(client)
        else:
            lab = {"name": client_name(client) or client_mac(client), "source": "instant_on", "ip": client.get("ipAddress") or None}
        match = self.ha.lookup(client_mac(client)) if self.ha else None
        if not match:
            return {**lab, "area": None, "in_ha": False}
        if match["name"]:
            lab = {**lab, "name": match["name"], "source": "home_assistant"}
        return {**lab, "area": match["area"], "in_ha": True}

    def _check_ha(self, result: dict[str, SiteData]) -> None:
        opts = self.config_entry.options
        self.ha.sync_links(rooms=opts.get(CONF_FOLLOW_ROOMS, True))
        clients = [c for sd in result.values() for c in sd.clients.values()]
        self.ha.check_new(clients, self.label, opts.get(CONF_NOTIFY_NEW, True))
        self.not_in_ha = {
            site_id: [c for c in sd.clients.values() if c.get("status") == "up" and not self.ha.lookup(client_mac(c))]
            for site_id, sd in result.items()
        }

    def _check_new_devices(self, result: dict[str, SiteData]) -> None:
        """Reload the entry once when a new site, AP or switch appears, so it gets a device and entities."""
        found = set(result) | {
            dev_id for sd in result.values() for dev in sd.inventory if (dev_id := dev.get("id") or dev.get("macAddress"))
        }
        if self._known_devices is None:
            self._known_devices = found
            return
        if new := found - self._known_devices:
            self._known_devices |= new
            _LOGGER.info("New Instant On site or device found (%d); reloading to add it", len(new))
            self.hass.config_entries.async_schedule_reload(self.config_entry.entry_id)
