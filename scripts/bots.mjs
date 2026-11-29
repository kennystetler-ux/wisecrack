// Fills a room with bot players so one person can play-test the game.
// Usage: npm run bots -- [botCount] [baseUrl] [roomCode]
//   (defaults: 5 bots, http://127.0.0.1:8787, a new room)
//
// Without a room code it creates a room and prints the TV and phone links. The bots
// wait until a human joins (so the human is the host), then join.
const COUNT = Number(process.argv[2] ?? 5);
const BASE = process.argv[3] ?? "http://127.0.0.1:8787";
const GIVEN_CODE = process.argv[4]?.toUpperCase();
const WS_BASE = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

const NAMES = [
  "Robo Rita", "Bot Benny", "Auto Annie", "Circuit Cal", "Pixel Pam", "Droid Dave", "Chip Charlie", "Gizmo Gail",
  "Sprocket Sam", "Byte Bonnie", "Widget Wes", "Turbo Tina", "Servo Stan", "Dial Dot", "Laser Lou", "Bolt Bea",
  "Rivet Ray", "Zippy Zoe", "Cog Cora", "Fuse Fred", "Volt Vera", "Gear Gus", "Nano Nell", "Sparky Sue",
  "Modem Mo", "Disk Dina", "Buzz Bo", "Ohm Olive", "Pixel Pete", "Data Dee",
];
const id = (p) => `${p}${Math.random().toString(36).slice(2, 12)}`;

/** A connection that quietly reconnects (same seat) when the dev server restarts. */
export function connect(code, params) {
  const c = { ws: null, state: null, you: null, onState: null, closed: false };
  const open = () => {
    const ws = new WebSocket(`${WS_BASE}/ws/${code}?${new URLSearchParams(params)}`);
    c.ws = ws;
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      const msg = JSON.parse(ev.data);
      if (msg.t === "state") {
        c.state = msg.state;
        c.you = msg.you;
        c.onState?.(msg.state);
      } else if (msg.t === "error") log(`(a bot was refused: ${msg.message})`);
      else if (msg.t === "closed") c.closed = true;
    };
    ws.onerror = () => {};
    ws.onclose = () => { if (!c.closed) setTimeout(open, 1500); };
    return new Promise((res) => ws.addEventListener("open", res, { once: true }));
  };
  c.open = open();
  c.send = (m) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m));
  c.act = (action) => c.send({ t: "act", action });
  c.close = () => { c.closed = true; c.ws.close(); };
  return c;
}

let code = GIVEN_CODE;
if (!code) {
  const res = await fetch(`${BASE}/api/rooms`, { method: "POST" }).catch(() => null);
  if (!res?.ok) {
    console.error(`Couldn't reach the game server at ${BASE}. Start it first with: npm run dev`);
    process.exit(1);
  }
  code = (await res.json()).code;
}
console.log(`
  Room ${code}

  TV screen:  ${BASE}/tv?room=${code}
  Your phone: ${BASE}/?code=${code}

  Join from the phone link first (you'll be the host). ${COUNT} bots join right after you.
  Leave this running while you play; Ctrl-C removes the bots.
`);

const watcher = connect(code, { role: "tv" });
await watcher.open;
await new Promise((resolve) => {
  const check = (s) => { if (Object.keys(s.players).length > 0) resolve(); };
  watcher.onState = check;
  if (watcher.state) check(watcher.state);
});
log("A player joined. Sending in the bots...");

const bots = [];
for (let i = 0; i < COUNT; i++) {
  const b = connect(code, { role: "player", pid: id("bot"), token: id("tok") });
  b.name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : "");
  await b.open;
  b.send({ t: "join", name: b.name });
  bots.push(b);
  await sleep(350);
}
log(`${bots.length} bots are in.`);

process.on("SIGINT", () => {
  for (const b of bots) b.close();
  watcher.close();
  process.exit(0);
});
