# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [0.8.5] - 2026-12-13

### Changed
- **Top talkers names shared switch ports by the port, not one device.** A port with several devices behind it (an
  unmanaged switch, a hypervisor such as ESXi) used to be shown under one device's name with "+4 on port", which was easy to
  misread as that device's own traffic, and the "+4" was cut off on phones. It's now "Core Switch · port 26" with a
  **HYPERVISOR** badge (any device with a virtual-machine MAC: VMware, QEMU/KVM, Hyper-V, Xen, VirtualBox, Parallels, Proxmox)
  or **SWITCH OR HUB**, "N devices · port total", and the devices listed with their vendor: all of them up to 5, or behind a
  **Show N devices** button. Instant On only measures the port, so its traffic can't be split per device.
- 7-, 30- and 90-day views use daily totals saved before this version without vendors, so their shared ports show as
  **SWITCH OR HUB** until new days are saved.

## [0.8.4] - 2026-12-12

### Added
- **Tap the network map to see who's connected:** tapping a client bubble (or a switch with devices under it, or a count in the
  phone outline) scrolls down to **Clients**, filtered to that AP or switch's online clients, so the list matches the bubble.
  A **✕ clear** button next to **Connected to** removes the device filter.

## [0.8.3] - 2026-12-12

### Fixed
- **The network map put every switch and access point directly under the gateway.** Instant On now reports a device's uplink in a
  nested `uplinkSummary` instead of the fields the integration read, so no device had an uplink. The map now shows each device under
  the switch and port it's really plugged into, and the gateway shows its real name (your router's) instead of "Gateway".

### Added
- **Network map on phones:** when the card is narrower than about 700 px, the map is an indented outline (each device under its
  parent, with the switch port and link speed) instead of a wide diagram you have to scroll sideways. Wider screens keep the full map.

## [0.8.2] - 2026-12-12

### Fixed
- **Speed tests read far below the real speed on fast connections.** The test downloaded only 25 MB (and uploaded 8 MB) in total,
  which on a gigabit line is a fraction of a second, so it mostly measured connection setup and TCP ramp-up; it also ran on Home
  Assistant's main loop. It now runs 8 streams each way for a fixed time (download 8 s or 250 MB, upload 6 s or 100 MB, whichever
  is first), leaves the first second out, and runs in its own thread. On a 1 Gb/s line, results went from about 60–400 Mb/s to
  about 930 Mb/s. A test now uses up to about 350 MB on a gigabit line, less on slower ones.
- The speed test no longer counts a refused or rate-limited request as a slow result.

### Added
- **Connected to** filter in the card's client list: show only the clients on one access point or switch. The other filters'
  counts follow it, and the panel keeps its height when you change filters.

## [0.8.1] - 2026-12-07

### Fixed
- **Slow Home Assistant restarts and stalls with 0.8.0.** Matching clients to Home Assistant devices read a device property that
  Home Assistant 2026.11 and later deprecated, and each read made Home Assistant inspect the call stack. With a few hundred devices,
  every rebuild of the match list froze Home Assistant for about a third of a second on a fast PC (longer on a Raspberry Pi), and
  during startup it was rebuilt for almost every client tracker: about 35 seconds of frozen startup in testing, with "Updating state
  … took 3 seconds" warnings and stage 2 startup timeouts. A rebuild now takes under a millisecond and startup is back to 0.7.2's speed.
- Two other deprecation warnings at startup: site devices are registered without unpacking a `DeviceInfo`, and client trackers
  describe their own device (the client's MAC, as before) instead of leaving it to Home Assistant.
- **Top talkers names a shared switch port after its real device.** Wired clients behind one port are one row, and the row took the
  name of whichever client Instant On listed first, often a virtual address (a VM, container or bridge, including VMware, Hyper-V and other hypervisor MACs). It now prefers the device
  Home Assistant knows, then one with a real name, then a physical MAC; the others still show as "+N on port".

## [0.8.0] - 2026-12-06

### Added
- **Home Assistant is the source of truth for names and rooms.** Clients are matched to Home Assistant devices by MAC address. A match
  uses the Home Assistant device's name everywhere (Home Assistant now comes before Instant On in the name order), and its network link
  device follows the device's room whenever you move it. New option: **Keep each client's network link in the same room as its device** (on).
- **Not in Home Assistant.** `sensor.<site>_clients_not_in_home_assistant` counts connected clients that match no Home Assistant device
  and lists them in its attributes, and the card's client list has a **Not in HA** filter and shows each client's room.
- **New device alerts.** The first time a client that isn't in Home Assistant connects, the integration fires an `instant_on_new_client`
  event and, with the new option **Tell me when a device Home Assistant doesn't know joins the network** (on), shows a notification.
  Devices already on the network when you update count as known.

### Fixed
- A client's tracker no longer repeats its name ("Callie Bedroom Callie Bedroom") when it matches a Home Assistant device.
- Home Assistant name lookups no longer pick up this integration's own network link devices.

## [0.7.2] - 2026-12-06

### Fixed
- **The card no longer redraws itself every 30 seconds.** Each refresh rebuilt the whole card, which restarted the moving
  dots on the network map and could change the Top talkers height. Now a refresh only updates the sections whose numbers
  changed. The map's dots keep a fixed speed per link, and Top talkers can grow with new data but never shrinks during a visit.

## [0.7.1] - 2026-12-06

### Fixed
- **The card no longer jumps when you switch the Top talkers period.** Switching redrew the whole card, so the rings replayed
  their animation, and the panel grew or shrank with the number of rows, moving everything below it. Now only Top talkers
  redraws, and it keeps the height of its tallest period. The **Now** view also gets a one-line note, like the other periods.

## [0.7.0] - 2026-12-06

### Added
- **90 days in Top talkers.** The switch now offers **Now**, **1 day**, **7 days**, **30 days** and **90 days**. The integration keeps
  90 daily totals instead of 30 (about 450 KB). Days already saved by 0.6.x are kept, so the 90-day view starts from those and is
  complete 90 days after you installed 0.6.0. Like the 7- and 30-day views, it says the data was saved by Home Assistant, not Instant On.

### Changed
- On narrow screens the period switch uses short labels (Now, 1D, 7D, 30D, 90D) so it fits on one line.

## [0.6.2] - 2026-12-06

### Changed
- **Top talkers says where long-term data comes from.** The 7- and 30-day views now always say the totals were saved by Home
  Assistant, not Instant On, because Instant On only keeps 24 hours. Until enough days are saved the note reads, for example,
  "Saved by Home Assistant, not Instant On: 3 of 7 days so far (since Dec 6)", so it's clear the view fills in one day at a time.

## [0.6.1] - 2026-12-06

Documentation only; no change to how the integration works.

### Changed
- README: says plainly that the 7- and 30-day Top talkers views need 7 or 30 days of running to be complete, because Instant On has
  no history beyond 24 hours, and adds this to Limitations.
- README screenshot now shows the Top talkers Now / 1 day / 7 days / 30 days switch; the card preview sample data includes history.
- The How it works infographic shows refresh tokens, new devices being added automatically and the daily Top talkers history.

## [0.6.0] - 2026-12-06

### Added
- **Top talkers by data used.** A switch in the Top talkers header picks **Now** (live throughput, as before) or the data each
  client used over **1 day**, **7 days** or **30 days**. Instant On only reports the last 24 hours, so the integration saves every
  client's daily total and keeps 30 days (about 150 KB). The 7- and 30-day views fill in from the day you install this version.
- Removing the integration also deletes its saved history and last speed test.

## [0.5.2] - 2026-12-02

### Fixed
- Client name lookup no longer fails on every poll when another integration registers a device with a three-part identifier
  (seen with Bond). The log showed `ValueError: too many values to unpack (expected 2, got 3)` from `names.py` about once a minute,
  and new or renamed clients did not pick up friendly names. The same unpacking in the device
  delete check is hardened as well.

## [0.5.1] - 2026-11-12

### Changed
- README: an **Open in HACS** button that adds this repository to HACS in one click. No code changes.

## [0.5.0] - 2026-11-12

### Added
- New APs, switches and sites appear on their own: the integration reloads itself once when a poll finds one.
- Devices that Instant On no longer reports can be deleted from Home Assistant (open the device, then **Delete**).

### Changed
- The access token is renewed with a refresh token (one request) instead of a full sign-in every 30 minutes.
- Speed tests: the last result is saved, so restarts and reloads no longer run an extra test (about 33 MB each). The README now
  warns about metered connections.
- Setup no longer waits for the MAC vendor list to download; it's fetched in the background.
- The client-name cache is written at most every 10 minutes, and only when something changed, instead of after every poll.
- Uptime counters on APs and switches, the client trackers' state duration and the public IP are no longer saved to the recorder
  database, so they don't add a row every minute.
- Docs, release notes and code comments use US English spelling throughout.

### Fixed
- An HPE sign-in outage no longer asks you to re-enter your password. Only a rejected password or MFA does.
- Network errors, timeouts and malformed replies show up as "unavailable" and retry, instead of logging a traceback every poll.
  Each request now times out after 30 seconds.
- Diagnostics no longer contain client MAC addresses or device names, SSIDs and other personal fields. Redaction now covers any field
  that looks like a name, address, MAC or IP.
- The setup screen's sign-in check no longer leaves a connection pool open until Home Assistant restarts.
- A truncated vendor list download no longer stops the integration from loading.
- A running speed test or name lookup is cancelled when the integration unloads.
- Re-authentication shows "Unexpected error" instead of failing when something unexpected goes wrong.
- README: the **Entities** heading was missing, the AP and switch table was split in two, and the firewall list was incomplete.

## [0.4.2] - 2026-10-18

### Added
- Setup now requires checking **I understand and accept the risk**, after a short explanation that the API is unofficial,
  may conflict with the HPE Networking Instant On Terms of Service, and that HPE may suspend the account used. Existing installations
  aren't affected.
- README: a clearer warning at the top and a **Terms of Service and risks** section quoting the relevant clauses, what the
  integration does to keep the impact low, and what could happen.

## [0.4.1] - 2026-10-17

### Fixed
- **Devices missing from the inventory now show up.** On some sites, Instant On's inventory leaves out an adopted, online device
  (seen with an AP-515 serving 23 clients) while its `totalCount` agrees with the shorter list. The integration now adds any device
  listed in the inventory response's site device list (`metaData…siteDevices`) but missing from the main list. Name, model, online
  state and IP come from that list, the switch port and PoE from the switch, and radios and client counts from the clients. The card marks
  these devices **limited data**, and the log notes each one once.
- Channel utilization sensors are no longer created for devices that don't report airtime.
- The map header says "1 switch" instead of "1 switches".

## [0.4.0] - 2026-10-17

### Added
- **Client names** for clients Instant On only knows by MAC: Home Assistant device names, mDNS (zeroconf cache, including MACs embedded in
  hostnames), DHCP hostnames, reverse DNS, NetBIOS, and an offline MAC vendor database (Wireshark `manuf`, downloaded monthly). Each client
  also gets a vendor and device type. Results are cached across restarts.
- The card's `clients` section: every client with its name, name source, vendor, type, connection and IP, with filters.
- Device-type icons in the card (speaker, camera, printer, TV, console, computer, Apple, phone, IoT).
- Device tracker attributes: `vendor`, `device_type`, `name_source`, discovered hostnames and `ip_discovered`.
- Options: **Look up names for unnamed clients** (on), **Scan the local network to find wired clients' IP addresses** (off).
- Diagnostics: counts of where client names came from.
- Clients that share a name (for example several Sonos speakers in one room) get the end of their MAC added.

## [0.3.1] - 2026-10-17

No change in behavior from 0.3.0.

### Added
- Integration icon (`brand/icon.png`), shown in HACS.

### Changed
- Code style fixes (import order, `TimeoutError`, `datetime.UTC`, `itertools.pairwise`), with lint rules pinned in `ruff.toml`.
- The Validate workflow runs on pushes to `main` only (not on tags), pins ruff 0.14.0, and uses `actions/checkout@v5`.

## [0.3.0] - 2026-10-17

### Added
- A built-in **Network** sidebar panel that shows the card full-screen. Users no longer need to create a dashboard. Turn it off with the
  new **Show the Network panel in the sidebar** option.
- README steps for adding the card to your own dashboard, and for updating; full release steps in CONTRIBUTING.
- `tools/card-preview/panel.html` for previewing the panel.
- **Internet health**: latency, jitter, packet loss, DNS and HTTPS checks every 30 s, public IP and Cloudflare location, scheduled
  Cloudflare speed tests with a **Run speed test** button, and a new *Internet* device with these sensors.
- The card's new `internet` section: status, stat tiles, uptime (24 h / 7 d), 24 h latency chart, 7-day hourly status strip and
  speed test history.
- The Home Assistant host's own network link (speed, and Ethernet, Wi-Fi or virtual) is reported, and the card warns when it limits speed tests.
- Options: **Monitor internet health**, **Run a speed test every (hours)**.

## [0.2.0] - 2026-10-16

### Added
- `custom:instant-on-card`: a mission-control dashboard card served by the integration (no separate install), with a network map,
  health and client rings, 24 h throughput, PoE budget, AP radio panels, switch port grids and top talkers.
- `instant_on/overview` websocket command that feeds the card.
- Sensors: site download and upload throughput, per-device client count, AP channel utilization, switch PoE power.

### Changed
- APs and switches are linked to their site device by device ID. The previous `via_device` method is deprecated and stops
  working in Home Assistant 2027.8.

### Fixed
- Wired clients behind the same switch port report that port's traffic, so throughput now counts each port once.
- The card showed "Configuration error" in Home Assistant. The integration loads the card before Home Assistant installs its own
  custom element registry, so the card now waits for the Home Assistant app to load before registering.
- Map nodes and radio labels are wider, to fit Home Assistant's font.

## [0.1.0] - 2026-10-16

### Added
- First release: UI setup with site selection, re-authentication and options (poll interval, client tracking).
- Per-site sensors: clients, wireless clients, wired clients, network devices, active alerts, health score.
- Connectivity binary sensor for each AP and switch.
- Device tracker for each client (disabled by default), with the connected AP or switch port.
- Diagnostics with personal data redacted.
- Hostnames and the OAuth client ID are read from the portal's `settings.json` instead of being hard-coded.

### Notes
- Tested against a live site with AP-505 access points and JL681A/JL684A switches (firmware 3.4.2).
