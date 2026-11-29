// Usage: node scripts/check-rooms.mjs [baseUrl]   (needs the dev server running)
const HTTP = process.argv[2] ?? "http://127.0.0.1:8787";
const BASE = HTTP.replace(/^http/, "ws") + "/ws/";
const code = (await (await fetch(`${HTTP}/api/rooms`, { method: "POST" })).json()).code;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function sock(params) {
  const ws = new WebSocket(`${BASE}${code}?${new URLSearchParams(params)}`);
  const c = { ws, msgs: [], closeCode: null };
  ws.onmessage = (e) => { if (e.data === "pong") return; const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "closed") ws.close(1000, "done"); };
  ws.onclose = (e) => { c.closeCode = e.code; };
  c.ready = new Promise((r) => ws.addEventListener("open", r, { once: true }));
  c.send = (m) => ws.send(JSON.stringify(m));
  c.last = (t) => [...c.msgs].reverse().find((m) => m.t === t);
  return c;
}
const ok = (cond, label) => console.log(cond ? "PASS" : "FAIL", label);
const host = sock({ role: "player", pid: "hostseat01", token: "hosttoken01" }); await host.ready;
host.send({ t: "join", name: "Mom" }); await sleep(200);
const rita = sock({ role: "player", pid: "ritaseat01", token: "ritatoken01" }); await rita.ready;
rita.send({ t: "join", name: "Rita" }); await sleep(200);
ok(host.last("state").state.hostId === "hostseat01", "first to join is host");

// Same name from another phone while Rita is online in the lobby: refused.
const copy = sock({ role: "player", pid: "copyseat01", token: "copytoken01" }); await copy.ready;
copy.send({ t: "join", name: "  rita " }); await sleep(200);
ok(/already called Rita/.test(copy.last("error")?.message ?? ""), "lobby: same name refused while that seat is online");

// Rita's phone dies; a new phone types "Rita": it gets her seat.
rita.ws.close(); await sleep(300);
const rita2 = sock({ role: "player", pid: "newseat001", token: "newtoken001" }); await rita2.ready;
rita2.send({ t: "join", name: "RITA" }); await sleep(200);
ok(rita2.last("seat")?.pid === "ritaseat01", "rejoin by name hands over the offline seat");
rita2.ws.close();
const rita3 = sock({ role: "player", pid: "ritaseat01", token: "newtoken001" }); await rita3.ready; await sleep(200);
const st = rita3.last("state");
ok(st.you === "ritaseat01" && st.state.players.ritaseat01.connected && Object.keys(st.state.players).length === 2, "new phone reconnects as Rita; no duplicate");
// The old token no longer works for that seat.
const old = sock({ role: "player", pid: "ritaseat01", token: "ritatoken01" }); await old.ready; await sleep(400);
ok(/another phone/.test(old.last("closed")?.reason ?? "") && old.closeCode !== null, "old phone token is refused and stops");

// Host removes Rita: her phone is told and stops.
host.send({ t: "act", action: { type: "kick", targetId: "ritaseat01" } }); await sleep(400);
console.log(JSON.stringify(rita3.msgs.map(m=>m.t)), rita3.closeCode, rita3.ws.readyState);
await sleep(300);
ok(rita3.last("closed")?.reason?.includes("took you out") && rita3.closeCode !== null, "removed player is told and closes cleanly");
ok(!host.last("state").state.players.ritaseat01, "removed player is gone from the room");

// Missing room.
const gone = new WebSocket(`${BASE}ZZZZ?role=tv`); let gc = null; let gm = null;
gone.onmessage = (e) => { gm = JSON.parse(e.data); }; gone.onclose = (e) => { gc = e.code; }; await sleep(600);
ok(gc === 4004 && gm?.t === "closed", "missing room: closed message + 4004");
process.exit(0);
