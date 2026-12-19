// Voltaik 3D : serveur de jeu (HTTP + WebSocket). Le serveur décide de tout : mouvements, tirs, dégâts, scores.
const http = require("http"), fs = require("fs"), path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const W = 1200, H = 700, SPD = 235, BS = 720, BL = 1200, TICK = 33;
const WALLS = [[300,150,40,220],[860,330,40,220],[540,300,120,100],[140,520,220,40],[840,130,220,40],[120,130,40,160],[1040,430,40,160]];
const wallHit = (x, y, r) => WALLS.some(w => x > w[0]-r && x < w[0]+w[2]+r && y > w[1]-r && y < w[1]+w[3]+r);

const page = fs.readFileSync(path.join(__dirname, "public", "index.html"));
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url.startsWith("/?")) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(page); }
  else if (req.url === "/health") { res.writeHead(200); res.end("ok"); }
  else { res.writeHead(404); res.end("Not found"); }
});

const wss = new WebSocketServer({ server, maxPayload: 512 });
const players = new Map();
let bullets = [], nextId = 1, bid = 1;

function spawn(p) {
  let x, y, n = 0;
  do { x = 40 + Math.random() * (W - 80); y = 40 + Math.random() * (H - 80); n++; } while (wallHit(x, y, 24) && n < 50);
  p.x = x; p.y = y; p.hp = 100; p.al = 1; p.inv = Date.now() + 1500;
}
const num = (v, d = 0) => (typeof v === "number" && isFinite(v) ? v : d);

wss.on("connection", ws => {
  if (players.size >= 16) { ws.close(); return; }
  const p = { id: nextId++, n: "Pilote", h: Math.floor(Math.random() * 360), x: 0, y: 0, a: 0, hp: 100, al: 1, k: 0, d: 0, in: { dx: 0, dy: 0, f: 0 }, last: 0, resp: 0, inv: 0, joined: false };
  spawn(p); players.set(p.id, p);
  ws.send(JSON.stringify({ t: "hello", id: p.id, W, H, walls: WALLS }));
  ws.on("message", raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === "join") { p.n = String(m.n || "").replace(/[<>]/g, "").slice(0, 12) || "Pilote" + p.id; p.joined = true; }
    else if (m.t === "in") {
      const dx = Math.max(-1, Math.min(1, num(m.dx))), dy = Math.max(-1, Math.min(1, num(m.dy)));
      p.in = { dx, dy, f: m.f ? 1 : 0 }; p.a = num(m.a);
    }
  });
  ws.on("close", () => players.delete(p.id));
});

setInterval(() => {
  const now = Date.now(), dt = TICK / 1000;
  for (const p of players.values()) {
    if (!p.joined) continue;
    if (!p.al) { if (now > p.resp) spawn(p); continue; }
    let { dx, dy } = p.in; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    const nx = p.x + dx * SPD * dt, ny = p.y + dy * SPD * dt;
    if (!wallHit(nx, p.y, 14)) p.x = Math.max(14, Math.min(W - 14, nx));
    if (!wallHit(p.x, ny, 14)) p.y = Math.max(14, Math.min(H - 14, ny));
    if (p.in.f && now - p.last > 180) {
      p.last = now;
      bullets.push({ id: bid++, o: p.id, x: p.x + Math.cos(p.a) * 18, y: p.y + Math.sin(p.a) * 18, vx: Math.cos(p.a) * BS, vy: Math.sin(p.a) * BS, t: now });
    }
  }
  bullets = bullets.filter(b => {
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (now - b.t > BL || b.x < 0 || b.y < 0 || b.x > W || b.y > H || wallHit(b.x, b.y, 0)) return false;
    for (const p of players.values()) {
      if (p.id === b.o || !p.al || now < p.inv) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) < 17) {
        p.hp -= 25;
        if (p.hp <= 0) { p.al = 0; p.hp = 0; p.d++; p.resp = now + 2000; const k = players.get(b.o); if (k) k.k++; }
        return false;
      }
    }
    return true;
  });
  const msg = JSON.stringify({
    t: "s",
    p: [...players.values()].filter(p => p.joined).map(p => [p.id, p.n, p.h, Math.round(p.x), Math.round(p.y), Math.round(p.a * 100) / 100, p.hp, p.al, p.k, p.d, now < p.inv ? 1 : 0]),
    b: bullets.map(b => [b.id, Math.round(b.x), Math.round(b.y), b.o]),
  });
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
}, TICK);

server.listen(PORT, () => console.log("Voltaik 3D prêt sur http://localhost:" + PORT));
