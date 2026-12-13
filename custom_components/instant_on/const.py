"""Constants for the HPE Instant On integration."""
from __future__ import annotations

from typing import Any

DOMAIN = "instant_on"

PORTAL_SETTINGS_URL = "https://portal.instant-on.hpe.com/settings.json"
API_VERSION = "7"
TOKEN_LIFETIME_FALLBACK = 3600  # seconds, used if token response has no expires_in

CONF_SITES = "sites"
CONF_TRACK_CLIENTS = "track_clients"
CONF_SHOW_PANEL = "show_panel"
CONF_INTERNET = "internet_health"
CONF_SPEEDTEST_HOURS = "speedtest_hours"
DEFAULT_SPEEDTEST_HOURS = 6  # 0 turns scheduled speed tests off
CONF_NAME_LOOKUP = "name_lookup"
CONF_ACCEPT_RISK = "accept_risk"
CONF_ACTIVE_SCAN = "active_scan"
CONF_FOLLOW_ROOMS = "follow_rooms"
CONF_NOTIFY_NEW = "notify_new_clients"

PANEL_URL_PATH = "instant-on"
PANEL_TITLE = "Network"
PANEL_ICON = "mdi:lan"
CONF_SCAN_INTERVAL = "scan_interval"
DEFAULT_SCAN_INTERVAL = 60  # be polite to an unofficial cloud API
MIN_SCAN_INTERVAL = 30


def client_mac(client: dict) -> str | None:
    mac = client.get("macAddress") or client.get("mac")
    return mac.lower() if mac else None


def client_name(client: dict) -> str | None:
    return client.get("name") or client.get("hostName")


def is_wireless(client: dict) -> bool:
    if (kind := client.get("clientType")) is not None:
        return kind == "wireless"
    return bool(client.get("wirelessNetworkId"))


def is_online(item: dict) -> bool:
    """clientSummary also lists recently-seen clients with status "down"."""
    return item.get("status") == "up"


# Hypervisors' virtual NIC prefixes: VMware, Hyper-V, Xen, VirtualBox, Parallels, QEMU/KVM, Proxmox.
VIRTUAL_OUIS = frozenset({"00:0c:29", "00:50:56", "00:05:69", "00:1c:14", "00:15:5d", "00:16:3e", "08:00:27", "00:1c:42", "52:54:00", "bc:24:11"})


def port_member(client: dict, lab: dict | None, name: str) -> dict[str, Any]:
    """One device seen on a switch port, for listing what shares it: name, vendor, and whether its MAC is a hypervisor's."""
    mac = (client_mac(client) or "").lower()
    return {"name": name, "vendor": (lab or {}).get("vendor"), "virtual": mac[:8] in VIRTUAL_OUIS}


def shared_port(members: list[dict[str, Any]]) -> str | None:
    """What a port with several devices on it probably is: a hypervisor (any VM MAC) or a switch or hub."""
    if len(members) < 2:
        return None
    return "hypervisor" if any(m.get("virtual") for m in members) else "switch"


def flow_rank(client: dict, lab: dict | None) -> tuple[int, int, int]:
    """How well a client represents the switch port it shares with others (lower is better): the device Home Assistant
    knows, then one with a real name, then a physical MAC over a virtual one (VMs, containers and bridges use locally
    administered addresses or their hypervisor's prefix)."""
    lab = lab or {}
    mac = client_mac(client) or ""
    named = lab.get("source") not in ("random_mac", "vendor", "mac") if lab.get("source") else bool(client_name(client))
    virtual = bool(mac) and (bool(int(mac[:2], 16) & 0x02) or mac[:8] in VIRTUAL_OUIS)
    return (0 if lab.get("in_ha") else 1, 0 if named else 1, 1 if virtual else 0)
