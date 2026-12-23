// J1NX car relay: tiny in-memory server that lets people running your script see each other's cars.
// Run:  node server.js        (needs Node 16+, no packages)
// Env:  PORT=3000  SECRET=somepassword (optional; put the same value in CAR_NET_SECRET)
const http = require("http");
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SECRET || "";
const TTL_MS = 5000;           // a player disappears if they stop reporting for 5 s
const MAX_PER_ROOM = 24;
const MAX_BODY = 8192;
const VERSION = 2;            // 2 = knows about dogfight events (hits, missiles, kills)
const EV_TTL_MS = 4000;
const rooms = new Map();       // room -> Map(id -> {name, s, t})
const hits = new Map();        // ip -> {n, t}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>J1NX Backend</title>
<style>
:root{--bg:#0d0b14;--fg:#ece9f7;--mut:#8f8aa6;--card:#171424;--acc:#9a63ff}
@media (prefers-color-scheme: light){:root{--bg:#f4f2fb;--fg:#1c1830;--mut:#6b6684;--card:#fff;--acc:#6d3fe0}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}
main{width:min(92vw,460px);padding:28px 16px}
h1{margin:0 0 4px;font-size:28px;letter-spacing:.04em}
p{color:var(--mut);margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.card{background:var(--card);border-radius:14px;padding:14px 10px;text-align:center}
.card b{display:block;font-size:26px;color:var(--acc)}
.card span{font-size:12px;color:var(--mut)}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:#3ddc84;margin-right:6px}
</style></head><body><main>
<h1>J1NX Backend</h1>
<p><span class="dot"></span>Online. Put this page's address in <code>CAR_NET_URL</code>.</p>
<div class="grid"><div class="card"><b>{{ROOMS}}</b><span>servers</span></div><div class="card"><b>{{CARS}}</b><span>cars</span></div><div class="card"><b>{{SECRET}}</b><span>secret</span></div></div>
</main></body></html>`;

const num = (v, lim = 1e6) => (typeof v === "number" && isFinite(v) && Math.abs(v) < lim) ? v : 0;
const vec = (a) => Array.isArray(a) && a.length === 3 ? a.map((x) => num(x)) : [0, 0, 0];
const clean = (s) => ({
  p: vec(s.p), up: vec(s.up), yaw: num(s.yaw, 100), pi: num(s.pi, 10), ro: num(s.ro, 10), st: num(s.st, 10),
  v: num(s.v, 2000), vx: num(s.vx, 2000), vy: num(s.vy, 2000), vz: num(s.vz, 2000),
  L: !!s.L, E: !!s.E, SP: !!s.SP, pa: Math.max(1, Math.min(20, Math.floor(num(s.pa, 100)) || 1)), dr: !!s.dr,
  hp: Math.max(0, Math.min(1000, num(s.hp, 2000))), pv: s.pv !== false, fi: !!s.fi,
});
const KINDS = new Set(["hit", "msl", "dead"]);
const cleanEv = (arr) => Array.isArray(arr) ? arr.slice(0, 12).filter((e) => e && typeof e === "object" && KINDS.has(e.k)).map((e) => ({
  k: e.k, to: String(e.to || "").slice(0, 16), by: String(e.by || "").slice(0, 16), d: Math.max(0, Math.min(500, num(e.d, 1000))),
  seq: Math.floor(num(e.seq, 1e9)), bn: String(e.bn || "").slice(0, 24), vn: String(e.vn || "").slice(0, 24),
})) : [];

function sweep() {
  const now = Date.now();
  for (const [room, m] of rooms) {
    for (const [id, p] of m) if (now - p.t > TTL_MS) m.delete(id);
    if (m.size === 0) rooms.delete(room);
  }
}
setInterval(sweep, 2000);

http.createServer((req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (req.method === "GET" && req.url === "/health") return send(200, { ok: true, rooms: rooms.size });
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    let cars = 0;
    for (const m of rooms.values()) for (const p of m.values()) if (p.s) cars++;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(PAGE.replace("{{ROOMS}}", rooms.size).replace("{{CARS}}", cars).replace("{{SECRET}}", SECRET ? "on" : "off"));
  }
  if (req.method !== "POST" || req.url !== "/sync") return send(404, { error: "not found" });

  const ip = req.socket.remoteAddress || "?";
  const h = hits.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - h.t > 1000) { h.n = 0; h.t = Date.now(); }
  if (++h.n > 25) return send(429, { error: "slow down" });
  hits.set(ip, h);

  let body = "";
  req.on("data", (c) => { body += c; if (body.length > MAX_BODY) req.destroy(); });
  req.on("end", () => {
    let d;
    try { d = JSON.parse(body); } catch { return send(400, { error: "bad json" }); }
    if (SECRET && d.secret !== SECRET) return send(403, { error: "bad secret" });
    const room = String(d.room || "").slice(0, 80), id = String(d.id || "").slice(0, 16);
    if (!room || !id) return send(400, { error: "room and id required" });
    let m = rooms.get(room);
    if (!m) { m = new Map(); rooms.set(room, m); }
    if (!m.has(id) && m.size >= MAX_PER_ROOM) return send(429, { error: "room full" });
    const ev = cleanEv(d.ev);
    m.set(id, { name: String(d.name || "player").slice(0, 24), s: d.s && typeof d.s === "object" ? clean(d.s) : null, t: Date.now(), ev, evT: ev.length ? Date.now() : 0 });
    const cars = [], events = [];
    const now = Date.now();
    for (const [pid, p] of m) {
      if (pid === id) continue;
      if (p.s) cars.push({ id: pid, name: p.name, s: p.s });
      if (p.ev && p.ev.length && now - p.evT < EV_TTL_MS) for (const e of p.ev) events.push({ from: pid, name: p.name, e });
    }
    send(200, { ver: VERSION, cars, ev: events });
  });
}).listen(PORT, () => console.log("J1NX relay v2 (cars, jets, dogfights) listening on :" + PORT));
