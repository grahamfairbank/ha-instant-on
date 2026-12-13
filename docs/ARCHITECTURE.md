# Architecture

This document explains how the `instant_on` integration and its dashboard card fit together, for contributors and anyone reviewing the code.

## Overview

```mermaid
flowchart LR
  subgraph Browser["Browser · Home Assistant frontend"]
    CARD[instant-on-card.js<br/>custom:instant-on-card]
  end
  subgraph HA["Home Assistant · custom_components/instant_on"]
    INIT[__init__.py<br/>setup · serves the card]
    CF[config_flow.py<br/>setup · re-auth · options]
    CO[coordinator.py<br/>TimestampDataUpdateCoordinator]
    API[api.py<br/>InstantOnClient]
    OV[overview.py<br/>card snapshot]
    WS[websocket.py<br/>instant_on/overview]
    S[sensor.py]
    B[binary_sensor.py]
    T[device_tracker.py]
    D[diagnostics.py]
    CF --> API
    CO --> API
    CO --> S & B & T & D
    WS --> CO
    WS --> OV
    S --> OV
  end
  subgraph Cloud["HPE Instant On cloud (unofficial)"]
    SET[portal.instant-on.hpe.com<br/>/settings.json]
    SSO[sso.arubainstanton.com<br/>validate · authorize · token]
    REST[portal.instant-on.hpe.com<br/>/api/sites/...]
  end
  INIT -. "GET /instant_on/instant-on-card.js" .-> CARD
  CARD -- "callWS instant_on/overview (30 s)" --> WS
  CARD -- "callWS history/history_during_period (5 min)" --> REC[(Recorder)]
  S --> REC
  API -->|1| SET
  API -->|2-4| SSO
  API -->|5 Bearer + x-ion-api-version: 7| REST
```

The integration follows the standard Home Assistant **hub + coordinator** pattern:

- **One config entry per Instant On account.** The entry stores the email, password and selected site IDs.
- **One coordinator per entry.** All entities read from it, so each poll is a single batch of API calls, however many entities exist.
- **Entities never call the API.** They only read from `coordinator.data`.
- **The card never calls the API either.** It reads a snapshot of the coordinator data over Home Assistant's websocket, plus the
  history Home Assistant has recorded for the integration's sensors.

## Files

| File | Responsibility |
|---|---|
| `api.py` | Async `aiohttp` client: discovery, PKCE sign-in, token cache, authenticated GETs. No Home Assistant imports, so it can be tested on its own. |
| `const.py` | Constants and small pure helpers (`client_mac`, `client_name`, `is_wireless`, `is_online`). |
| `coordinator.py` | Polls sites, then clients and inventory for each site in parallel. Converts API errors into `ConfigEntryAuthFailed` or `UpdateFailed`. Reloads the entry once when a new site, AP or switch appears. A `TimestampDataUpdateCoordinator`, so the card can show when data was last fetched. Also holds `site_device_ids`. |
| `__init__.py` | `async_setup` registers the websocket command, serves the card file and adds it to every frontend page. `async_setup_entry` creates the client and coordinator, registers a device for each site, sets up the platforms, then adds or removes the Network sidebar panel. |
| `config_flow.py` | `user` step (credentials) → `sites` step (multi-select), `reauth_confirm`, and the options flow. |
| `entity.py` | `InstantOnEntity` base class and `DeviceInfo` builders for sites and network devices. |
| `inventory.py` | `complete_inventory()`: adds devices that the inventory's `metaData…siteDevices` lists but its `elements` omit, using switch-port and client data for uplink and radios. No Home Assistant imports. |
| `overview.py` | Pure function `build_site()` that turns raw API data into the compact snapshot the card draws, and `talkers()` / `site_throughput()`, which count each switch port once. No Home Assistant imports. |
| `websocket.py` | `instant_on/overview` command: builds a snapshot for every site of every loaded entry, adding the entity IDs the card needs for history. |
| `sensor.py` | Site sensors (`SiteSensor`) and per-device sensors (`DeviceSensor`), defined with entity descriptions and `value_fn`s. |
| `binary_sensor.py` | One connectivity sensor per inventory device. |
| `device_tracker.py` | One `ScannerEntity` per client MAC. New clients are added as they appear. Created disabled by default. |
| `internet.py` | `InternetCoordinator`: internet health probes every 30 s, the speed test and its schedule, and `host_link()` (the HA host's own NIC). |
| `button.py` | **Run speed test** button. |
| `history.py` | `TalkerHistory`: saves each client's (or switch port's) 24-hour data total once a day, keeps 90 days in `.storage/instant_on.talkers.<entry_id>`, and returns the top flows for 7, 30 or 90 days. `daily_flows()` / `top_rows()` build the 1-day view from live data. See [Top talkers history](#top-talkers-history). |
| `names.py` | `ClientNamer`: resolves and caches names, vendor and device type per client MAC. See [Client names](#client-names). |
| `ha_devices.py` | `HaDevices`: MAC → Home Assistant device index (name, room), keeps network link devices' names and rooms in step, and reports new clients that aren't in Home Assistant. See [Home Assistant devices](#home-assistant-devices). |
| `diagnostics.py` | Dumps the coordinator data with credentials and personal fields redacted. |
| `frontend/instant-on-card.js` | The dashboard card (`instant-on-card`) and the sidebar panel (`instant-on-panel`): dependency-free web components, no build step. |

## Authentication

```mermaid
sequenceDiagram
  participant C as InstantOnClient
  participant P as portal.instant-on.hpe.com
  participant S as sso.arubainstanton.com
  C->>P: GET /settings.json
  P-->>C: restApiUrl, ssoFqdn, ssoClientIdAuthZ, ssoRedirectUrl
  Note over C: generate PKCE verifier + S256 challenge, random state
  C->>S: POST /aio/api/v1/mfa/validate/full (username, password)
  S-->>C: { access_token: <session token> }  (HTTP 400 if bad creds)
  C->>S: GET /as/authorization.oauth2?...&sessionToken=… (no redirect follow)
  S-->>C: 302 Location: <redirect>?code=…&state=…
  C->>S: POST /as/token.oauth2 (authorization_code, code_verifier)
  S-->>C: { access_token, expires_in: 1799, refresh_token, id_token }
  C->>P: GET /api/sites/ (Authorization: Bearer, x-ion-api-version: 7)
  Note over C: about 29 minutes later
  C->>S: POST /as/token.oauth2 (refresh_token, client_id)
  S-->>C: { access_token, refresh_token (new, single use), expires_in: 1799 }
```

- **Discovery first.** Hostnames and the OAuth client ID come from `settings.json` and are never hard-coded, so a portal migration
  (like the earlier move from `portal.arubainstanton.com`) keeps working.
- **Token lifetime.** Tokens are cached until `expires_in - 60 s`, then renewed with the `refresh_token` grant (one request). Refresh tokens
  are single use: each renewal returns a new one, and the old one stops working. If renewal fails, the client signs in again in full (3 requests).
- **Concurrency.** An `asyncio.Lock` around the token check means requests running in parallel trigger only one sign-in.
- **401 handling.** On a 401, the token is marked expired and the request is retried once. A second 401 raises `InstantOnAuthError`.
- **Isolation.** The client has its own `ClientSession`, so SSO cookies never leak into Home Assistant's shared session.

## Polling and data model

Each update (default every 60 s, configurable from 30 to 3600 s):

```
GET /api/sites/                              -> filter to selected site IDs
for each site (sites in sequence; the two calls per site in parallel):
    GET /api/sites/{id}/clientSummary        -> SiteData.clients  (dict keyed by lower-case MAC)
    GET /api/sites/{id}/inventory            -> SiteData.inventory (plus devices only listed in metaData.siteDevices)
```

`coordinator.data` is `dict[site_id, SiteData]`, where `SiteData.site` is the raw site record. The site record already includes
`activeAlertsCount`, `activeAlertsCounters`, `latestActiveAlert`, `health` and `currentHealthScore`, so `/alerts` is not polled.
The inventory includes everything the card needs: radios, switch ports, PoE and uplinks.

### Rules from live data

| Rule | Why |
|---|---|
| Connected means `status == "up"` | `clientSummary` also lists recently seen clients with `status: "down"` |
| Wired or wireless comes from `clientType` | Falls back to `wirelessNetworkId` being set |
| Clients and devices are keyed by MAC | `id` equals the MAC for both clients and inventory devices |
| `ipAddress` may be `""` | Most wired clients report no IP |
| **Count throughput once per switch port** | A wired client reports the throughput of the port it's behind. When several clients share a port (an unmanaged switch, a Sonos system), they all report the same number. `overview.talkers()` groups wired clients by `(deviceId, portNumber)` from `connectedToPorts`. Without this, site throughput read 262 Mb/s instead of about 100 Mb/s on the test site. A shared port's row carries `members` (name, vendor, `virtual`) and `shared` (`hypervisor` if any member has a VM MAC prefix from `const.VIRTUAL_OUIS`, else `switch`); the card titles it by switch and port instead of one device. Saved history keeps `members` too; days saved before 0.8.5 have names only, so they show as `switch`. |
| Gateway name comes from the root switch | The router usually isn't an Instant On device; the root switch's `uplinkDeviceName` names it (for example a MikroTik router). |

## Internet health

A second coordinator, `InternetCoordinator` (`internet.py`), runs when **Monitor internet health** is on. It's stored on
`coordinator.internet` and doesn't depend on Instant On.

Every 30 s, in parallel:

| Probe | Method | Notes |
|---|---|---|
| Latency, jitter, loss | 5 × TCP connect to `1.1.1.1:443` and `8.8.8.8:443` (2 s timeout each) | Home Assistant usually has no raw-socket permission for ICMP. Latency and jitter use the faster target; loss uses the worse one. |
| DNS | Raw UDP `A` query for `www.google.com` to the first `nameserver` in `/etc/resolv.conf`, and to `1.1.1.1` | Run in the executor (blocking sockets) |
| HTTPS | `GET https://www.google.com/generate_204` with `Connection: close` | Includes TCP and TLS setup each time |
| Host link | `/proc/net/route` (default route interface), then `/sys/class/net/<if>/speed`, `/wireless`, `/device/driver` | On HA OS the core container shares the host's network namespace, so this is the real NIC. Drivers `virtio_net`, `vmxnet3`, `hv_netvsc` and the like mean a VM. |
| Trace | `https://1.1.1.1/cdn-cgi/trace` | Every 10 min while up: public IP and Cloudflare location |

**Status:** `down` when both TCP targets and HTTPS fail; `degraded` at 10% or more loss, over 80 ms latency, or HTTPS failing; otherwise `healthy`.
`outage_since` is set at the first `down` sample.

**Speed test** (`async_run_speedtest`): runs in an executor thread with its own event loop and aiohttp session (`_run_speedtest`), so it
neither slows Home Assistant's loop nor is slowed by it. Latency is the best of two `bytes=0` requests on an open connection. Then 8 streams
repeat `__down?bytes=25000000` (Cloudflare refuses more than 50 MB per request) for 8 s or 250 MB, and 8 streams post 25 MB bodies to `__up`
for 6 s or 100 MB; the first second of each phase is ramp-up and isn't counted. A stream that is refused or rate-limited (HTTP 429) just
stops; the test fails only if no data moved. A lock stops overlapping runs, and a 5-minute cooldown applies to scheduled
runs (the button bypasses it). It runs every N hours (`async_track_time_interval`), or never when N = 0, plus once 2 minutes after setup
unless the last saved result is younger than N hours. The last result is saved in `.storage/instant_on.speedtest.<entry_id>`, so restarts
and reloads don't cost an extra test. The result is marked `capped` when the faster direction reaches 85% or more of the host's link speed.
Download and upload sensors are `RestoreSensor`s too.

**In the card:** the `instant_on/overview` payload has an `internet` object (the latest probe data, `link`, `speed`, `speed_running` and
`entities`). The card reads 24 h of latency and loss history and 7 days of status, download and upload history from the recorder. Uptime is the
share of recorded time not `down`; the strip shows the worst state in each hour. **Run now** presses the button entity, then refreshes after
15, 35 and 60 s.

## Client names

`ClientNamer` (`names.py`) runs when **Look up names for unnamed clients** is on. It's stored on `coordinator.namer`. After each successful poll,
the coordinator calls `namer.schedule(clients)`, which starts a background refresh unless one is already running. When the refresh
finishes, it calls `coordinator.async_update_listeners()`, so entities and the card pick up new names without waiting for the next poll.
The cache is saved only when something changed, and at most every 10 minutes. The MAC vendor list is read from the cached copy at setup and
downloaded again in the background when it's missing or older than 30 days, so setup never waits for it. Background work is cancelled when
the entry unloads.

Per refresh:

1. **Optional subnet sweep** (option off by default, at most hourly): one empty UDP datagram to port 9 on every host of the HA host's
   directly connected IPv4 networks of /24 or smaller (Docker and HA-internal ranges are skipped), so the kernel ARPs them.
2. **Bulk sources**, gathered in parallel:
   - `/proc/net/arp`: MAC → IP
   - `dhcp.async_get_address_data_internal()`: MAC → IP and hostname. This is an internal Home Assistant API, so it's wrapped and optional.
   - Home Assistant's zeroconf cache: A records give host → IP, and SRV records give host → service instances (the friendly name is the part
     after `@`, as Sonos uses). Indexed by IP, by a 12-hex-digit MAC found in the hostname, and by the last 6 hex digits when only one host has them.
   - the device registry: names of other integrations' devices with a MAC connection, ignoring bare MACs and this integration's own devices.
3. **Per client:** vendor from the OUI table (36-, 28- and 24-bit prefixes), whether the MAC is randomized (locally administered bit), IP
   (Instant On, then DHCP, then ARP, then mDNS), then, at most every 6 h and 8 at a time, reverse DNS and a NetBIOS node-status query
   (UDP 137), each with a 2 s timeout.

`label(client)` picks the display name: Instant On name, then HA device name, mDNS, DHCP hostname, reverse DNS, NetBIOS, `"<vendor> · <last 3 bytes>"`,
`"Private address · …"`, and finally the MAC. MAC-like strings are never accepted as names. Device type comes from mDNS service types first
(`_sonos._tcp`, `_ipp._tcp`, …), then vendor keywords.

**Vendor database:** `https://www.wireshark.org/download/automated/data/manuf.gz`, saved as `.storage/instant_on.manuf.gz` and re-downloaded
when it's more than 30 days old. If the download fails, the cached copy is used. **Cache:** `.storage/instant_on.client_names`.

`overview.build_site(..., label)` uses the labels for Top talkers and builds `client_list` (every client, online first) for the card's
Clients section. Everything outside `names.py` calls `coordinator.label(client)` instead, which lays the Home Assistant match on top
(next section), so a Home Assistant device's name beats the Instant On name. It works with name lookup off too.

## Home Assistant devices

`HaDevices` (`ha_devices.py`, on `coordinator.ha`, always on) indexes every device-registry entry that has a MAC connection, isn't
disabled and belongs to at least one other integration (devices that only this integration owns, such as its own client trackers, APs and
switches, are skipped). Each entry gives `{device_id, name (yours first), area_id, area name}`. The index is rebuilt lazily after a
`device_registry_updated` or `area_registry_updated` event, so a poll costs a dictionary lookup per client.

`coordinator.label(client)` = the `ClientNamer` label (or Instant On's name) plus `area` and `in_ha`; with a match, `name` becomes the Home
Assistant device's name and `source` becomes `home_assistant`. Client rows in the card payload carry `area` and `in_ha`.

After each successful poll, `coordinator._check_ha()`:

1. **`sync_links(rooms)`**: for each of this entry's devices with a MAC connection and no `instant_on` identifier (the network link devices
   created for client trackers), sets the registry `name` to the matched device's name (a `name_by_user` still wins) and, when **Keep each
   client's network link in the same room as its device** is on, `area_id` to the matched device's room. Nothing happens without a match or
   when the matched device has no room. A matched client's tracker returns `name = None`, so its friendly name is the device name alone.
2. **`check_new(clients, label, notify)`**: compares client MACs with `.storage/instant_on.seen.<entry_id>` (`{mac: first_seen}`). On the
   first run it records every current client silently. After that, each MAC not in the list is added. If it's online and matches no Home
   Assistant device, it fires `instant_on_new_client` (`mac`, `name`, `vendor`, `ip`, `connected_to`, `connection`) and, when **Tell me when
   a device Home Assistant doesn't know joins the network** is on, creates a persistent notification with id `instant_on_new_<mac>`.
3. **`not_in_ha`**: online clients per site with no match, read by `sensor.<site>_clients_not_in_home_assistant` (count, with up to 50
   clients in the `clients` attribute, which isn't recorded).

## Top talkers history

Instant On reports each client's data in `dataTraffic.downstreamDataTransferredInBytes` / `upstream…`, for the last 24 hours
(`dataTransferredPeriodEnum: "24hours"`), or since it connected if that's more recent (`"custom"`, with
`dataTransferredCustomPeriodStartTime`). The API ignores requests for longer periods: tested in December 2026 with
`dataTransferredPeriod`, `dataTransferredPeriodEnum`, `period`, `timePeriod`, `timeRange`, start-time parameters and `custom`.

- **Flows** match the live Top talkers list: one per wireless MAC, one per switch port for wired clients (`deviceId#portNumber`),
  because every client behind a port reports the port's traffic. Clients that left within the last 24 hours are included.
- **Saving:** after each poll, `TalkerHistory.record()` saves every flow's `[down, up]` bytes once at least 23 h 50 m have passed
  since the last save (the first save happens on the first poll), plus the names, type, AP or switch port to show it with. It keeps
  the last 90 saves and drops names no saved day refers to. Writes go through `Store.async_delay_save`, once a day.
- **Views:** the `instant_on/overview` payload has `top_history` per site: `"1"` from live data, and `"7"` / `"30"` / `"90"` summed over the
  last 7, 30 or 90 saves, each with `days` (how many saves exist) so the card can say "3 of 7 days so far" and that the data was saved by Home Assistant, not Instant On. Names come from live data
  when the client is still known, so name lookups that finish later improve old rows too.
- **Removal:** `async_remove_entry` deletes the history and speed test files.

## Entities

| Entity | Unique ID | Source |
|---|---|---|
| Site sensors: clients, wireless, wired, network devices, active alerts, health score | `{site_id}_{key}` | Site record and client list |
| Site throughput: download, upload (Mb/s) | `{site_id}_throughput_down` / `_up` | `site_throughput()`, one entry per wireless client and per switch port |
| Device clients | `dev_{mac}_clients` | Clients whose `deviceId` is this AP or switch |
| AP channel utilization (%) | `dev_{mac}_channel_utilization` | Highest `radios[].utilizationPercent`; every radio's details are attributes |
| Switch PoE power (W) | `dev_{mac}_poe_power` | `poePseConsumedPowerInWatts`; budget as an attribute |
| Device connectivity | `dev_{mac}_online` | `status == "up"` |
| Client tracker | `client_{mac}` | `clientSummary` entry |
| Internet sensors, connectivity, speed test button | `internet_{entry_id}_{key}` | `InternetCoordinator`; all on one *Internet* service device |

### Device registry

- Each **site** is a device. `async_setup_entry` registers these *before* setting up the platforms and stores their registry IDs in
  `coordinator.site_device_ids`.
- Each **AP or switch** is a device linked to its site with `via_device_id`, plus a MAC connection so it can merge with other integrations
  that know the same MAC. (`via_device` with an identifier tuple is deprecated and stops working in Home Assistant 2027.8.)
- **New devices.** After each poll the coordinator compares the sites and devices it sees with those it started with. A new one schedules
  one reload of the entry, which registers its device and entities on every platform. Client trackers are added without a reload.
- **Removed devices** stay until the user deletes them. `async_remove_config_entry_device` allows deleting any device Instant On no longer
  reports, and refuses for current ones.
- **Trackers** create no devices of their own. Home Assistant enables a tracker automatically when its MAC matches a device that's already registered.

## Dashboard card

### How it's delivered

The card ships inside the integration, so users don't need HACS frontend resources or any manual setup:

1. `async_setup` serves `frontend/instant-on-card.js` at `/instant_on/instant-on-card.js` (`StaticPathConfig`, cache headers on).
2. It calls `frontend.add_extra_js_url()` with a `?v=<file mtime>` query, so every frontend page loads the card, and browsers fetch
   a fresh copy after an update and restart.

3. If any loaded entry has **Show the Network panel in the sidebar** on (the default), `panel_custom.async_register_panel()` adds a
   **Network** sidebar panel at `/instant-on`. The panel is the `instant-on-panel` element from the same file: a Home Assistant-style
   top bar (with the sidebar menu button on phones) above a full-width `instant-on-card`. Panels are global, not per entry, so the panel is
   registered once, and removed (`frontend.async_remove_panel`) when the last entry that wants it unloads or turns the option off.
   Changing the option reloads the entry, which re-runs this check.

**Registry quirk.** Extra module URLs load before the Home Assistant app installs its own (scoped) custom element registry.
A card that calls `customElements.define()` straight away lands in the browser's original registry. The element still upgrades, but Lovelace's
`customElements.get()` can't see it and shows *Configuration error*. The file therefore polls (every 100 ms, for up to 30 s) until
`home-assistant` or `hui-view` is defined, and only then registers both elements.

### Data flow

| Call | When | Returns |
|---|---|---|
| `instant_on/overview` | On first render, then every 30 s | `{"sites": [snapshot, ...]}` (see below) |
| `history/history_during_period` | On first render, then at most every 5 min | 24 h history for the site's clients, throughput and health-score sensors (minimal response, no attributes) |

A snapshot (`overview.build_site()`) contains: `id`, `name`, `health`, `health_reason`, `score`, `alerts{total, major, minor, info, latest}`,
`gateway`, `clients{total, wireless, wired, bands}`, `throughput{down, up}` (bit/s), `devices[]` (with `radios[]`, `ports[]`, `poe`, `uplink`,
`clients`), `top_clients[]` (one row per wireless client or switch port, with `others` = clients sharing the port), `entities` (entity
IDs for history) and `updated` (time of the last successful poll).

### Rendering

- One plain `HTMLElement` with a shadow root and no framework or build step. Each refresh re-renders the whole card; it's small enough.
- Sections: `header`, `kpis`, `map`, `aps`, `switches`, `talkers`, selected and ordered by the `sections` option. When `aps` and `switches`
  are next to each other, they share a row.
- The **network map** is a tidy-tree layout in SVG: leaves take consecutive rows, and parents center on their children. Links are Bézier curves with
  an animated dash. Leaf devices get a client bubble; parent devices show their client count in the subtitle, so nothing overlaps a link.
  When the card is narrower than 700 px (phones), the SVG is hidden and the same tree is drawn as an indented outline (`.mtree`), with
  the switch port and link speed above each device, so nothing scrolls sideways.
- Map client bubbles, parent switches and the outline's count pills carry `data-via` (the device name). Tapping one sets the
  Clients **Connected to** filter to that device and the chip to Online (so the list matches the bubble), scrolls the Clients panel
  into view and flashes it; a **✕ clear** button removes the device filter.
- Uplinks come from Instant On's nested `uplinkSummary` (`fill_uplinks` in `inventory.py` copies it into the flat `uplinkDeviceDeviceId` /
  `uplinkDeviceName` fields older responses used); the port number comes from the parent switch port that lists the device as its neighbor.
- The layout responds to the card's own width (container queries), not the window's: four KPI tiles, then two, then one.
- The palette is fixed (the "mission control" look) and doesn't follow the Home Assistant theme.

## Error handling

| Failure | Result |
|---|---|
| Bad credentials or MFA on (sign-in) | `InstantOnAuthError` → `ConfigEntryAuthFailed` → Home Assistant starts the re-auth flow |
| Network error, timeout (30 s per request), 5xx, 429, unexpected 4xx, malformed reply | `InstantOnError` → `UpdateFailed` → entities become unavailable, retried next interval. Errors at the sign-in server count here too, so an HPE outage never asks for the password again. |
| Fails during the first refresh | `ConfigEntryNotReady`: Home Assistant retries setup with backoff |
| Client disappears from the list | Tracker → `not_home` (stays available) |
| Card can't reach `instant_on/overview` | Before any data has loaded, the card shows the error message. After that it keeps showing the last data (the header's "updated … ago" shows its age). Either way it retries every 30 s. |
| History unavailable | Charts show "collecting history…" and the rest of the card still renders |

## Security

- The account's credentials are stored in the config entry, like most integrations. Hence the requirement for a dedicated, view-only account.
- Diagnostics redact the credentials, every field whose name suggests a name, address, location, host, SSID, key, password or alert text, and
  any string that looks like a MAC or IP address wherever it appears (device IDs are MACs). Clients are listed without their MAC keys, and
  sites are numbered instead of named.
- The integration only makes GET requests to the REST API, so it can't change your network.
- The websocket command and the Network panel are available to every signed-in Home Assistant user, not only admins. They show every
  client's name, MAC and IP and the public IP, including for trackers that are disabled. Turn off **Show the Network panel** if that's not
  wanted; non-admin users can still reach the data through the websocket command.

## Possible future work

- A visual card editor (`getConfigElement`)
- Write actions (block a client, toggle an SSID, power-cycle a PoE port), which need an admin account and request mapping
- Unit tests with recorded fixtures (`pytest-homeassistant-custom-component`)
