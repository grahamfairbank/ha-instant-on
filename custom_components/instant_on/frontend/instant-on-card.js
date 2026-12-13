/*
 * instant-on-card: a "mission control" style dashboard card for the HPE Instant On integration.
 * Served by the integration itself at /instant_on/instant-on-card.js (no resource setup needed).
 *
 *   type: custom:instant-on-card
 *   site: Home            # optional: site name or id (default: first site)
 *   sections: [header, internet, kpis, map, aps, switches, talkers, clients]   # optional subset / order
 *
 * The same file defines <instant-on-panel>, the built-in "Network" sidebar panel (panel_custom),
 * which shows the card full-screen.
 */
const VERSION = "0.8.5";
const REFRESH_MS = 30000;
const HISTORY_MS = 300000;
const ALL_SECTIONS = ["header", "internet", "kpis", "map", "aps", "switches", "talkers", "clients"];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtRate = (bps) => {
  bps = Number(bps) || 0;
  if (bps >= 1e9) return [(bps / 1e9).toFixed(2), "Gb/s"];
  if (bps >= 1e6) return [(bps / 1e6).toFixed(bps >= 1e8 ? 0 : 1), "Mb/s"];
  if (bps >= 1e3) return [(bps / 1e3).toFixed(0), "kb/s"];
  return [bps.toFixed(0), "b/s"];
};
const rate = (bps) => fmtRate(bps).join(" ");
const bytes = (b) => {
  b = Number(b) || 0;
  if (b >= 1e12) return `${(b / 1e12).toFixed(2)} TB`;
  if (b >= 1e9) return `${(b / 1e9).toFixed(b >= 1e11 ? 0 : 1)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(0)} MB`;
  if (b >= 1e3) return `${(b / 1e3).toFixed(0)} kB`;
  return `${b} B`;
};
const TALK_MODES = [["now", "Now", "Now"], ["1", "1 day", "1d"], ["7", "7 days", "7d"], ["30", "30 days", "30d"], ["90", "90 days", "90d"]];
const fmtUptime = (s) => {
  if (s == null) return "–";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
  return d ? `${d}d ${h}h` : `${h}h ${Math.floor((s % 3600) / 60)}m`;
};
const ago = (iso) => {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
};
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const band = (b) => ({ "2.4ghz": "2.4 GHz", "5ghz": "5 GHz", "6ghz": "6 GHz" }[b] || b || "");
const speed = (s) => ({ mbps10: "10M", mbps100: "100M", mbps1000: "1G", mbps2500: "2.5G", mbps5000: "5G", mbps10000: "10G" }[s] || "");
const utilColor = (u) => (u >= 70 ? "var(--red)" : u >= 40 ? "var(--amber)" : "var(--green)");

const ICON = {
  server: '<rect x="4" y="4" width="16" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="14" width="16" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7.5 7h.01M7.5 17h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  switch: '<path d="M3 8h18v8H3z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  accessPoint: '<circle cx="12" cy="16" r="1.6" fill="currentColor"/><path d="M8.5 12.5a5 5 0 0 1 7 0M5.5 9.5a9.2 9.2 0 0 1 13 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  gateway: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4 12h16M12 4c3 3.2 3 12.8 0 16M12 4c-3 3.2-3 12.8 0 16" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  client: '<rect x="7" y="4" width="10" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 17h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  speaker: '<rect x="6" y="3" width="12" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="14" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="7.5" r="1" fill="currentColor"/>',
  camera: '<rect x="3" y="7" width="13" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 10.5l5-3v9l-5-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  printer: '<path d="M7 9V4h10v5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="9" width="16" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 14h10v6H7z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 20h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  console: '<path d="M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.2 2L14.5 14h-5l-1.3 1A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 10.5v3M6.5 12h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  computer: '<rect x="3" y="4" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  apple: '<path d="M15.5 4.5c-.9 1-2 1.6-3 1.5-.1-1 .4-2.1 1.2-2.9.9-.8 2-1.2 2.9-1.2.1 1-.3 1.9-1.1 2.6zM12.4 7.3c1 0 2.2-.8 3.6-.7 1.3.1 2.4.7 3 1.7-2.6 1.6-2.2 5.3.5 6.4-.5 1.4-1.1 2.7-2 3.9-.8 1.1-1.7 2.1-2.9 2.1s-1.5-.7-2.9-.7-1.8.7-2.9.7c-1.2 0-2.1-1.1-2.9-2.2C2.7 15.4 2.6 11 4.6 8.8c.9-1 2.1-1.6 3.3-1.6 1.3 0 2.2.8 3.2.8" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 18h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  iot: '<rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
};
const icon = (k, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICON[k] || ICON.switch}</svg>`;

const STYLE = `
:host{--bg:#070b14;--panel:#0e1524;--panel2:#111a2c;--line:#1d2940;--text:#e6edf7;--dim:#7f8da8;
  --cyan:#3ee0ff;--violet:#9b7bff;--green:#3dffa2;--amber:#ffc24a;--red:#ff5c7a;display:block}
ha-card{background:radial-gradient(1200px 500px at 10% -10%,#13204066,transparent 60%),radial-gradient(900px 400px at 110% 10%,#2a1a5544,transparent 60%),var(--bg);
  color:var(--text);border:1px solid var(--line);border-radius:18px;overflow:hidden;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{padding:18px;display:grid;gap:14px;container-type:inline-size}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.dim{color:var(--dim)} .small{font-size:12px}
.panel{background:linear-gradient(180deg,#0f1729e6,#0b1220e6);border:1px solid var(--line);border-radius:14px;padding:14px;position:relative;min-width:0}
.panel h3{margin:0 0 10px;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);font-weight:600;display:flex;justify-content:space-between;align-items:center;gap:8px}
.head{display:flex;align-items:center;gap:14px}
.logo{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;color:var(--cyan);background:linear-gradient(135deg,#3ee0ff22,#9b7bff22);border:1px solid #3ee0ff44;box-shadow:0 0 24px #3ee0ff22}
.title{font-size:20px;font-weight:650;letter-spacing:-.01em}
.grow{flex:1;min-width:0}
.chip{display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line);background:#0b1220;white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;background:var(--green);box-shadow:0 0 10px var(--green)}
.dot.warn{background:var(--amber);box-shadow:0 0 10px var(--amber)} .dot.bad{background:var(--red);box-shadow:0 0 10px var(--red)}
.pulse{animation:pulse 2.4s ease-in-out infinite}
@keyframes pulse{50%{opacity:.35}}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
@container (max-width:900px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.cols{grid-template-columns:1fr!important}}
@container (max-width:460px){.kpis{grid-template-columns:1fr}}
.ringrow{display:flex;align-items:center;gap:14px}
.ring{position:relative;width:92px;height:92px;flex:none}
.ring svg{width:100%;height:100%;transform:rotate(-90deg)}
.ring .v{position:absolute;inset:0;display:grid;place-items:center;text-align:center;line-height:1.05}
.ring .v b{font-size:24px;font-weight:700} .ring .v span{font-size:10px;color:var(--dim);letter-spacing:.08em;text-transform:uppercase}
.arc{transition:stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)}
.legend{display:grid;gap:6px;font-size:12px}
.legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:7px;vertical-align:middle}
.big{font-size:26px;font-weight:700;letter-spacing:-.02em} .unit{font-size:12px;color:var(--dim);margin-left:3px;font-weight:500}
.tp{display:flex;gap:18px;align-items:baseline;margin-bottom:6px}
.tp .lab{font-size:10px;letter-spacing:.12em;color:var(--dim);text-transform:uppercase;display:block;margin-bottom:2px}
svg.spark{width:100%;height:64px;display:block;overflow:visible}
.bar{height:8px;border-radius:99px;background:#1a2438;overflow:hidden}
.bar>i{display:block;height:100%;border-radius:99px;transition:width .8s}
.poe{display:grid;gap:10px}
.poe .row{display:grid;gap:5px}
.poe .row div:first-child{display:flex;justify-content:space-between;font-size:12px}
.mapwrap{overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin}
.map{width:100%;display:block}
.map .node rect{fill:#0d1626;stroke:var(--line)}
.map .node.off rect{stroke:var(--red)}
.map .node .ic{color:var(--cyan)} .map .node.ap .ic{color:var(--violet)} .map .node.gw .ic{color:var(--amber)}
.map text{fill:var(--text);font-size:12px} .map text.sub{fill:var(--dim);font-size:10px}
.map .link{fill:none;stroke:#3ee0ff55;stroke-width:1.6}
.map .flow{fill:none;stroke:var(--cyan);stroke-width:2;stroke-dasharray:4 14;animation:flow 1.6s linear infinite;filter:drop-shadow(0 0 3px #3ee0ff)}
.map .link.down{stroke:var(--red);stroke-dasharray:4 4}
.map .lt{fill:var(--dim);font-size:10px}
.map .cl circle{fill:#9b7bff22;stroke:#9b7bff88}
.map .cl text{fill:var(--violet);font-size:11px;font-weight:700}
/* Phones: the map becomes an outline tree (no sideways scrolling). */
.mtree{display:none}
.mtree .tn{display:flex;align-items:center;gap:10px;background:#0d1626;border:1px solid var(--line);border-radius:11px;padding:8px 10px;margin:6px 0}
.mtree .tn.off{border-color:var(--red)}
.mtree .tn .ic{color:var(--cyan);display:grid;place-items:center} .mtree .tn.ap .ic{color:var(--violet)} .mtree .tn.gw .ic{color:var(--amber)}
.mtree .tn .tx{flex:1;min-width:0} .mtree .tn .tx b{display:block;font-weight:500;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtree .tn .tx span{display:block;font-size:11px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtree .tn .cn{min-width:26px;height:26px;padding:0 4px;box-sizing:border-box;border-radius:13px;border:1px solid #9b7bff88;background:#9b7bff22;color:var(--violet);font-size:11px;font-weight:700;display:grid;place-items:center}
.mtree .tn .dt{width:7px;height:7px;border-radius:50%;flex:none}
.mtree .kids{margin-left:12px;padding-left:12px;border-left:2px dashed #3ee0ff55}
.mtree .kids.down{border-left-color:#ff5c7a88}
.mtree .pt{font-size:10px;color:var(--cyan);margin:8px 0 -2px}
@container (max-width:700px){.mapwrap{display:none}.mtree{display:block}}
@keyframes flow{to{stroke-dashoffset:-36}}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.ap{display:grid;gap:9px;padding:10px 0;border-top:1px solid var(--line)} .ap:first-of-type{border-top:0;padding-top:0}
.ap .t{display:flex;align-items:center;gap:9px}
.ap .t .ic{color:var(--violet);display:flex}
.radio{display:grid;grid-template-columns:86px 1fr 40px;gap:10px;align-items:center;font-size:12px}
.radio .meta{font-size:10.5px;color:var(--dim);white-space:nowrap}
.sw{padding:10px 0;border-top:1px solid var(--line)} .sw:first-of-type{border-top:0;padding-top:0}
.sw .t{display:flex;align-items:center;gap:9px;margin-bottom:9px} .sw .t .ic{color:var(--cyan);display:flex}
.ports{display:grid;grid-template-columns:repeat(auto-fill,minmax(30px,1fr));gap:6px}
.port{height:30px;border-radius:7px;border:1px solid var(--line);background:#0a111e;display:grid;place-items:center;font-size:10px;color:var(--dim);position:relative;cursor:default}
.port.up{border-color:#3dffa288;color:var(--text);background:linear-gradient(180deg,#3dffa21f,#3dffa208)}
.port.up.s100{border-color:#ffc24a88;background:linear-gradient(180deg,#ffc24a1f,#ffc24a08)}
.port.uplink{border-color:var(--cyan);box-shadow:0 0 10px #3ee0ff44 inset}
.port .bolt{position:absolute;top:1px;right:3px;font-size:8px;color:var(--amber)}
.plegend{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--dim);margin-top:10px}
.plegend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px;border:1px solid}
.talk{display:grid;grid-template-columns:22px minmax(0,1.3fr) minmax(0,1fr) 92px;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:13px}
.talk:first-of-type{border-top:0}
.talk .ic{color:var(--dim);display:flex} .talk .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.talk .r{text-align:right}
/* A switch port with several devices behind it (unmanaged switch, hypervisor): named by port, devices listed under it. */
.talk.shared .ic{color:var(--amber)} .talk.shared .nm{white-space:normal;overflow-wrap:anywhere}
.tpill{display:inline-block;font-size:9px;font-weight:600;letter-spacing:.06em;border-radius:999px;padding:1px 7px;margin-right:6px;vertical-align:1px;white-space:nowrap}
.tpill.hypervisor{color:var(--cyan);border:1px solid #3ee0ff77;background:#3ee0ff14}
.tpill.switch{color:var(--violet);border:1px solid #9b7bff77;background:#9b7bff14}
.tmem{margin:0 0 6px 32px;padding:4px 10px;background:#0a111e;border:1px solid var(--line);border-radius:10px;font-size:11px;color:var(--dim)}
.tmem div{display:flex;justify-content:space-between;gap:10px;padding:2px 0}
.tmem div span:first-child{color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tmem div span:last-child{flex:none}
.tmore{font:inherit;font-size:11px;color:var(--cyan);background:none;border:1px solid #3ee0ff44;border-radius:999px;padding:2px 10px;margin:0 0 6px 32px;cursor:pointer}
.empty{padding:28px;text-align:center;color:var(--dim)}
.inet .stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:12px}
@container (max-width:1000px){.inet .stats{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (max-width:520px){.inet .stats{grid-template-columns:repeat(2,minmax(0,1fr))}.inet .igrid{grid-template-columns:1fr!important}}
.stat{background:#0a111e;border:1px solid var(--line);border-radius:11px;padding:10px 12px;min-width:0}
.stat .lbl{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.stat .v{font-size:22px;font-weight:700;margin-top:3px;white-space:nowrap}
.stat .v small{font-size:11px;color:var(--dim);font-weight:500;margin-left:2px}
.stat .s{font-size:10.5px;color:var(--dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.igrid{display:grid;grid-template-columns:1.6fr 1fr;gap:14px}
.subh{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:12px 0 6px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.subh:first-child{margin-top:0}
.strip{display:grid;grid-template-columns:repeat(168,1fr);gap:1px;height:16px}
.strip i{background:#1a2438;border-radius:1px} .strip i.s2{background:var(--green);opacity:.75} .strip i.s1{background:var(--amber)} .strip i.s0{background:var(--red)}
.axis{display:flex;justify-content:space-between;font-size:10px;color:var(--dim);margin-top:3px}
.callout{display:flex;gap:10px;align-items:flex-start;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:#0a111e;font-size:12px;margin-bottom:12px;line-height:1.45}
.callout.warn{border-color:#ffc24a66;background:#ffc24a12} .callout b{font-weight:650}
.callout .ic{flex:none;color:var(--cyan);display:flex;margin-top:1px} .callout.warn .ic{color:var(--amber)}
.btn{font:inherit;font-size:11px;font-weight:600;color:var(--cyan);background:#3ee0ff14;border:1px solid #3ee0ff55;border-radius:999px;padding:4px 11px;cursor:pointer;letter-spacing:.02em;text-transform:none}
.btn[disabled]{opacity:.5;cursor:default}
.srow{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--line);font-size:12px}
.srow:first-of-type{border-top:0}
.cfilters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.cfilters button{font:inherit;font-size:11px;color:var(--dim);background:#0a111e;border:1px solid var(--line);border-radius:999px;padding:4px 10px;cursor:pointer}
.cfilters button.on{color:var(--cyan);border-color:#3ee0ff66;background:#3ee0ff12}
.cvia{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:11px;color:var(--dim)}
.cvia select{font:inherit;font-size:12px;color:var(--cyan);background:#0a111e;border:1px solid var(--line);border-radius:8px;padding:4px 8px;max-width:100%;cursor:pointer}
.cvia select:focus{outline:none;border-color:#3ee0ff66}
.cvia .cx{font:inherit;font-size:11px;color:var(--cyan);background:#3ee0ff12;border:1px solid #3ee0ff66;border-radius:999px;padding:3px 9px;cursor:pointer}
/* Map bubbles and parent switches open Clients filtered to that device. */
[data-via]{cursor:pointer;outline:none}
.map .cl[data-via]:hover circle,.map .cl[data-via]:focus-visible circle{stroke:var(--cyan);fill:#3ee0ff22;filter:drop-shadow(0 0 6px #3ee0ff)}
.map .cl[data-via]:hover text,.map .cl[data-via]:focus-visible text{fill:#fff}
.map .node[data-via]:hover rect,.map .node[data-via]:focus-visible rect{stroke:#3ee0ff88}
.mtree .cn[data-via]:hover,.mtree .cn[data-via]:focus-visible{border-color:var(--cyan);color:#fff;background:#3ee0ff22;box-shadow:0 0 10px #3ee0ff}
.panel.flash{animation:cflash 1.6s ease-out}
@keyframes cflash{0%,45%{border-color:var(--cyan);box-shadow:0 0 0 1px #3ee0ff66,0 0 24px #3ee0ff55}}
.tmodes{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;background:#0a111e}
.tmodes button{font:inherit;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);background:none;border:0;padding:4px 10px;cursor:pointer}
.tmodes button+button{border-left:1px solid var(--line)}
.tmodes button.on{color:var(--cyan);background:#3ee0ff12}
.tmodes button{white-space:nowrap}
.tmodes .sm{display:none}
@media (max-width:520px){.tmodes button{padding:4px 8px}.tmodes .lg{display:none}.tmodes .sm{display:inline}}
.tnote{font-size:11px;line-height:1.4;min-height:2.8em;color:var(--dim);margin:-4px 0 6px}
.crow{display:grid;grid-template-columns:22px minmax(0,1.5fr) minmax(0,1fr) minmax(0,1.1fr) 110px;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:13px}
.crow:first-of-type{border-top:0} .crow.off{opacity:.45}
.crow .ic{color:var(--violet);display:flex} .crow .ic.wired{color:var(--cyan)}
.crow .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.crow .sub{font-size:11px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.crow .room{color:var(--cyan)}
.src{font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;border:1px solid var(--line);border-radius:4px;padding:0 4px;margin-left:6px;color:var(--dim);vertical-align:1px}
.src.vendor,.src.random_mac,.src.mac{color:var(--amber);border-color:#ffc24a55}
@container (max-width:700px){.crow{grid-template-columns:22px minmax(0,1fr) 92px}.crow .c3,.crow .c4{display:none}}
`;

// Each link's flow speed, varied but fixed per device so a refresh doesn't redraw the map and restart the animation.
function flowSecs(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (1.2 + (h % 120) / 100).toFixed(2);
}

class InstantOnCard extends HTMLElement {
  static getStubConfig() { return {}; }
  static getConfigElement() { return null; }

  setConfig(config) {
    this._config = { sections: ALL_SECTIONS, ...config };
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card><div class="wrap"><div class="empty">Loading Instant On…</div></div></ha-card>`;
    }
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._refresh();
  }

  connectedCallback() {
    this._timer = setInterval(() => this._refresh(), REFRESH_MS);
    this._tick = setInterval(() => this._updateAgo(), 5000);
    if (this._hass) this._refresh();
  }
  disconnectedCallback() { clearInterval(this._timer); clearInterval(this._tick); }
  getCardSize() { return 14; }
  getGridOptions() { return { columns: "full", min_columns: 6 }; }

  async _refresh() {
    if (!this._hass || this._busy) return;
    this._busy = true;
    try {
      const data = await this._hass.callWS({ type: "instant_on/overview" });
      const want = this._config.site;
      const site = (data.sites || []).find((s) => !want || s.name === want || s.id === String(want)) || (data.sites || [])[0];
      this._site = site;
      this._net = data.internet || null;
      if (site && (!this._histAt || Date.now() - this._histAt > HISTORY_MS)) await this._loadHistory(site, this._net);
      this._render();
    } catch (e) {
      this._error = e && (e.message || e.code) ? `${e.code || ""} ${e.message || ""}`.trim() : String(e);
      this._render();
    } finally {
      this._busy = false;
    }
  }

  async _loadHistory(site, net) {
    const end = new Date();
    const fetch = async (ids, hours) => {
      ids = ids.filter(Boolean);
      if (!ids.length) return {};
      try {
        return await this._hass.callWS({
          type: "history/history_during_period", start_time: new Date(end - hours * 3600 * 1000).toISOString(), end_time: end.toISOString(),
          entity_ids: ids, minimal_response: true, no_attributes: true, significant_changes_only: false,
        });
      } catch (e) { return {}; /* history is optional */ }
    };
    const num = (rows) => (rows || []).map((p) => [(p.lu ?? p.lc) * 1000, parseFloat(p.s)]).filter((p) => !isNaN(p[1]));
    const se = site.entities || {}, ne = (net && net.entities) || {};
    const [day, week] = await Promise.all([
      fetch([...Object.values(se), ne.latency, ne.packet_loss], 24),
      fetch([ne.status, ne.download, ne.upload], 24 * 7),
    ]);
    const series = {};
    for (const [key, id] of Object.entries(se)) series[key] = num(day[id]);
    series.latency = num(day[ne.latency]);
    series.loss = num(day[ne.packet_loss]);
    series.status = (week[ne.status] || []).map((p) => [(p.lu ?? p.lc) * 1000, p.s]);
    series.download = num(week[ne.download]);
    series.upload = num(week[ne.upload]);
    this._hist = series;
    this._histAt = Date.now();
  }

  _updateAgo() {
    const el = this.shadowRoot && this.shadowRoot.getElementById("ago");
    if (el && this._site) el.textContent = `updated ${ago(this._site.updated)}`;
  }

  _render() {
    const root = this.shadowRoot.querySelector(".wrap");
    const s = this._site;
    if (!s) {
      root.innerHTML = `<div class="empty">${this._error ? `Couldn't load Instant On data: ${esc(this._error)}` : "No Instant On site found. Is the integration set up?"}</div>`;
      return;
    }
    const parts = { header: () => this._header(s), internet: () => this._internet(), kpis: () => this._kpis(s), map: () => this._map(s), aps: null, switches: null, talkers: () => this._talkers(s), clients: () => this._clients(s) };
    const secs = this._config.sections;
    const chunks = [];
    for (let i = 0; i < secs.length; i++) {
      const k = secs[i];
      // Put APs and switches side by side when both are shown next to each other.
      if ((k === "aps" && secs[i + 1] === "switches") || (k === "switches" && secs[i + 1] === "aps")) {
        chunks.push(["devices", `<div class="cols">${this._aps(s)}${this._switches(s)}</div>`]);
        i++;
      } else if (k === "aps") chunks.push([k, this._aps(s)]);
      else if (k === "switches") chunks.push([k, this._switches(s)]);
      else if (parts[k]) chunks.push([k, parts[k]()]);
    }
    // The card refreshes every 30 seconds. Replace only the sections whose content changed, so the rest of the
    // card (and the page around it) stays still: no flicker, and hover and scroll position are kept.
    const boxes = [...root.children];
    const same = boxes.length === chunks.length && boxes.every((el, i) => el.dataset.sec === chunks[i][0]);
    if (!same) {
      root.innerHTML = chunks.map(([k, h]) => `<div data-sec="${k}" style="display:contents">${h}</div>`).join("");
      this._bind(root);
    } else {
      chunks.forEach(([k, h], i) => {
        if ((this._secHtml || {})[k] === h) return;
        boxes[i].innerHTML = h;
        this._bind(boxes[i]);
      });
    }
    this._secHtml = Object.fromEntries(chunks);
  }

  _bind(el) {
    const btn = el.querySelector("#speedbtn");
    if (btn) btn.addEventListener("click", () => this._runSpeedtest());
    el.querySelectorAll("[data-cf]").forEach((b) => b.addEventListener("click", () => { this._cfilter = b.dataset.cf; this._cshowall = false; this._render(); }));
    const via = el.querySelector("[data-cvia]");
    if (via) via.addEventListener("change", () => { this._cvia = via.value; this._cshowall = false; this._render(); });
    const clr = el.querySelector("[data-cvx]");
    if (clr) clr.addEventListener("click", () => { this._cvia = ""; this._cshowall = false; this._render(); });
    el.querySelectorAll("[data-via]").forEach((t) => {
      t.addEventListener("click", () => this._showClientsOf(t.dataset.via));
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this._showClientsOf(t.dataset.via); } });
    });
    this._bindTalkers(el);
    this._holdTalkers(el.querySelector("[data-talkers]"));
    const more = el.querySelector("[data-cshow]");
    if (more) more.addEventListener("click", () => { this._cshowall = !this._cshowall; this._cliReset = true; this._render(); });
    this._holdClients(el.querySelector("[data-clients]"));
  }

  // A map bubble (or a switch with devices under it) was tapped: show Clients filtered to that device, online ones,
  // so the list matches the bubble's count, then scroll there and flash the panel.
  _showClientsOf(name) {
    this._cvia = name; this._cfilter = "online"; this._cshowall = false; this._cliReset = true;
    this._render();
    const panel = this.shadowRoot.querySelector("[data-clients]");
    if (!panel) return;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    panel.classList.remove("flash"); void panel.offsetWidth; panel.classList.add("flash");
    panel.addEventListener("animationend", () => panel.classList.remove("flash"), { once: true });
  }

  // Changing the client filter must not resize the panel (everything below would jump). It keeps the tallest height
  // seen at this width; it starts over when the width changes or "Show all" / "Show fewer" is pressed.
  _holdClients(panel) {
    if (!panel) return;
    const w = panel.offsetWidth;
    if (w !== this._cliW || this._cliReset) { this._cliW = w; this._cliH = 0; this._cliReset = false; }
    panel.style.minHeight = "";
    panel.style.boxSizing = "border-box";  // so min-height matches the measured height, padding included
    this._cliH = Math.max(this._cliH || 0, panel.offsetHeight);
    panel.style.minHeight = `${this._cliH}px`;
  }

  _bindTalkers(root) {
    root.querySelectorAll("[data-tx]").forEach((b) => b.addEventListener("click", () => {
      this._texp = this._texp || new Set();
      if (this._texp.has(b.dataset.tx)) this._texp.delete(b.dataset.tx); else this._texp.add(b.dataset.tx);
      this._redrawTalkers(true);
    }));
    root.querySelectorAll("[data-tm]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.tm === this._tmode) return;
      this._tmode = b.dataset.tm;
      try { localStorage.setItem("instant-on-talkers", this._tmode); } catch (e) { /* private window */ }
      this._redrawTalkers(false);
    }));
  }

  // Redraw only Top talkers: redrawing the whole card replays the ring animations and lets the page move.
  // Expanding or hiding a port's device list sizes the panel again (it's the user's own action, so it may move).
  _redrawTalkers(resize) {
    const old = this.shadowRoot.querySelector("[data-talkers]");
    const tmp = document.createElement("div");
    tmp.innerHTML = this._site ? this._talkers(this._site) : "";
    const fresh = tmp.firstElementChild;
    if (!old || !fresh) return this._render();
    old.replaceWith(fresh);
    if (resize) this._talkH = 0;
    this._holdTalkers(fresh, resize);
    this._bindTalkers(fresh);
  }

  // Size Top talkers to its tallest period (more rows, a longer note) so switching periods never grows or shrinks
  // the panel and moves everything below it. New data measures every period again; a switch reuses the height.
  _holdTalkers(panel, measure = true) {
    if (!panel || !this._site) return;
    const w = panel.offsetWidth;
    if (measure || w !== this._talkW) {
      // Start over only when the width changed; a data refresh may grow the panel but never shrinks it.
      if (w !== this._talkW) { this._talkW = w; this._talkH = 0; }
      const keep = this._tmode;
      const probe = document.createElement("div");
      probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;left:0;top:0;width:${w}px`;
      panel.parentNode.appendChild(probe);
      for (const [k] of TALK_MODES) {
        this._tmode = k;
        probe.innerHTML = this._talkers(this._site);
        this._talkH = Math.max(this._talkH, probe.firstElementChild ? probe.firstElementChild.offsetHeight : 0);
      }
      this._tmode = keep;
      probe.remove();
    }
    if (this._talkH) panel.style.minHeight = `${this._talkH}px`;
  }

  _status(s) {
    const offline = s.devices.filter((d) => !d.online).length;
    if (s.alerts.major || offline) return ["bad", offline ? `${offline} device${offline > 1 ? "s" : ""} offline` : `${s.alerts.major} major alert${s.alerts.major > 1 ? "s" : ""}`];
    if (s.alerts.total) return ["warn", `${s.alerts.total} active alert${s.alerts.total > 1 ? "s" : ""}`];
    return ["ok", "All systems nominal"];
  }

  _header(s) {
    const [cls, text] = this._status(s);
    const fw = s.devices.filter((d) => d.up_to_date === false).length;
    return `<div class="head">
      <div class="logo">${icon("accessPoint", 24)}</div>
      <div class="grow"><div class="title">Instant On · ${esc(s.name)}</div>
        <div class="small dim mono"><span id="ago">updated ${ago(s.updated)}</span> · ${s.devices.length} devices${s.gateway ? ` · via ${esc(s.gateway)}` : ""}${fw ? ` · ${fw} firmware update${fw > 1 ? "s" : ""}` : ""}</div></div>
      <span class="chip"><span class="dot ${cls === "ok" ? "" : cls} pulse"></span>${esc(text)}</span>
    </div>`;
  }

  _ring(segments, center, label, size = 92) {
    const r = 40, c = 2 * Math.PI * r;
    let acc = 0, arcs = "";
    for (const [frac, color] of segments) {
      const len = Math.max(0, Math.min(1, frac)) * c;
      arcs += `<circle class="arc" cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${len} ${c}" stroke-dashoffset="${-acc}" style="filter:drop-shadow(0 0 4px ${color})"/>`;
      acc += len;
    }
    return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${r}" fill="none" stroke="#1a2438" stroke-width="9"/>${arcs}</svg>
      <div class="v"><div><b class="mono">${center}</b><br><span>${label}</span></div></div></div>`;
  }

  _spark(points, color, id, fill = true, h = 64) {
    if (!points || points.length < 2) return `<svg class="spark" viewBox="0 0 300 ${h}"><text x="0" y="${h / 2}" fill="#7f8da8" font-size="11">collecting history…</text></svg>`;
    const t0 = points[0][0], t1 = Date.now(), max = Math.max(...points.map((p) => p[1]), 0.001) * 1.15;
    const X = (t) => ((t - t0) / (t1 - t0 || 1)) * 300, Y = (v) => h - (v / max) * (h - 4) - 2;
    let d = "";
    points.forEach((p, i) => { d += `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`; });
    d += `L300,${Y(points[points.length - 1][1]).toFixed(1)}`;
    return `<svg class="spark" viewBox="0 0 300 ${h}" preserveAspectRatio="none">
      <defs><linearGradient id="g${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      ${fill ? `<path d="${d}L300,${h}L0,${h}Z" fill="url(#g${id})"/>` : ""}
      <path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 0 3px ${color})"/></svg>`;
  }

  _internet() {
    const n = this._net;
    if (!n) return "";
    const H = this._hist || {};
    const st = { healthy: ["", "Healthy", "var(--green)"], degraded: ["warn", "Degraded", "var(--amber)"], down: ["bad", "Down", "var(--red)"] }[n.state] || ["warn", n.state, "var(--amber)"];
    const ms = (v, d = 0) => (v == null ? "—" : `${Number(v).toFixed(d)}<small>ms</small>`);
    // Uptime from the status history: share of time not "down" (unknown time is ignored).
    const uptime = (hours) => {
      const pts = H.status || [], t0 = Date.now() - hours * 3600e3;
      let up = 0, total = 0;
      pts.forEach((p, i) => {
        const a = Math.max(p[0], t0), b = i + 1 < pts.length ? pts[i + 1][0] : Date.now();
        if (b <= a || !["healthy", "degraded", "down"].includes(p[1])) return;
        total += b - a; if (p[1] !== "down") up += b - a;
      });
      if (!total) return "—";
      const pct = (100 * up) / total;
      return (pct >= 99.995 ? "100" : pct.toFixed(pct >= 99.9 ? 3 : 2)) + "%";
    };
    // 7-day strip: worst state seen in each hour.
    const rank = { down: 0, degraded: 1, healthy: 2 };
    const pts = H.status || [], h0 = Math.floor(Date.now() / 3600e3) * 3600e3;
    const cells = [];
    for (let k = 167; k >= 0; k--) {
      const a = h0 - k * 3600e3, b = a + 3600e3;
      let worst = null;
      pts.forEach((p, i) => {
        const end = i + 1 < pts.length ? pts[i + 1][0] : Date.now();
        if (p[0] < b && end > a && p[1] in rank) worst = worst == null ? rank[p[1]] : Math.min(worst, rank[p[1]]);
      });
      cells.push(`<i class="${worst == null ? "" : "s" + worst}" title="${new Date(a).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${worst == null ? "no data" : ["down", "degraded", "healthy"][worst]}"></i>`);
    }
    // Host link: speed tests can't exceed the Home Assistant host's own port.
    const L = n.link || {}, sp = n.speed;
    const linkTxt = L.kind === "wifi" ? `Wi-Fi (${esc(L.iface)})` : L.speed ? `${L.speed >= 1000 ? L.speed / 1000 + " Gb/s" : L.speed + " Mb/s"} ${L.kind === "virtual" ? "virtual NIC" : "Ethernet"} (${esc(L.iface)})` : L.iface ? `${esc(L.iface)}, speed not reported` : "unknown";
    let callout = "";
    if (sp && sp.capped) callout = `<div class="callout warn"><span class="ic">${icon("switch", 16)}</span><div><b>Speed test limited by the Home Assistant host.</b> The last result (↓ ${rate(sp.down)}) is close to this host's ${L.speed} Mb/s network port, so your internet is probably faster than shown. Test from a computer with a faster connection to check.</div></div>`;
    else if (L.kind === "wifi") callout = `<div class="callout warn"><span class="ic">${icon("accessPoint", 16)}</span><div><b>Home Assistant is on Wi-Fi.</b> Speed tests measure the Wi-Fi link as much as the internet, so results may be lower than your plan.</div></div>`;
    else if (L.speed && L.speed <= 100) callout = `<div class="callout warn"><span class="ic">${icon("switch", 16)}</span><div><b>This Home Assistant host has a ${L.speed} Mb/s network port.</b> Speed tests can't measure above about ${L.speed} Mb/s from here (common on older Raspberry Pis), so faster internet plans will show as ~${Math.round(L.speed * 0.94)} Mb/s.</div></div>`;
    else if (L.kind === "virtual") callout = `<div class="callout"><span class="ic">${icon("switch", 16)}</span><div><b>Home Assistant runs in a virtual machine</b> (${esc(L.iface)}). The reported port speed is nominal; speed tests are limited by the physical host's network port.</div></div>`;
    // Speed tests from the download/upload history (each change = one test).
    const tests = (H.download || []).map((d) => {
      const u = (H.upload || []).reduce((best, x) => (Math.abs(x[0] - d[0]) < Math.abs((best || [Infinity])[0] - d[0]) ? x : best), null);
      return { t: d[0], down: d[1], up: u ? u[1] : null };
    }).reverse().slice(0, 6);
    const when = (t) => new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
    const lossMax = Math.max(0, ...(H.loss || []).map((p) => p[1]));
    return `<div class="panel inet"><h3><span>Internet health</span><span class="chip" style="padding:3px 10px"><span class="dot ${st[0]} pulse"></span>${st[1]}${n.outage_since ? ` since ${new Date(n.outage_since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}</span></h3>
      <div class="small dim mono" style="margin:-4px 0 10px">${n.ip ? `public ${esc(n.ip)} · ` : ""}${n.colo ? `Cloudflare ${esc(n.colo)} · ` : ""}HA host link ${linkTxt}</div>
      ${callout}
      <div class="stats">
        <div class="stat"><div class="lbl">Latency</div><div class="v mono">${ms(n.latency)}</div><div class="s mono">1.1.1.1 ${n.cloudflare.ms ?? "—"} · 8.8.8.8 ${n.google.ms ?? "—"}</div></div>
        <div class="stat"><div class="lbl">Jitter</div><div class="v mono">${ms(n.jitter, 1)}</div><div class="s mono">TCP connect variation</div></div>
        <div class="stat"><div class="lbl">Packet loss</div><div class="v mono" style="${n.loss > 0 ? "color:var(--amber)" : ""}">${n.loss}<small>%</small></div><div class="s mono">24 h max ${lossMax}%</div></div>
        <div class="stat"><div class="lbl">DNS lookup</div><div class="v mono">${ms(n.dns)}</div><div class="s mono">${n.dns_resolver ? esc(n.dns_resolver) : "1.1.1.1"} · 1.1.1.1 ${n.dns_cloudflare ?? "—"}</div></div>
        <div class="stat"><div class="lbl">Uptime</div><div class="v mono">${uptime(24)}</div><div class="s mono">24 h · 7 d ${uptime(168)}</div></div>
        <div class="stat"><div class="lbl">Speed</div><div class="v mono">${sp ? `↓${Math.round(sp.down / 1e6)}<small>↑${Math.round(sp.up / 1e6)} Mb/s</small>` : "—"}</div><div class="s mono">${n.speed_running ? "test running…" : sp && sp.at ? `tested ${ago(sp.at)}` : "no test yet"}${sp && sp.capped ? " · host-limited" : ""}</div></div>
      </div>
      <div class="igrid"><div>
        <div class="subh"><span>Latency · last 24 h</span><span class="mono" style="text-transform:none;letter-spacing:0">HTTPS ${n.https ?? "—"} ms</span></div>
        ${this._spark(H.latency, "#3ee0ff", "lat", true, 70)}
        <div class="subh"><span>Last 7 days · hourly</span></div>
        <div class="strip">${cells.join("")}</div><div class="axis mono"><span>7 days ago</span><span>now</span></div>
      </div><div>
        <div class="subh"><span>Speed tests</span>${n.entities && n.entities.speedtest ? `<button class="btn" id="speedbtn" ${n.speed_running ? "disabled" : ""}>${n.speed_running ? "Running…" : "Run now"}</button>` : ""}</div>
        ${tests.length ? tests.map((r) => `<div class="srow"><span class="mono dim">${when(r.t)}</span><span class="mono">↓ <b>${Math.round(r.down)}</b> · ↑ <b>${r.up == null ? "—" : Math.round(r.up)}</b> Mb/s</span></div>`).join("")
          : `<div class="small dim">The first test runs a couple of minutes after Home Assistant starts, then on the schedule set in the integration's options.</div>`}
      </div></div></div>`;
  }

  async _runSpeedtest() {
    const id = this._net && this._net.entities && this._net.entities.speedtest;
    if (!id) return;
    this._net.speed_running = true;
    this._render();
    try { await this._hass.callService("button", "press", { entity_id: id }); } catch (e) { /* shown by HA */ }
    // Pick up the result: tests take about 10-40 s.
    [15000, 35000, 60000].forEach((ms) => setTimeout(() => { this._histAt = 0; this._refresh(); }, ms));
  }

  _kpis(s) {
    const H = this._hist || {};
    const score = s.score ?? 0;
    const scoreColor = score >= 80 ? "var(--green)" : score >= 50 ? "var(--amber)" : "var(--red)";
    const c = s.clients, tot = Math.max(c.total, 1);
    const [dn, dnu] = fmtRate(s.throughput.down), [up, upu] = fmtRate(s.throughput.up);
    const sw = s.devices.filter((d) => d.poe);
    const used = sw.reduce((a, d) => a + d.poe.used, 0), budget = sw.reduce((a, d) => a + d.poe.budget, 0);
    const online = s.devices.filter((d) => d.online).length;
    return `<div class="kpis">
      <div class="panel"><h3>Site health <span class="mono">${online}/${s.devices.length} up</span></h3><div class="ringrow">
        ${this._ring([[score / 100, scoreColor]], score, "score")}
        <div class="legend"><div><i style="background:${scoreColor}"></i>${esc((s.health || "").replace(/^\w/, (m) => m.toUpperCase()))}</div>
          <div class="dim small">${esc((s.health_reason || "").replace(/([A-Z])/g, " $1").toLowerCase())}</div>
          <div class="small"><span class="mono">${s.alerts.total}</span> <span class="dim">active alerts</span></div></div></div>
        ${this._spark(H.health_score, "#3dffa2", "hs", false, 34)}</div>
      <div class="panel"><h3>Clients <span class="mono">${c.total}</span></h3><div class="ringrow">
        ${this._ring([[c.wireless / tot, "var(--violet)"], [c.wired / tot, "var(--cyan)"]], c.total, "online")}
        <div class="legend"><div><i style="background:var(--violet)"></i><span class="mono">${c.wireless}</span> wireless</div>
          <div><i style="background:var(--cyan)"></i><span class="mono">${c.wired}</span> wired</div>
          <div class="dim small mono">${Object.entries(c.bands).filter(([, n]) => n).map(([b, n]) => `${band(b)} ${n}`).join(" · ")}</div></div></div>
        ${this._spark(H.clients, "#9b7bff", "cl", false, 34)}</div>
      <div class="panel"><h3>Throughput <span>24 h</span></h3>
        <div class="tp"><div><span class="lab">↓ Down</span><span class="big mono" style="color:var(--green)">${dn}</span><span class="unit">${dnu}</span></div>
          <div><span class="lab">↑ Up</span><span class="big mono" style="color:var(--violet)">${up}</span><span class="unit">${upu}</span></div></div>
        <div style="position:relative">${this._spark(H.throughput_down, "#3dffa2", "dn")}<div style="position:absolute;inset:0">${this._spark(H.throughput_up, "#9b7bff", "up", false)}</div></div></div>
      <div class="panel"><h3>PoE budget <span class="mono">${used} / ${budget} W</span></h3><div class="poe">
        ${sw.length ? sw.map((d) => { const p = Math.round((d.poe.used / d.poe.budget) * 100); return `<div class="row"><div><span>${esc(d.name)}</span><span class="mono dim">${d.poe.used} W · ${p}%</span></div>
          <div class="bar"><i style="width:${p}%;background:linear-gradient(90deg,var(--amber),${p > 80 ? "var(--red)" : "#ffde8a"})"></i></div></div>`; }).join("") : `<div class="dim small">No PoE switches</div>`}
        </div></div>
    </div>`;
  }

  _map(s) {
    const devs = s.devices, ids = new Set(devs.map((d) => d.id));
    const kids = {};
    const GW = "__gw__";
    for (const d of devs) {
      const p = d.uplink && ids.has(d.uplink) ? d.uplink : GW;
      (kids[p] = kids[p] || []).push(d);
    }
    for (const k in kids) kids[k].sort((a, b) => (a.type === b.type ? (a.name || "").localeCompare(b.name || "") : a.type === "switch" ? -1 : 1));
    // Tidy-tree layout: leaves get consecutive rows, parents center on their children.
    const pos = {}, ROW = 66, COLW = 276, NODE_W = 222, NODE_H = 46;
    let row = 0, maxDepth = 0;
    const place = (id, depth) => {
      maxDepth = Math.max(maxDepth, depth);
      const ch = kids[id] || [];
      if (!ch.length) { pos[id] = { x: depth, y: row++ }; return; }
      ch.forEach((c) => place(c.id, depth + 1));
      pos[id] = { x: depth, y: (pos[ch[0].id].y + pos[ch[ch.length - 1].id].y) / 2 };
    };
    place(GW, 0);
    const W = (maxDepth + 1) * COLW + 70, H = Math.max(row, 1) * ROW + 10;
    const px = (p) => 10 + p.x * COLW, py = (p) => 10 + p.y * ROW;
    let links = "", nodes = "";
    const byId = Object.fromEntries(devs.map((d) => [d.id, d]));
    for (const d of devs) {
      const parentId = d.uplink && ids.has(d.uplink) ? d.uplink : GW;
      const a = pos[parentId], b = pos[d.id];
      const x1 = px(a) + NODE_W, y1 = py(a) + NODE_H / 2, x2 = px(b), y2 = py(b) + NODE_H / 2, mx = (x1 + x2) / 2;
      const path = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      const parent = byId[parentId];
      const port = parent && (parent.ports || []).find((p) => p.peer === d.name);
      links += `<path class="link ${d.online ? "" : "down"}" d="${path}"/>${d.online ? `<path class="flow" d="${path}" style="animation-duration:${flowSecs(d.id)}s"/>` : ""}`;
      if (port) links += `<text class="lt mono" x="${x2 - 6}" y="${y2 - 6}" text-anchor="end">${port.n ? `p${port.n} · ` : ""}${speed(port.speed)}</text>`;
    }
    const node = (id, kind, name, sub, online = true, clients = null) => {
      const p = pos[id], x = px(p), y = py(p), parent = (kids[id] || []).length > 0;
      // Parents show their client count in the subtitle so nothing sits on the links.
      if (clients && parent) sub += ` · ${clients} clients`;
      const via = clients && kind !== "gateway" ? ` data-via="${esc(name || "")}" tabindex="0" role="button"` : "";
      const tip = clients ? `<title>Show the ${clients} clients on ${esc(name || "")}</title>` : "";
      let n = `<g class="node ${kind === "accessPoint" ? "ap" : kind === "gateway" ? "gw" : ""} ${online ? "" : "off"}" transform="translate(${x},${y})"${parent ? via : ""}>${parent ? tip : ""}
        <rect width="${NODE_W}" height="${NODE_H}" rx="11"/><g class="ic" transform="translate(11,12)">${icon(kind, 22)}</g>
        <text x="42" y="20">${esc((name || "").length > 22 ? name.slice(0, 21) + "…" : name || "")}</text><text class="sub mono" x="42" y="35">${esc(sub)}</text>
        <circle cx="${NODE_W - 12}" cy="12" r="3.5" fill="${online ? "var(--green)" : "var(--red)"}" style="filter:drop-shadow(0 0 4px ${online ? "#3dffa2" : "#ff5c7a"})"/></g>`;
      if (clients && !parent) {
        const cx = x + NODE_W + 34, cy = y + NODE_H / 2, r = Math.min(20, 11 + Math.sqrt(clients) * 1.6);
        n += `<path class="link" d="M${x + NODE_W},${cy} L${cx - r},${cy}" style="stroke-dasharray:2 3"/><g class="cl"${via}>${tip}<circle cx="${cx}" cy="${cy}" r="${r}"/>
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" class="mono">${clients}</text></g>`;
      }
      return n;
    };
    nodes += node(GW, "gateway", s.gateway || "Gateway", "internet uplink");
    for (const d of devs) {
      const chans = (d.radios || []).filter((r) => r.channel != null).map((r) => `ch ${r.channel}`);
      const sub = d.type === "accessPoint" && chans.length ? chans.join(" · ") : `${d.model || ""}${d.partial && d.uplink_port ? ` · port ${d.uplink_port}` : ""}${d.ports ? ` · ${d.ports.filter((p) => p.up).length}/${d.ports.length} up` : ""}`;
      nodes += node(d.id, d.type, d.name, sub, d.online, d.clients);
    }
    // Phones: the same tree as an indented outline, each device under its parent with the switch port it's on.
    const tnode = (kind, name, sub, online, clients) => `<div class="tn ${kind === "accessPoint" ? "ap" : kind === "gateway" ? "gw" : ""} ${online ? "" : "off"}">
        <span class="ic">${icon(kind, 20)}</span><div class="tx"><b>${esc(name || "")}</b><span class="mono">${esc(sub)}</span></div>
        ${clients ? `<span class="cn mono"${kind !== "gateway" ? ` data-via="${esc(name || "")}" tabindex="0" role="button" title="Show the ${clients} clients on ${esc(name || "")}"` : ""}>${clients}</span>` : ""}<span class="dt" style="background:${online ? "var(--green)" : "var(--red)"};box-shadow:0 0 6px ${online ? "#3dffa2" : "#ff5c7a"}"></span></div>`;
    const tsub = (d) => {
      const chans = (d.radios || []).filter((r) => r.channel != null).map((r) => `ch ${r.channel}`);
      return d.type === "accessPoint" && chans.length ? chans.join(" · ") : `${d.model || ""}${d.ports ? ` · ${d.ports.filter((p) => p.up).length}/${d.ports.length} up` : ""}`;
    };
    const tkids = (id, parent) => {
      const ch = kids[id] || [];
      if (!ch.length) return "";
      return `<div class="kids">${ch.map((d) => {
        const port = parent && (parent.ports || []).find((p) => p.peer === d.name);
        const n = port ? port.n : d.uplink_port;
        const label = n || port ? `port ${n ?? "?"}${port && port.speed ? ` · ${speed(port.speed)}` : ""}` : "";
        return `${label ? `<div class="pt mono">${label}</div>` : ""}${tnode(d.type, d.name, tsub(d), d.online, d.clients)}${tkids(d.id, d)}`;
      }).join("")}</div>`;
    };
    const tree = `<div class="mtree">${tnode("gateway", s.gateway || "Gateway", "internet uplink", true, 0)}${tkids(GW, null)}</div>`;
    return `<div class="panel"><h3>Network map <span>${plural(devs.filter((d) => d.type === "switch").length, "switch", "switches")} · ${plural(devs.filter((d) => d.type === "accessPoint").length, "access point")}</span></h3>
      <div class="mapwrap"><svg class="map" viewBox="0 0 ${W} ${H}" style="max-height:${H * 1.15}px;min-width:${Math.round(W * 0.72)}px">${links}${nodes}</svg></div>${tree}</div>`;
  }

  _aps(s) {
    const aps = s.devices.filter((d) => d.type === "accessPoint");
    if (!aps.length) return "";
    return `<div class="panel"><h3>Access points <span class="mono">${aps.reduce((a, d) => a + d.clients, 0)} clients</span></h3>
      ${aps.map((d) => `<div class="ap"><div class="t"><span class="ic">${icon("accessPoint", 18)}</span><b class="grow">${esc(d.name)}</b>
        <span class="small dim mono">${esc(d.model || "")}${d.partial ? ` · <span title="Instant On's inventory leaves this device out, so channel, airtime, uptime and firmware aren't available">limited data</span>` : ` · up ${fmtUptime(d.uptime)}`}</span><span class="dot ${d.online ? "" : "bad"}"></span></div>
        ${(d.radios || []).map((r) => `<div class="radio"><div><b>${band(r.band)}</b><div class="meta mono">${r.channel == null ? "ch —" : `ch ${r.channel} · ${String(r.width || "").replace("mhz", "")}`}</div></div>
          <div><div class="bar"><i style="width:${r.util == null ? 0 : Math.max(2, r.util)}%;background:${utilColor(r.util || 0)};box-shadow:0 0 8px ${utilColor(r.util || 0)}"></i></div>
          <div class="meta mono" style="margin-top:4px">${r.util == null ? "airtime n/a" : `${r.util}% airtime`} · ${r.clients ?? 0} clients${r.power ? ` · ${r.power} dBm` : ""}</div></div>
          <div class="mono" style="text-align:right;font-size:15px;font-weight:700">${r.clients ?? 0}</div></div>`).join("")}</div>`).join("")}</div>`;
  }

  _switches(s) {
    const sws = s.devices.filter((d) => d.type === "switch");
    if (!sws.length) return "";
    return `<div class="panel"><h3>Switches <span class="mono">${sws.reduce((a, d) => a + (d.ports || []).filter((p) => p.up).length, 0)} links up</span></h3>
      ${sws.map((d) => `<div class="sw"><div class="t"><span class="ic">${icon("switch", 18)}</span><b class="grow">${esc(d.name)}</b>
        <span class="small dim mono">${esc(d.model || "")}${d.poe ? ` · ${d.poe.used} W` : ""} · up ${fmtUptime(d.uptime)}</span><span class="dot ${d.online ? "" : "bad"}"></span></div>
        <div class="ports">${(d.ports || []).map((p) => {
          const tip = [`Port ${p.n}`, p.up ? `${speed(p.speed)} link` : "no link", p.peer, p.poe_mw ? `PoE ${(p.poe_mw / 1000).toFixed(1)} W` : "", p.up && (p.down || p.up_bps) ? `↓${rate(p.down)} ↑${rate(p.up_bps)}` : ""].filter(Boolean).join(" · ");
          return `<div class="port ${p.up ? "up" : ""} ${p.speed === "mbps100" || p.speed === "mbps10" ? "s100" : ""} ${p.uplink ? "uplink" : ""}" title="${esc(tip)}">${p.poe_mw ? '<span class="bolt">⚡</span>' : ""}<span class="mono">${p.n}</span></div>`;
        }).join("")}</div></div>`).join("")}
      <div class="plegend"><span><i style="border-color:#3dffa2;background:#3dffa21f"></i>1 Gb+</span><span><i style="border-color:#ffc24a;background:#ffc24a1f"></i>100 Mb</span>
        <span><i style="border-color:var(--cyan)"></i>uplink</span><span>⚡ PoE</span><span><i style="border-color:var(--line)"></i>no link</span></div></div>`;
  }

  _clients(s) {
    const all = s.client_list || [];
    if (!all.length) return "";
    const f = this._cfilter || "online";
    const filters = { online: (c) => c.online, wireless: (c) => c.online && c.type === "wireless", wired: (c) => c.online && c.type === "wired",
      lookedup: (c) => !["instant_on", "home_assistant"].includes(c.source), offline: (c) => !c.online, all: () => true };
    // Online clients that match no Home Assistant device: anything on the network you haven't set up.
    if (all.some((c) => c.in_ha !== undefined && c.in_ha !== null)) filters.notinha = (c) => c.online && !c.in_ha;
    const labels = { online: "Online", wireless: "Wireless", wired: "Wired", lookedup: "Named by lookup", offline: "Recently seen", all: "All", notinha: "Not in HA" };
    // "Connected to": each AP and switch that has clients, APs first, with how many match the chosen chip filter.
    const order = Object.fromEntries((s.devices || []).map((d, i) => [d.name, [d.type === "accessPoint" ? 0 : 1, i]]));
    const vias = [...new Set(all.map((c) => c.via).filter(Boolean))]
      .sort((a, b) => ((order[a] || [2, 0])[0] - (order[b] || [2, 0])[0]) || ((order[a] || [2, 0])[1] - (order[b] || [2, 0])[1]) || a.localeCompare(b));
    const via = vias.includes(this._cvia) ? this._cvia : "";
    const inVia = (c) => !via || c.via === via;
    const chip = filters[f] || filters.online;
    const rows = all.filter((c) => chip(c) && inVia(c));
    const limit = this._cshowall ? rows.length : 15;
    const srcName = { instant_on: "", home_assistant: "HA", mdns: "mDNS", dhcp: "DHCP", dns: "DNS", netbios: "NetBIOS", vendor: "vendor", random_mac: "private", mac: "MAC" };
    return `<div class="panel" data-clients="1"><h3><span>Clients</span><span class="mono">${all.filter((c) => c.online).length} online · ${all.length} known</span></h3>
      <div class="cfilters">${Object.keys(filters).map((k) => `<button data-cf="${k}" class="${k === f ? "on" : ""}">${labels[k]} <span class="mono">${all.filter((c) => filters[k](c) && inVia(c)).length}</span></button>`).join("")}</div>
      ${vias.length > 1 ? `<div class="cvia"><span>Connected to</span><select data-cvia="1" aria-label="Connected to"><option value="">All devices (${all.filter(chip).length})</option>${vias.map((v) => `<option value="${esc(v)}" ${v === via ? "selected" : ""}>${esc(v)} (${all.filter((c) => chip(c) && c.via === v).length})</option>`).join("")}</select>${via ? `<button class="cx" data-cvx="1">✕ clear</button>` : ""}</div>` : ""}
      ${rows.slice(0, limit).map((c) => {
        const tip = [c.mac, c.vendor, ...Object.entries(c.hostnames || {}).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(" · ");
        const src = srcName[c.source] || "";
        return `<div class="crow ${c.online ? "" : "off"}" title="${esc(tip)}"><span class="ic ${c.type}">${icon(c.kind || (c.type === "wireless" ? "client" : "switch"), 16)}</span>
          <div class="nm">${esc(c.name)}${src ? `<span class="src ${c.source}">${src}</span>` : ""}<div class="sub">${c.area ? `<span class="room">${esc(c.area)}</span> · ` : ""}<span class="mono">${esc(c.mac || "")}</span></div></div>
          <div class="c3"><div class="nm small">${esc(c.vendor || "—")}</div><div class="sub">${esc(c.kind || "")}</div></div>
          <div class="c4"><div class="nm small">${esc(c.via || "")}${c.port ? ` · port ${c.port}` : c.band ? ` · ${band(c.band)}` : ""}</div><div class="sub">${c.signal ? `signal ${esc(c.signal)}` : c.type}</div></div>
          <div class="mono small" style="text-align:right">${esc(c.ip || "—")}</div></div>`;
      }).join("")}
      ${rows.length > 15 ? `<div style="text-align:center;margin-top:10px"><button class="btn" data-cshow="1">${this._cshowall ? "Show fewer" : `Show all ${rows.length}`}</button></div>` : ""}
    </div>`;
  }

  _talkers(s) {
    if (this._tmode === undefined) {
      try { this._tmode = localStorage.getItem("instant-on-talkers") || "now"; } catch (e) { this._tmode = "now"; }
    }
    const hist = s.top_history || {};
    const mode = this._tmode !== "now" && hist[this._tmode] ? this._tmode : "now";
    const live = mode === "now";
    const period = live ? null : hist[mode];
    const t = (live ? s.top_clients || [] : period.rows || []).filter((c) => c.down + c.up > 0);
    if (live && !t.length && !Object.keys(hist).length) return "";
    const max = Math.max(...t.map((c) => c.down + c.up), 1);
    const want = Number(mode);
    let note = "";
    if (!live && want > 1) {
      // Instant On only reports 24 hours, so longer views are history this integration saved itself. Say so every time.
      const since = period.since ? new Date(period.since * 1000).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
      if (!period.days) {
        note = "Collecting: Instant On only keeps 24 hours, so Home Assistant saves a total each day. The first day is saved shortly after the integration starts.";
      } else if (period.days < want) {
        note = `Saved by Home Assistant, not Instant On: ${period.days} of ${want} days so far${since ? ` (since ${since})` : ""}. Instant On only keeps 24 hours, so this fills in one day at a time.`;
      } else {
        note = `Saved by Home Assistant: the last ${want} daily totals. Instant On only keeps 24 hours.`;
      }
    } else if (!live && want === 1) {
      note = "Data used in the last 24 hours, as reported by Instant On.";
    } else {
      note = "Speed right now, as reported by Instant On.";
    }
    const val = (n) => (live ? rate(n) : bytes(n));
    const toggle = Object.keys(hist).length
      ? `<span class="tmodes">${TALK_MODES.filter(([k]) => k === "now" || hist[k]).map(([k, l, sh]) => `<button data-tm="${k}" class="${k === mode ? "on" : ""}" title="${l}"><span class="lg">${l}</span><span class="sm">${sh}</span></button>`).join("")}</span>`
      : "<span>right now</span>";
    return `<div class="panel" data-talkers><h3><span>Top talkers</span>${toggle}</h3>
      <div class="tnote">${note}</div>
      ${t.length ? "" : `<div class="tnote">Nothing to show yet.</div>`}
      ${t.map((c) => {
        const bar = `<div><div class="bar" style="height:6px"><i style="width:${((c.down + c.up) / max) * 100}%;background:linear-gradient(90deg,var(--green),var(--cyan))"></i></div></div>
        <div class="r mono small"><span style="color:var(--green)">↓ ${val(c.down)}</span><br><span style="color:var(--violet)">↑ ${val(c.up)}</span></div></div>`;
        if (c.members && c.members.length > 1) {
          // Instant On measures the port, not each device on it, so the row is the port's total, named after the port.
          const key = `${c.via}#${c.port}`, n = c.members.length, open = n <= 5 || (this._texp && this._texp.has(key));
          const what = c.shared === "hypervisor" ? "hypervisor" : "switch";
          const list = `<div class="tmem">${c.members.map((m) => `<div><span>${esc(m.name)}</span><span>${esc(m.virtual ? `${m.vendor || "virtual"} · VM` : m.vendor || "")}</span></div>`).join("")}</div>`;
          return `<div class="talk shared"><span class="ic">${icon(what === "hypervisor" ? "server" : "switch", 16)}</span>
            <div class="nm">${esc(c.via || "")} · port ${c.port ?? "?"}<div class="small dim"><span class="tpill ${what}">${what === "hypervisor" ? "HYPERVISOR" : "SWITCH OR HUB"}</span>${n} devices · port total</div></div>
            ${bar}${n > 5 ? `<button class="tmore" data-tx="${esc(key)}">${open ? "Hide devices ▴" : `Show ${n} devices ▾`}</button>` : ""}${open ? list : ""}`;
        }
        return `<div class="talk"><span class="ic">${icon(c.kind || (c.type === "wireless" ? "client" : "switch"), 16)}</span>
        <div class="nm">${esc(c.name)}<div class="small dim">${esc(c.via || "")}${c.port ? ` · port ${c.port}` : ""}${c.band ? ` · ${band(c.band)}` : ""}</div></div>
        ${bar}`;
      }).join("")}</div>`;
  }
}

// Full-screen sidebar panel registered by the integration (panel_custom). Home Assistant sets
// hass, narrow, route and panel on it.
const PANEL_STYLE = `
:host{display:block;min-height:100vh;background:var(--primary-background-color,#111318)}
.toolbar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:4px;height:var(--header-height,56px);padding:0 12px;
  box-sizing:border-box;background:var(--app-header-background-color,var(--primary-color));color:var(--app-header-text-color,#fff);
  border-bottom:var(--app-header-border-bottom,none);font-family:var(--ha-font-family-body,Roboto,system-ui,sans-serif)}
.toolbar .title{font-size:20px;font-weight:400;margin-left:12px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.toolbar ha-menu-button{color:inherit}
.content{max-width:1440px;margin:0 auto;padding:16px;box-sizing:border-box}
@media (max-width:600px){.content{padding:8px}}
`;

class InstantOnPanel extends HTMLElement {
  set hass(hass) {
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (this._card) this._card.hass = hass;
  }
  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
  }
  set panel(panel) {
    this._panel = panel;
    if (this._title) this._title.textContent = panel.title || "Network";
  }
  connectedCallback() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${PANEL_STYLE}</style>
      <div class="toolbar"><ha-menu-button></ha-menu-button><div class="title"></div></div><div class="content"></div>`;
    this._menu = this.shadowRoot.querySelector("ha-menu-button");
    this._title = this.shadowRoot.querySelector(".title");
    this._title.textContent = (this._panel && this._panel.title) || "Network";
    this._card = document.createElement("instant-on-card");
    this._card.setConfig((this._panel && this._panel.config && this._panel.config.card) || {});
    this.shadowRoot.querySelector(".content").appendChild(this._card);
    if (this._hass) this.hass = this._hass;
    if (this._narrow !== undefined) this.narrow = this._narrow;
  }
}

// The integration loads this file early (extra module URL), before the Home Assistant app swaps in
// its own custom element registry. Defining straight away would register the card in the original
// registry, where Lovelace can't see it, so wait until the app shell itself is defined.
const registerCard = () => {
  if (!window.customElements.get("instant-on-panel")) window.customElements.define("instant-on-panel", InstantOnPanel);
  if (window.customElements.get("instant-on-card")) return;
  window.customElements.define("instant-on-card", InstantOnCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === "instant-on-card"))
    window.customCards.push({ type: "instant-on-card", name: "Instant On", description: "Mission-control view of your HPE Instant On network", preview: true });
  console.info(`%c INSTANT-ON-CARD %c ${VERSION} `, "background:#3ee0ff;color:#070b14;font-weight:700", "background:#0e1524;color:#3ee0ff");
};
(function waitForApp(tries = 0) {
  if (window.customElements.get("home-assistant") || window.customElements.get("hui-view") || tries > 300) registerCard();
  else setTimeout(() => waitForApp(tries + 1), 100);
})();
