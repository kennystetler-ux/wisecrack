// The phone controller: join a room, then play from here.
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./common/style.css";
import { useRoom, useWakeLock, type RoomConn } from "./common/net";
import { Logo, Sticker } from "./common/ui";
import { actingHost, contestants, isHost } from "../../shared/engine";
import { isRoomCode, type ClientAction } from "../../shared/protocol";
import { MIN_PLAYERS, NAME_MAX, SETTING_LIMITS, type GameView, type Settings } from "../../shared/types";

// ------------------------------------------------------------------ identity
// A seat (pid + token) per room lives in localStorage, so a phone that locks, reloads or
// loses its connection comes straight back to the same seat. A different phone can take
// a seat back by typing the same name (the server checks).

const KEY = "wisecrack";
/** How long a phone keeps trying to return to its last room after being closed. */
const RESUME_MS = 6 * 60 * 60 * 1000;

function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
type Seat = { pid: string; token: string };
function loadSeat(code: string): Seat {
  try {
    const s = JSON.parse(localStorage.getItem(`${KEY}:seat:${code}`) ?? "");
    if (s?.pid && s?.token) return s;
  } catch { /* new seat */ }
  const seat = { pid: randomId(), token: randomId() };
  localStorage.setItem(`${KEY}:seat:${code}`, JSON.stringify(seat));
  return seat;
}
const saveSeat = (code: string, seat: Seat) => localStorage.setItem(`${KEY}:seat:${code}`, JSON.stringify(seat));
const forgetSeat = (code: string) => localStorage.removeItem(`${KEY}:seat:${code}`);

function loadCurrent(): string | null {
  try {
    const c = JSON.parse(localStorage.getItem(`${KEY}:current`) ?? "");
    if (c && isRoomCode(c.code) && Date.now() - c.at < RESUME_MS) return c.code;
  } catch { /* none */ }
  return null;
}
const saveCurrent = (code: string | null) =>
  code ? localStorage.setItem(`${KEY}:current`, JSON.stringify({ code, at: Date.now() })) : localStorage.removeItem(`${KEY}:current`);

// ------------------------------------------------------------------ app

function PhoneApp() {
  const fromUrl = new URLSearchParams(location.search).get("code")?.toUpperCase() ?? "";
  const [code, setCode] = useState<string | null>(() => {
    const cur = loadCurrent();
    return cur && (!fromUrl || fromUrl === cur) ? cur : null;
  });
  const [name, setName] = useState(() => localStorage.getItem(`${KEY}:name`) ?? "");

  if (!code) {
    return (
      <JoinScreen
        initialCode={fromUrl}
        initialName={name}
        onJoin={(c, n) => {
          localStorage.setItem(`${KEY}:name`, n);
          setName(n);
          saveCurrent(c);
          if (fromUrl) history.replaceState(null, "", "/");
          setCode(c);
        }}
      />
    );
  }
  return <InRoom key={code} code={code} name={name} onLeave={() => { saveCurrent(null); setCode(null); }} />;
}

function JoinScreen({ initialCode, initialName, onJoin }: { initialCode: string; initialName: string; onJoin: (code: string, name: string) => void }) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  const [teamMode, setTeamMode] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Once the code is complete, check it, and learn whether names are team names.
  useEffect(() => {
    if (!isRoomCode(code)) return;
    let gone = false;
    fetch(`/api/rooms/${code}`).then((r) => r.json() as Promise<{ exists: boolean; teamMode?: boolean }>).then((info: { exists: boolean; teamMode?: boolean }) => {
      if (gone) return;
      setTeamMode(!!info.teamMode);
      setErr(info.exists ? null : "No room with that code. Check the TV.");
    }).catch(() => {});
    return () => { gone = true; };
  }, [code]);

  const submit = async () => {
    const c = code.trim().toUpperCase();
    const n = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    if (!isRoomCode(c)) return setErr("Room codes are 4 letters, like on the TV.");
    if (!n) return setErr(teamMode ? "Type your team's name." : "Type your name.");
    setBusy(true);
    setErr(null);
    try {
      const info = (await (await fetch(`/api/rooms/${c}`)).json()) as { exists: boolean };
      if (!info.exists) throw new Error("No room with that code. Check the TV.");
      onJoin(c, n);
    } catch (e) {
      setErr((e as Error).message === "Failed to fetch" ? "Can't reach the game. Check your Wi-Fi." : (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="phone">
      <div className="center" style={{ margin: "34px 0 30px" }}>
        <Logo size={56} />
      </div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field">ROOM CODE
          <input className="code" maxLength={4} value={code} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
            inputMode="text" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </label>
        <label className="field">{teamMode ? "TEAM NAME" : "YOUR NAME"}
          <input maxLength={NAME_MAX} value={name} autoComplete="off" autoCorrect="off" spellCheck={false}
            placeholder={teamMode ? "Grandma & Lily" : ""} onChange={(e) => setName(e.target.value)} />
        </label>
        {err && <div className="error-text">{err}</div>}
        <button className="btn go" type="submit" disabled={busy}>{busy ? "JOINING..." : "JOIN"}</button>
      </form>
    </div>
  );
}

function InRoom({ code, name, onLeave }: { code: string; name: string; onLeave: () => void }) {
  const [seat, setSeat] = useState(() => loadSeat(code));
  const params = useMemo(() => ({ role: "player", pid: seat.pid, token: seat.token }), [seat]);
  const room = useRoom(code, params);
  const sentJoin = useRef(false);
  useWakeLock(true);

  // Rejoined by name from this phone: the server handed us an existing seat. Keep our
  // token, take its id, and reconnect as it.
  useEffect(() => {
    if (room.movedTo && room.movedTo !== seat.pid) {
      const next = { pid: room.movedTo, token: seat.token };
      saveSeat(code, next);
      setSeat(next);
    }
  }, [room.movedTo, seat, code]);

  // Join once connected, unless this seat is already in the game (a rejoin).
  useEffect(() => {
    if (room.status !== "open") {
      sentJoin.current = false;
      return;
    }
    if (room.state && !sentJoin.current) {
      sentJoin.current = true;
      if (!room.state.players[seat.pid]) room.send({ t: "join", name });
    }
  }, [room.status, room.state, room, seat.pid, name]);

  // Keep "resume this room" fresh while playing.
  useEffect(() => { if (room.state) saveCurrent(code); }, [room.state, code]);

  useEffect(() => {
    if (!room.error) return;
    const t = setTimeout(room.clearError, 3500);
    return () => clearTimeout(t);
  }, [room.error, room.clearError]);

  if (room.status === "gone") {
    return (
      <div className="phone">
        <div className="center" style={{ margin: "34px 0 30px" }}><Logo size={44} /></div>
        <div className="card stack center">
          <div style={{ fontSize: 24 }}>{room.fatal ?? "This game has ended."}</div>
          <button className="btn" onClick={() => { forgetSeat(code); onLeave(); }}>JOIN A GAME</button>
        </div>
      </div>
    );
  }

  const s = room.state;
  const me = s && room.you ? s.players[room.you] : null;
  const act = (action: ClientAction) => room.send({ t: "act", action });

  return (
    <div className="phone">
      {room.status !== "open" && s && <div className="conn-bar">Reconnecting...</div>}
      <div className="phone-head">
        <Logo size={30} />
        {me && <Sticker name={me.name} color={me.color} className="me" />}
      </div>
      {!s || !me ? (
        <JoinNameRetry room={room} code={code} onLeave={onLeave} />
      ) : s.phase === "lobby" ? (
        <Lobby s={s} me={me.id} act={act} />
      ) : null}
      {room.error && <div className="toast" onClick={room.clearError}>{room.error}</div>}
    </div>
  );
}

/** Shown while joining, or when the name was refused: change it and try again. */
function JoinNameRetry({ room, code, onLeave }: { room: RoomConn; code: string; onLeave: () => void }) {
  const [name, setName] = useState("");
  const [refused, setRefused] = useState(false);
  useEffect(() => { if (room.error) setRefused(true); }, [room.error]);
  if (!room.state || !refused) {
    return <div className="card center waiting">Joining room {code}...</div>;
  }
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { localStorage.setItem(`${KEY}:name`, name.trim()); room.send({ t: "join", name }); } }}>
      <label className="field">TRY ANOTHER NAME
        <input maxLength={NAME_MAX} value={name} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="btn go" type="submit">JOIN</button>
      <button className="btn quiet" type="button" onClick={onLeave}>DIFFERENT ROOM</button>
    </form>
  );
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, me, act }: { s: GameView; me: string; act: (a: ClientAction) => void }) {
  const host = actingHost(s);
  const amHost = isHost(s, me);
  const meP = s.players[me];
  const ready = contestants(s).length;

  if (!amHost) {
    return (
      <div className="card you-card stack">
        <div className="big">{meP.audience ? "You're in the audience!" : "You're in!"}</div>
        <div className="waiting">
          {meP.audience ? "You'll vote this game and play the next one." : host ? `Waiting for ${s.players[host].name} to start.` : "Waiting for the host."}
        </div>
      </div>
    );
  }
  const need = Math.max(0, MIN_PLAYERS - ready);
  return (
    <div className="stack">
      <div className="card stack center">
        <div className="big" style={{ fontFamily: "var(--display)", fontSize: 30 }}>You're the host</div>
        <button className="btn go" disabled={need > 0} onClick={() => act({ type: "start" })}>
          {need > 0 ? `NEED ${need} MORE` : "START"}
        </button>
      </div>
      <SettingsCard s={s} act={act} />
      <PeopleCard s={s} me={me} act={act} />
    </div>
  );
}

function SettingsCard({ s, act }: { s: GameView; act: (a: ClientAction) => void }) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Settings>) => act({ type: "settings", patch });
  const st = s.settings;
  return (
    <div className="card">
      <button className="section-btn" onClick={() => setOpen(!open)}>
        <span>Settings</span><span>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <Stepper label="Answer time" value={st.answerSecs} step={15} limits={SETTING_LIMITS.answerSecs} unit="s" onChange={(v) => set({ answerSecs: v })} />
          <Stepper label="Vote time" value={st.voteSecs} step={5} limits={SETTING_LIMITS.voteSecs} unit="s" onChange={(v) => set({ voteSecs: v })} />
          <Seg label="Prompts" value={st.tier} options={[["all", "All ages"], ["10+", "+ 10 & up"]]} onChange={(v) => set({ tier: v })} />
          <Seg label="Approve answers" value={st.approval} options={[[true, "On"], [false, "Off"]]} onChange={(v) => set({ approval: v })} />
          <Seg label="Team mode" value={st.teamMode} options={[[true, "On"], [false, "Off"]]} onChange={(v) => set({ teamMode: v })} />
          <Stepper label="TV matchups (13+ players)" value={st.maxMatchups} step={1} limits={SETTING_LIMITS.maxMatchups} onChange={(v) => set({ maxMatchups: v })} />
        </div>
      )}
    </div>
  );
}

function Stepper({ label, value, step, limits, unit = "", onChange }: {
  label: string; value: number; step: number; limits: readonly [number, number]; unit?: string; onChange: (v: number) => void;
}) {
  return (
    <div className="setting">
      <span className="name">{label}</span>
      <span className="stepper">
        <button aria-label={`less ${label}`} disabled={value <= limits[0]} onClick={() => onChange(Math.max(limits[0], value - step))}>−</button>
        <span className="val">{value}{unit}</span>
        <button aria-label={`more ${label}`} disabled={value >= limits[1]} onClick={() => onChange(Math.min(limits[1], value + step))}>+</button>
      </span>
    </div>
  );
}

function Seg<T extends string | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="setting">
      <span className="name">{label}</span>
      <span className="seg">
        {options.map(([v, text]) => (
          <button key={String(v)} className={v === value ? "on" : ""} onClick={() => onChange(v)}>{text}</button>
        ))}
      </span>
    </div>
  );
}

function PeopleCard({ s, me, act }: { s: GameView; me: string; act: (a: ClientAction) => void }) {
  const [open, setOpen] = useState(false);
  const people = Object.values(s.players).sort((a, b) => a.joinedAt - b.joinedAt);
  return (
    <div className="card">
      <button className="section-btn" onClick={() => setOpen(!open)}>
        <span>Players ({people.length})</span><span>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="people" style={{ marginTop: 10 }}>
          {people.map((p) => (
            <span key={p.id} className={`sticker${p.connected ? "" : " offline"}`} style={{ background: p.color }}>
              {p.name}
              {p.id !== me && (
                <button className="x" aria-label={`Remove ${p.name}`} onClick={() => { if (confirm(`Remove ${p.name}?`)) act({ type: "kick", targetId: p.id }); }}>✕</button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<PhoneApp />);
