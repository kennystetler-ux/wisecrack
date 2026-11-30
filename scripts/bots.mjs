// Fills a room with bot players so one person can play-test the game.
// Usage: npm run bots -- [botCount] [baseUrl] [roomCode] [--auto]
//   (defaults: 5 bots, http://127.0.0.1:8787, a new room)
//
// Without a room code it creates a room and prints the TV and phone links. The bots
// wait until a human joins (so the human is the host), then join.
// --auto: don't wait for a human. The first bot hosts, starts with short clocks, and
// the bots play a whole game by themselves (handy for watching the TV).
// --stage: a stage show played by bots: a host bot, COUNT nameless audience bots, two of
// whom volunteer and get picked. Use a big COUNT (100+) to test a crowd.
const STAGE = process.argv.includes("--stage");
const AUTO = process.argv.includes("--auto") || STAGE;
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// --rounds=3 --laps=2: a longer game.
const flag = (name) => { const f = process.argv.find((a) => a.startsWith(`--${name}=`)); return f ? Number(f.split("=")[1]) : undefined; };
const LENGTH = { ...(flag("rounds") ? { rounds: flag("rounds") } : {}), ...(flag("laps") ? { laps: flag("laps") } : {}) };
const COUNT = Number(args[0] ?? 5);
const BASE = args[1] ?? "http://127.0.0.1:8787";
const GIVEN_CODE = args[2]?.toUpperCase();
const WS_BASE = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

const NAMES = [
  "Robo Rita", "Bot Benny", "Auto Annie", "Circuit Cal", "Pixel Pam", "Droid Dave", "Chip Charlie", "Gizmo Gail",
  "Sprocket Sam", "Byte Bonnie", "Widget Wes", "Turbo Tina", "Servo Stan", "Dial Dot", "Laser Lou", "Bolt Bea",
  "Rivet Ray", "Zippy Zoe", "Cog Cora", "Fuse Fred", "Volt Vera", "Gear Gus", "Nano Nell", "Sparky Sue",
  "Modem Mo", "Disk Dina", "Buzz Bo", "Ohm Olive", "Pixel Pete", "Data Dee",
];
const SHORT = ["Pickles", "A kazoo", "Bubble wrap", "Grandma", "Glitter", "A nap", "Tacos", "Socks", "A llama", "Jelly beans", "Disco", "Lasers", "Mud", "Ketchup", "A unicycle", "Rubber ducks"];
const id = (p) => `${p}${Math.random().toString(36).slice(2, 12)}`;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const ANSWERS = [
  "A very confused llama", "Grandpa's left sock", "Seventeen spoons", "A suspicious amount of glitter",
  "The Wi-Fi password", "Pickle juice popsicles", "A trampoline made of jelly", "Uncle Bob's dance moves",
  "Way too many balloons", "A sandwich with feelings", "Nap time, forever", "One million rubber ducks",
  "A haunted toaster", "Socks with sandals", "The world's loudest burp", "A goat in a tuxedo",
  "Broccoli, but angry", "A disco ball", "Spaghetti for breakfast", "The dog did it",
];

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
if (!AUTO) await new Promise((resolve) => {
  const check = (s) => { if (Object.keys(s.players).length > 0) resolve(); };
  watcher.onState = check;
  if (watcher.state) check(watcher.state);
});
log(AUTO ? "Bots are joining and will play by themselves..." : "A player joined. Sending in the bots...");

const bots = [];
if (STAGE) {
  // The host joins first with a name, switches the room to a stage show, then the crowd pours in.
  const host = connect(code, { role: "player", pid: id("host"), token: id("tok") });
  await host.open;
  host.send({ t: "join", name: "Host Bot" });
  await sleep(500);
  host.act({ type: "settings", patch: { mode: "stage", approval: false, answerSecs: 30, voteSecs: 12, ...LENGTH } });
  await sleep(500);
  bots.push(host);
  for (let i = 0; i < COUNT; i++) {
    const b = connect(code, { role: "player", pid: id("crowd"), token: id("tok") });
    await b.open;
    b.send({ t: "join", name: "" });
    bots.push(b);
    if (i % 25 === 24) log(`${i + 1} in the audience...`);
    await sleep(40);
  }
  await sleep(1500);
  const cast = bots.slice(1, 3);
  cast.forEach((b, i) => b.act({ type: "volunteer", name: NAMES[i] }));
  await sleep(1000);
  for (const b of cast) host.act({ type: "pick", targetId: b.you, on: true });
  await sleep(1000);
  host.act({ type: "start" });
  log(`Stage show started: ${COUNT} in the audience, ${NAMES[0]} and ${NAMES[1]} playing.`);
} else {
  for (let i = 0; i < COUNT; i++) {
    const b = connect(code, { role: "player", pid: id("bot"), token: id("tok") });
    b.name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : "");
    await b.open;
    b.send({ t: "join", name: b.name });
    bots.push(b);
    await sleep(350);
  }
  log(`${bots.length} bots are in.`);
}

if (STAGE) {
  let over = false;
  watcher.onState = (s) => {
    if (s.phase === "gameOver" && !over) log("Game over.");
    over = s.phase === "gameOver";
  };
} else if (AUTO) {
  const host = bots[0];
  host.act({ type: "settings", patch: { answerSecs: 30, voteSecs: 10, ...LENGTH } });
  await sleep(800);
  host.act({ type: "start" });
  log("Game started.");
  let over = false;
  watcher.onState = (s) => {
    if (s.phase === "gameOver" && !over) log("Game over.");
    over = s.phase === "gameOver";
  };
}

// Play: answer prompts, vote, at an easygoing human pace.
for (const b of bots) {
  const busy = new Set();
  b.onState = (s) => {
    const f = s.final;
    if (s.phase === "finalAnswer" && f && !f.mine && !s.players[b.you]?.audience && !busy.has("fa")) {
      busy.add("fa");
      const help = Math.random() < 0.15;
      const three = f.count === 1 ? [help ? "" : pick(ANSWERS)] : help ? [pick(SHORT), "", ""] : [pick(SHORT), pick(SHORT), pick(SHORT)];
      setTimeout(() => b.act({ type: "finalAnswer", answers: three, help }), rand(4000, 15000));
    }
    if (s.phase === "finalVote" && f && f.myVoteCount > 0 && !f.myVotes && !busy.has("fv")) {
      busy.add("fv");
      const keys = f.entries.filter((e) => !e.mine).map((e) => e.key).sort(() => Math.random() - 0.5).slice(0, f.myVoteCount);
      setTimeout(() => b.act({ type: "finalVote", keys }), rand(3000, 10000));
    }
    if (s.phase === "lobby") busy.clear();
    // Stage show: contestants answer all the round's prompts; the audience votes.
    const st = s.stage;
    if (st && s.phase === "stageAnswer") {
      st.mine.forEach((q, nth) => {
        const key = `s${st.n}-${q.id}`;
        if (q.answer !== null || busy.has(key)) return;
        busy.add(key);
        const help = Math.random() < 0.1;
        setTimeout(() => b.act({ type: "stageAnswer", promptId: q.id, text: help ? "" : pick(ANSWERS), help }), rand(3000, 9000) + nth * 3000);
      });
    }
    if (st?.prompt && s.phase === "stageVote" && st.prompt.myVote === null && !st.prompt.answers.some((a) => a.mine)) {
      const key = `sv${st.n}-${st.prompt.id}`;
      if (!busy.has(key)) {
        busy.add(key);
        // The crowd leans toward the first answer so some prompts are landslides.
        const n = st.prompt.answers.length;
        const choice = Math.random() < 0.55 ? 0 : Math.floor(Math.random() * n);
        setTimeout(() => b.act({ type: "stageVote", key: choice }), rand(1000, 8000));
      }
    }
    // The host bot (auto mode) checks answers: replaces about one in ten, approves the rest.
    if (s.review?.length) {
      const keys = s.review.map((i) => i.key);
      // Keys repeat between rounds ("m3:1"), so the tag includes the round.
      const tag = `r:${s.final ? "f" : (s.stage ?? s.round)?.n}:${keys.join(",")}`;
      if (!busy.has(tag)) {
        busy.add(tag);
        setTimeout(() => {
          const odd = keys.find(() => Math.random() < 0.1);
          if (odd) b.act({ type: "replace", key: odd });
          b.act({ type: "approve", keys: keys.filter((k) => k !== odd) });
        }, rand(1500, 3500));
      }
    }
    const r = s.round;
    if (!r) return;
    if (s.phase === "answer") {
      for (const q of r.mine) {
        const key = `a${r.n}-${q.id}`;
        if (q.answer !== null || busy.has(key)) continue;
        busy.add(key);
        const nth = r.mine.indexOf(q);
        // Now and then a bot freezes up and asks for help.
        const help = Math.random() < 0.15;
        setTimeout(() => b.act({ type: "answer", matchupId: q.id, text: help ? "" : pick(ANSWERS), help }), rand(3000, 12000) + nth * 4000);
      }
    }
    if (s.phase === "vote") {
      const m = r.matchups.find((x) => x.id === r.order[r.current]);
      const key = `v${r.n}-${m?.id}`;
      if (!m || m.mine !== null || m.myVote !== null || busy.has(key)) return;
      busy.add(key);
      // Bots lean toward the left answer so votes aren't always even.
      setTimeout(() => b.act({ type: "vote", side: Math.random() < 0.62 ? 0 : 1 }), rand(1500, 7000));
    }
  };
  if (b.state) b.onState(b.state);
}

process.on("SIGINT", () => {
  for (const b of bots) b.close();
  watcher.close();
  process.exit(0);
});
