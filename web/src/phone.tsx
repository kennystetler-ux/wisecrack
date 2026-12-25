// The phone controller: join a room, then play from here.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./common/style.css";
import { ask, secondsLeft, useRoom, useTicker, useWakeLock, type RoomConn } from "./common/net";
import { Safety } from "./common/Safety";
import { recall, remember } from "./common/store";
import { Chick, Egg, type Mood } from "./common/egg";
import { CountUp, Logo, PromptText, ordinal, ranked } from "./common/ui";
import { actingHost, contestants, isHost } from "../../shared/engine";
import { isRoomCode, type ClientAction } from "../../shared/protocol";
import { ANSWER_MAX, FINAL_ANSWER_MAX, MIN_PLAYERS, NAME_MAX, SETTING_LIMITS, STAGE_MAX, STAGE_MIN, STAGE_PROMPTS, type GameView, type MatchupView, type Player, type Settings } from "../../shared/types";

// ------------------------------------------------------------------ identity
// A seat (pid + token) per room lives in localStorage, so a phone that locks, reloads or
// loses its connection comes straight back to the same seat. A different phone can take
// a seat back by typing the same name (the server checks).

const KEY = "wisecrack";
/**
 * The stage players' link (/stageplayers): the host sends this only to the people who
 * might play. Joining here always asks for a name and puts you on the host's pick list.
 */
const PLAYER_LINK = location.pathname.replace(/\/+$/, "") === "/stageplayers";
/** How long a phone keeps trying to return to its last room after being closed. */
const RESUME_MS = 6 * 60 * 60 * 1000;

function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
type Seat = { pid: string; token: string };
function loadSeat(code: string): Seat {
  try {
    const s = JSON.parse(recall(`${KEY}:seat:${code}`) ?? "");
    if (s?.pid && s?.token) return s;
  } catch { /* new seat */ }
  const seat = { pid: randomId(), token: randomId() };
  saveSeat(code, seat);
  return seat;
}
const saveSeat = (code: string, seat: Seat) => remember(`${KEY}:seat:${code}`, JSON.stringify(seat));
const forgetSeat = (code: string) => remember(`${KEY}:seat:${code}`, null);

function loadCurrent(): string | null {
  try {
    const c = JSON.parse(recall(`${KEY}:current`) ?? "");
    if (c && isRoomCode(c.code) && Date.now() - c.at < RESUME_MS) return c.code;
  } catch { /* none */ }
  return null;
}
const saveCurrent = (code: string | null) =>
  remember(`${KEY}:current`, code && JSON.stringify({ code, at: Date.now() }));

// ------------------------------------------------------------------ app

function PhoneApp() {
  const fromUrl = new URLSearchParams(location.search).get("code")?.toUpperCase() ?? "";
  const [code, setCode] = useState<string | null>(() => {
    const cur = loadCurrent();
    return cur && (!fromUrl || fromUrl === cur) ? cur : null;
  });
  const [name, setName] = useState(() => recall(`${KEY}:name`) ?? "");

  if (!code) {
    return (
      <JoinScreen
        initialCode={fromUrl}
        initialName={name}
        onJoin={(c, n) => {
          // A stage-show audience joins with no name; keep the remembered one for next time.
          if (n) remember(`${KEY}:name`, n);
          setName(n);
          saveCurrent(c);
          if (fromUrl) history.replaceState(null, "", location.pathname);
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
  /** A stage show's audience joins with one tap: no name. */
  const [quick, setQuick] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Once the code is complete, check it, and learn whether names are team names.
  useEffect(() => {
    if (!isRoomCode(code)) return;
    let gone = false;
    ask<{ exists: boolean; teamMode?: boolean; quickJoin?: boolean }>(`/api/rooms/${code}`).then((info) => {
      if (gone) return;
      setTeamMode(!!info.teamMode);
      setQuick(!!info.quickJoin && !PLAYER_LINK);
      setErr(info.exists ? null : "No room with that code. Check the TV.");
    }).catch(() => {});
    return () => { gone = true; };
  }, [code]);

  const submit = async () => {
    const c = code.trim().toUpperCase();
    const n = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    if (!isRoomCode(c)) return setErr("Room codes are 4 letters, like on the TV.");
    if (!n && !quick) return setErr(teamMode ? "Type your team's name." : "Type your name.");
    setBusy(true);
    setErr(null);
    try {
      const info = await ask<{ exists: boolean }>(`/api/rooms/${c}`);
      if (!info.exists) throw new Error("No room with that code. Check the TV.");
      onJoin(c, quick ? "" : n);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="phone">
      <div className="phone-hero">
        <Chick mood={busy ? "cheer" : "idle"} />
        <Logo size={56} />
        {PLAYER_LINK && <div className="player-pill">Player sign-up</div>}
      </div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field">Room code
          <input className="code" maxLength={4} value={code} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
            inputMode="text" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
        </label>
        {!quick && <label className="field">{teamMode ? "Team name" : "Your name"}
          <input maxLength={NAME_MAX} value={name} autoComplete="off" autoCorrect="off" spellCheck={false}
            placeholder={teamMode ? "Grandma & Lily" : ""} onChange={(e) => setName(e.target.value)} />
        </label>}
        {err && <div className="error-text">{err}</div>}
        <button className="btn go" type="submit" disabled={busy}>{busy ? "Joining..." : "Join"}</button>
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
      const me = room.state.players[seat.pid];
      if (!me) room.send({ t: "join", name, player: PLAYER_LINK });
      // Already in the audience on this phone, now opening the players' link: sign up.
      else if (PLAYER_LINK && me.audience && !me.volunteer && name) room.send({ t: "join", name, player: true });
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
        <div className="phone-hero"><Chick mood="wait" /><Logo size={44} /></div>
        <div className="card stack center">
          <div style={{ fontSize: 24 }}>{room.fatal ?? "This game has ended."}</div>
          <button className="btn" onClick={() => { forgetSeat(code); onLeave(); }}>Join a game</button>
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
        {me && !me.anon && <span className="me-chip"><Egg id={me.id} color={me.color} /><span>{me.name}</span></span>}
      </div>
      {!s || !me ? (
        <JoinNameRetry room={room} code={code} onLeave={onLeave} />
      ) : (
        <Me.Provider value={me}>
          {s.phase === "lobby" ? <Lobby s={s} me={me.id} act={act} /> : <Play s={s} me={me.id} act={act} now={room.now} />}
        </Me.Provider>
      )}
      {room.error && <div className="toast" onClick={room.clearError}>{room.error}</div>}
    </div>
  );
}

const Me = createContext<Player | null>(null);

/** This player's own egg, the same one the TV shows. Tap it and it jumps. */
function MyEgg({ mood = "idle", small = false, crown = false }: { mood?: Mood; small?: boolean; crown?: boolean }) {
  const me = useContext(Me);
  const [pokes, setPokes] = useState(0);
  if (!me) return null;
  return (
    <button type="button" className={`my-egg${small ? " small" : ""}`} aria-label="Your egg" onClick={() => setPokes(pokes + 1)}>
      {/* A new key restarts the jump on every tap. */}
      <span key={pokes} className={pokes ? "poked" : ""}><Egg id={me.id} color={me.color} mood={mood} crown={crown} /></span>
    </button>
  );
}

/** Shown while joining, or when the name was refused: change it and try again. */
function JoinNameRetry({ room, code, onLeave }: { room: RoomConn; code: string; onLeave: () => void }) {
  const [name, setName] = useState("");
  const [refused, setRefused] = useState(false);
  useEffect(() => { if (room.error) setRefused(true); }, [room.error]);
  if (!room.state || !refused) {
    return (
      <div className="card center waiting">
        {room.status === "closed" ? "Can't reach the game. Still trying..." : `Joining room ${code}...`}
        {room.status === "closed" && <button className="link-btn" type="button" onClick={onLeave}>Different room</button>}
      </div>
    );
  }
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { remember(`${KEY}:name`, name.trim()); room.send({ t: "join", name, player: PLAYER_LINK }); } }}>
      <label className="field">Try another name
        <input maxLength={NAME_MAX} value={name} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="btn go" type="submit">Join</button>
      <button className="btn quiet" type="button" onClick={onLeave}>Different room</button>
    </form>
  );
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, me, act }: { s: GameView; me: string; act: (a: ClientAction) => void }) {
  if (s.settings.mode === "stage") return <StageLobby s={s} me={me} act={act} />;
  const host = actingHost(s);
  const amHost = isHost(s, me);
  const meP = s.players[me];
  const ready = contestants(s).length;

  if (!amHost) {
    return (
      <div className="card you-card stack">
        <MyEgg />
        <div className="big">{meP.audience ? "You're in the audience!" : "You're in!"}</div>
        <div className="waiting">
          {meP.audience ? "You'll vote on everyone's answers." : host ? `Waiting for ${s.players[host].name} to start.` : "Waiting for the host."}
        </div>
      </div>
    );
  }
  const need = Math.max(0, MIN_PLAYERS - ready);
  return (
    <div className="stack">
      <div className="card stack center">
        <MyEgg small />
        <div className="big">You're the host</div>
        <button className="btn go" disabled={need > 0} onClick={() => act({ type: "start" })}>
          {need > 0 ? `Need ${need} more` : "Start"}
        </button>
      </div>
      <SettingsCard s={s} act={act} />
      <PeopleCard s={s} me={me} act={act} />
    </div>
  );
}

/** A player in a list: their egg and name. */
const Who = ({ p }: { p: Player }) => (
  <span className={`who${p.connected ? "" : " offline"}`}><Egg id={p.id} color={p.color} />{p.name}</span>
);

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
          <Seg label="Game" value={st.mode} options={[["party", "Living room"], ["stage", "Stage show"]]}
            onChange={(v) => { if (v === st.mode || confirm(v === "stage" ? "Switch to a stage show? Everyone moves to the audience, and you pick 2 to 4 players." : "Switch to a living-room game? Everyone with a name plays.")) set({ mode: v }); }} />
          <Seg label="Rounds before the final" value={st.rounds} options={[[1, "1"], [2, "2"], [3, "3"]]} onChange={(v) => set({ rounds: v })} />
          <Seg label={st.mode === "stage" ? "Prompts per round" : "Prompts each per round"} value={st.laps}
            options={[1, 2, 3].map((n) => [n, String(n * (st.mode === "stage" ? STAGE_PROMPTS : 2))] as [number, string])} onChange={(v) => set({ laps: v })} />
          {/* The time covers all of a round's prompts, so it grows with them. */}
          <Stepper label="Answer time" value={st.answerSecs} step={15} limits={SETTING_LIMITS.answerSecs}
            show={(v) => clockText(Math.round(v * st.laps * (st.mode === "stage" ? 1.5 : 1)))} onChange={(v) => set({ answerSecs: v })} />
          <Stepper label="Vote time" value={st.voteSecs} step={5} limits={SETTING_LIMITS.voteSecs} unit="s" onChange={(v) => set({ voteSecs: v })} />
          <Seg label="Ages" value={st.tier} options={[["all", "All ages"], ["10+", "+ 10 & up"]]} onChange={(v) => set({ tier: v })} />
          <Seg label="Approve answers" value={st.approval} options={[[true, "On"], [false, "Off"]]} onChange={(v) => set({ approval: v })} />
          {st.mode === "party" && <Seg label="Team mode" value={st.teamMode} options={[[true, "On"], [false, "Off"]]} onChange={(v) => set({ teamMode: v })} />}
          {st.mode === "party" && <Stepper label="TV matchups (13+ players)" value={st.maxMatchups} step={1} limits={SETTING_LIMITS.maxMatchups} onChange={(v) => set({ maxMatchups: v })} />}
        </div>
      )}
    </div>
  );
}

/** 90 -> "90s"; 270 -> "4:30". */
const clockText = (secs: number) => (secs < 120 ? `${secs}s` : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`);

function Stepper({ label, value, step, limits, unit = "", show, onChange }: {
  label: string; value: number; step: number; limits: readonly [number, number]; unit?: string;
  show?: (v: number) => string; onChange: (v: number) => void;
}) {
  return (
    <div className="setting">
      <span className="name">{label}</span>
      <span className="stepper">
        <button aria-label={`less ${label}`} disabled={value <= limits[0]} onClick={() => onChange(Math.max(limits[0], value - step))}>−</button>
        <span className="val">{show ? show(value) : `${value}${unit}`}</span>
        <button aria-label={`more ${label}`} disabled={value >= limits[1]} onClick={() => onChange(Math.min(limits[1], value + step))}>+</button>
      </span>
    </div>
  );
}

function Seg<T extends string | boolean | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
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
  const playing = people.filter((p) => !p.audience);
  const watching = people.filter((p) => p.audience);
  const row = (p: (typeof people)[number]) => (
    <div key={p.id} className="person">
      <Who p={p} />
      <span className="spacer" />
      <button className="small-btn" onClick={() => act({ type: "setAudience", targetId: p.id, audience: !p.audience })}>{p.audience ? "Play" : "Watch"}</button>
      {p.id !== me && (
        <button className="x" aria-label={`Remove ${p.name}`} onClick={() => { if (confirm(`Remove ${p.name}?`)) act({ type: "kick", targetId: p.id }); }}>✕</button>
      )}
    </div>
  );
  return (
    <div className="card">
      <button className="section-btn" onClick={() => setOpen(!open)}>
        <span>{s.settings.teamMode ? "Teams" : "Players"} ({playing.length}){watching.length > 0 && ` + ${watching.length} watching`}</span><span>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="people" style={{ marginTop: 10 }}>
          {playing.map(row)}
          {watching.length > 0 && <div className="people-sub">Watching (they vote)</div>}
          {watching.map(row)}
        </div>
      )}
    </div>
  );
}


// ------------------------------------------------------------------ the game

type Act = (a: ClientAction) => void;

function Play({ s, me, act, now }: { s: GameView; me: string; act: Act; now: () => number }) {
  const amHost = isHost(s, me);
  const r = s.round;
  const cur = r ? r.matchups.find((m) => m.id === r.order[r.current]) ?? null : null;
  const hostId = actingHost(s);
  const host = hostId ? s.players[hostId] : null;
  return (
    <div className="stack">
      {s.phase === "answer" && <Answering s={s} me={me} act={act} now={now} />}
      {s.phase === "stageAnswer" && <StageAnswering s={s} me={me} act={act} now={now} />}
      {s.phase === "stageVote" && <StageVoting s={s} act={act} now={now} />}
      {s.phase === "stageReveal" && <StageResult s={s} />}
      {s.phase === "approving" && !amHost && <Note big="Checking answers..." small={host ? `${host.name} is reading them.` : undefined} />}
      {amHost && s.review.length > 0 && <ReviewList s={s} act={act} />}
      {amHost && s.phase === "approving" && s.review.length === 0 && <Note big="All checked!" />}
      {s.phase === "answersIn" && <Note big="Answers are in!" />}
      {s.phase === "vote" && cur && <Voting s={s} m={cur} act={act} now={now} />}
      {s.phase === "reveal" && cur && <Revealed s={s} m={cur} />}
      {s.phase === "scores" && <MyScore s={s} me={me} />}
      {s.phase === "finalAnswer" && <FinalAnswering s={s} me={me} act={act} now={now} />}
      {s.phase === "finalVote" && <FinalVoting s={s} act={act} now={now} />}
      {s.phase === "finalReveal" && <FinalResult s={s} />}
      {s.phase === "gameOver" && <MyScore s={s} me={me} final />}
      {amHost && <HostBar s={s} act={act} />}
    </div>
  );
}

function Note({ big, small, mood = "idle" }: { big: string; small?: string; mood?: Mood }) {
  return (
    <div className="card center stack pop-soft">
      <MyEgg mood={mood} />
      <div className="big-line">{big}</div>
      {small && <div className="waiting">{small}</div>}
    </div>
  );
}

function Clock({ s, now }: { s: GameView; now: () => number }) {
  useTicker(s.deadline !== null, 250);
  const left = Math.ceil(secondsLeft(now(), s.deadline, null));
  return <span className={`clock${left <= 10 ? " low" : ""}`}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}

function Answering({ s, me, act, now }: { s: GameView; me: string; act: Act; now: () => number }) {
  const r = s.round!;
  return (
    <AnswerForm s={s} me={me} now={now} mine={r.mine} done={r.done.length}
      send={(id, text, help) => act({ type: "answer", matchupId: id, text, help })} />
  );
}

function StageAnswering({ s, me, act, now }: { s: GameView; me: string; act: Act; now: () => number }) {
  const st = s.stage!;
  if (s.players[me]?.audience) return <Note big="The players are writing..." small="You'll vote on their answers in a moment." />;
  return (
    <AnswerForm s={s} me={me} now={now} mine={st.mine} done={st.done.length}
      send={(id, text, help) => act({ type: "stageAnswer", promptId: id, text, help })} />
  );
}

/** One prompt at a time: type an answer, or ask for help. */
function AnswerForm({ s, me, now, mine, done, send }: {
  s: GameView; me: string; now: () => number; mine: { id: number; prompt: string; answer: string | null }[]; done: number;
  send: (id: number, text: string, help?: boolean) => void;
}) {
  const [text, setText] = useState("");
  const next = mine.find((q) => q.answer === null);
  const idx = next ? mine.indexOf(next) : -1;
  // A fresh box for each prompt.
  useEffect(() => setText(""), [next?.id]);

  if (s.players[me].audience) return <Note big="Answers are being written" small="You'll vote on them in a moment." />;
  if (!next) {
    const waiting = contestants(s).length - done;
    return <Note mood="happy" big="All done!" small={waiting > 0 ? `Waiting on ${waiting} more ${noun(s, waiting)}.` : undefined} />;
  }
  const submit = () => {
    if (!text.trim()) return;
    send(next.id, text);
  };
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="prompt-top">
        <span className="pill">{idx + 1} of {mine.length}</span>
        <Clock s={s} now={now} />
      </div>
      <div className="prompt-text"><PromptText text={next.prompt} /></div>
      <textarea className="answer-box" rows={2} maxLength={ANSWER_MAX} value={text} autoFocus
        autoComplete="off" autoCorrect="on" spellCheck
        onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
      <div className="char-count">{ANSWER_MAX - text.length}</div>
      <button className="btn go" type="submit" disabled={!text.trim()}>Send</button>
      <button className="btn help-btn" type="button" onClick={() => send(next.id, "", true)}>
        Help me! <small>half points</small>
      </button>
    </form>
  );
}

function Voting({ s, m, act, now }: { s: GameView; m: MatchupView; act: Act; now: () => number }) {
  const [a, b] = m.answers ?? [null, null];
  if (m.mine !== null) return <Note mood="happy" big="That's yours up there!" small="Everyone else is voting." />;
  if (m.myVote !== null) {
    return (
      <div className="card stack center pop-soft">
        <MyEgg mood="happy" />
        <div className="big-line">Voted!</div>
        <div className="picked">{m.answers?.[m.myVote]}</div>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="card stack">
        <div className="prompt-top"><span className="pill">Pick the funnier one</span><Clock s={s} now={now} /></div>
        <div className="prompt-text small"><PromptText text={m.prompt} /></div>
      </div>
      <button className="btn answer-btn" onClick={() => act({ type: "vote", side: 0 })}>{a}</button>
      <button className="btn answer-btn alt" onClick={() => act({ type: "vote", side: 1 })}>{b}</button>
    </div>
  );
}

function Revealed({ s, m }: { s: GameView; m: MatchupView }) {
  const res = m.result;
  if (!res) return null;
  if (m.mine !== null) {
    const pts = res.points[m.mine];
    const won = pts > res.points[1 - m.mine];
    return (
      <div className="card stack center pop-soft">
        <MyEgg mood={won ? "win" : pts === res.points[1 - m.mine] ? "happy" : "sad"} />
        <div className="big-line">{res.sweep === m.mine ? "Clean sweep!" : won ? "You won it!" : pts === res.points[1 - m.mine] ? "A tie!" : "So close!"}</div>
        <div className="points">+<CountUp to={pts} wait={1.4} /></div>
        {m.help?.[m.mine] && <div className="waiting">Help me! answers earn half.</div>}
      </div>
    );
  }
  if (m.myVote !== null) {
    const winner = res.points[0] === res.points[1] ? null : res.points[0] > res.points[1] ? 0 : 1;
    return <Note mood={winner === m.myVote ? "win" : winner === null ? "happy" : "sad"} big={winner === null ? "It's a tie!" : winner === m.myVote ? "Your pick won!" : "Your pick lost!"} />;
  }
  return <Note big="Watch the TV!" />;
}

function MyScore({ s, me, final = false }: { s: GameView; me: string; final?: boolean }) {
  const list = ranked(contestants(s));
  const mine = list.find((p) => p.id === me);
  const gained = final ? 0 : (s.stage ?? s.round)?.gained[me] ?? 0;
  if (!mine) return <Note big={final ? "Game over!" : "Scores are up!"} small="You'll play next game." />;
  return (
    <div className="card stack center pop-soft">
      <MyEgg mood={mine.place === 1 ? "win" : "happy"} crown={mine.place === 1} />
      <div className="waiting">{final ? "You finished" : "You're in"}</div>
      <div className="big-line">{final && mine.place === 1 ? "1st place! You win!" : `${ordinal(mine.place)} place`}</div>
      <div className="points"><CountUp from={mine.score - gained} to={mine.score} wait={0.9} /></div>
      {gained > 0 && <div className="waiting">+{gained.toLocaleString()} this round</div>}
    </div>
  );
}

function FinalAnswering({ s, me, act, now }: { s: GameView; me: string; act: Act; now: () => number }) {
  const f = s.final!;
  const [texts, setTexts] = useState<string[]>(() => Array.from({ length: f.count }, () => ""));
  if (s.players[me].audience) return <Note big="Final round!" small="Everyone's writing. You'll vote in a moment." />;
  if (f.mine) {
    const waiting = contestants(s).length - f.done.length;
    return <Note mood="happy" big="All done!" small={waiting > 0 ? `Waiting on ${waiting} more ${noun(s, waiting)}.` : undefined} />;
  }
  const ready = texts.every((t) => t.trim());
  const submit = () => { if (ready) act({ type: "finalAnswer", answers: texts }); };
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="prompt-top"><span className="pill">Final round</span><Clock s={s} now={now} /></div>
      <div className="prompt-text"><PromptText text={f.prompt} /></div>
      {texts.map((t, i) => (
        <label key={i} className="final-field">
          {texts.length > 1 && <span className="num">{i + 1}</span>}
          <input value={t} maxLength={texts.length > 1 ? FINAL_ANSWER_MAX : ANSWER_MAX} autoComplete="off" autoFocus={i === 0}
            onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))} />
        </label>
      ))}
      <button className="btn go" type="submit" disabled={!ready}>Send</button>
      <button className="btn help-btn" type="button" onClick={() => act({ type: "finalAnswer", answers: texts, help: true })}>
        Help me! <small>{texts.length > 1 && texts.some((t) => t.trim()) ? "fills the blanks, half points" : "half points"}</small>
      </button>
    </form>
  );
}

function FinalVoting({ s, act, now }: { s: GameView; act: Act; now: () => number }) {
  const f = s.final!;
  const [picked, setPicked] = useState<number[]>([]);
  const want = f.myVoteCount;
  if (want === 0) return <Note big="Everyone's voting!" small="Watch the TV." />;
  if (f.myVotes) return <Note mood="happy" big="Votes in!" small="Watch the TV for the results." />;
  const toggle = (k: number) =>
    setPicked(picked.includes(k) ? picked.filter((x) => x !== k) : picked.length < want ? [...picked, k] : picked);
  return (
    <div className="stack">
      <div className="card stack">
        <div className="prompt-top"><span className="pill">{want === 1 ? "Pick your favorite" : `Pick your ${want} favorites`}</span><Clock s={s} now={now} /></div>
        <div className="prompt-text small"><PromptText text={f.prompt} /></div>
      </div>
      {f.entries.map((e) => (
        <button key={e.key} disabled={e.mine} onClick={() => toggle(e.key)}
          className={`entry-btn${picked.includes(e.key) ? " on" : ""}${e.mine ? " mine" : ""}`}>
          {e.mine && <span className="tag">Yours</span>}
          <span className="entry-line">{e.text}</span>
          {picked.includes(e.key) && <span className="vote-mark">✓</span>}
        </button>
      ))}
      <div className="sticky-send">
        <button className="btn go" disabled={picked.length !== want} onClick={() => act({ type: "finalVote", keys: picked })}>
          {picked.length === want ? (want === 1 ? "Send vote" : "Send votes") : want === 1 ? "Pick one" : `Pick ${want - picked.length} more`}
        </button>
      </div>
    </div>
  );
}

/** Your answers in the final: votes for each, and your total. */
function FinalResult({ s }: { s: GameView }) {
  const f = s.final!;
  const mine = f.entries.filter((e) => e.mine);
  if (!mine.length) return <Note big="Watch the TV!" />;
  const votes = mine.reduce((n, e) => n + (e.votes ?? 0), 0);
  const points = mine.reduce((n, e) => n + (e.points ?? 0), 0);
  return (
    <div className="card stack center pop-soft">
      <MyEgg mood={votes > 0 ? "win" : "sad"} />
      <div className="big-line">{votes === 1 ? "1 vote" : `${votes} votes`}</div>
      <div className="points">+<CountUp to={points} wait={1.3} /></div>
      {mine.length > 1 && (
        <div className="my-final">
          {mine.map((e) => <div key={e.key}><span>{e.text}</span><b>{e.votes}</b></div>)}
        </div>
      )}
    </div>
  );
}

/** The host's list of answers to check: swap any that aren't OK, then approve the rest. */
function ReviewList({ s, act }: { s: GameView; act: Act }) {
  const items = s.review;
  return (
    <div className="card stack review">
      <div className="prompt-top">
        <span className="pill">Check answers</span>
        <span className="review-count">{items.length} waiting</span>
      </div>
      {items.map((it) => (
        <div key={it.key} className="review-item">
          <div className="review-prompt"><PromptText text={it.prompt} /></div>
          {it.lines.map((line, i) => (
            <div key={i} className="review-line">
              <span>{line}</span>
              <button className="small-btn" onClick={() => act({ type: "replace", key: it.key, ...(it.lines.length > 1 ? { line: i } : {}) })}>Replace</button>
            </div>
          ))}
          <div className="review-by">{s.players[it.author]?.name ?? ""}</div>
        </div>
      ))}
      <button className="btn go" onClick={() => act({ type: "approve", keys: items.map((i) => i.key) })}>
        {items.length === 1 ? "Looks good" : `All ${items.length} look good`}
      </button>
    </div>
  );
}

const noun = (s: GameView, n: number) => (s.settings.teamMode ? (n === 1 ? "team" : "teams") : n === 1 ? "player" : "players");

/** The host's controls during the game: move on, or end it. */
function HostBar({ s, act }: { s: GameView; act: Act }) {
  const next =
    s.phase === "answer" || s.phase === "finalAnswer" || s.phase === "stageAnswer" ? "End answering now" :
    s.phase === "vote" || s.phase === "finalVote" || s.phase === "stageVote" ? "Close voting now" :
    s.phase === "reveal" || s.phase === "finalReveal" || s.phase === "stageReveal" ? "Next" :
    s.phase === "scores" ? (((s.stage ?? s.round)?.n ?? 0) < s.settings.rounds ? `Start round ${((s.stage ?? s.round)?.n ?? 0) + 1}` : "On to the final") :
    s.phase === "gameOver" ? "Play again" : null;
  const confirmFirst = ["answer", "vote", "finalAnswer", "finalVote", "stageAnswer", "stageVote"].includes(s.phase);
  return (
    <div className="host-bar" style={{ marginTop: confirmFirst ? 60 : 26 }}>
      {next && !confirmFirst && <button className="btn go" onClick={() => act({ type: "next" })}>{next}</button>}
      {next && confirmFirst && (
        // Cutting a clock short is rare, so it's a small link well away from the answer buttons.
        <button className="link-btn strong" onClick={() => { if (confirm(`${next}?`)) act({ type: "next" }); }}>
          {next}
        </button>
      )}
      {s.phase !== "gameOver" && (
        <button className="link-btn" onClick={() => { if (confirm("End this game and go back to the lobby?")) act({ type: "lobby" }); }}>End game</button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ stage show

function StageLobby({ s, me, act }: { s: GameView; me: string; act: Act }) {
  const amHost = isHost(s, me);
  const meP = s.players[me];
  const onStage = contestants(s);
  const [name, setName] = useState("");
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);

  const self = !meP.audience ? (
    <div className="card you-card stack pop-soft">
      <MyEgg mood="happy" />
      <div className="big">You're playing!</div>
      <div className="waiting">Watch the TV. The game starts soon.</div>
    </div>
  ) : meP.volunteer ? (
    <div className="card you-card stack pop-soft">
      <MyEgg mood="happy" />
      <div className="big">You're on the list!</div>
      <div className="waiting">The host picks who plays.</div>
      <button className="link-btn" onClick={() => act({ type: "unvolunteer" })}>Never mind</button>
    </div>
  ) : asking ? (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) act({ type: "volunteer", name }); }}>
      <label className="field">Your name
        <input maxLength={NAME_MAX} value={name} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="btn go" type="submit" disabled={!name.trim()}>Count me in</button>
      <button className="link-btn" type="button" onClick={() => setAsking(false)}>Never mind</button>
    </form>
  ) : (
    <div className="card you-card stack">
      <MyEgg />
      <div className="big">You're in!</div>
      <div className="waiting">You'll vote on the answers. Watch the TV.</div>
    </div>
  );
  if (!amHost) return self;

  const playerLink = `${location.origin}/stageplayers?code=${s.code}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Play in Wisecrack!", url: playerLink });
      else {
        await navigator.clipboard.writeText(playerLink);
        setCopied(true);
      }
    } catch { /* cancelled */ }
  };

  const volunteers = Object.values(s.players).filter((p) => p.audience && p.volunteer).sort((a, b) => a.joinedAt - b.joinedAt);
  const ok = onStage.length >= STAGE_MIN && onStage.length <= STAGE_MAX;
  return (
    <div className="stack">
      <div className="card stack center">
        <div className="big">You're the host</div>
        <div className="waiting">{s.audienceCount} in the audience</div>
        <button className="btn go" disabled={!ok} onClick={() => act({ type: "start" })}>
          {onStage.length < STAGE_MIN ? `Pick ${STAGE_MIN - onStage.length} more` : "Start"}
        </button>
      </div>
      <div className="card stack">
        <div className="section-title">Player sign-up link</div>
        <div className="waiting">Send this only to people who might play. Everyone else just scans the TV.</div>
        <div className="link-box">{playerLink.replace(/^https?:\/\//, "")}</div>
        <button className="btn quiet" onClick={share}>{copied ? "Copied!" : "Share link"}</button>
      </div>
      <div className="card stack">
        <div className="section-title">Playing ({onStage.length} of {STAGE_MAX})</div>
        {onStage.length === 0 && <div className="waiting">Pick from the volunteers below.</div>}
        {onStage.map((p) => (
          <div key={p.id} className="person">
            <Who p={p} />
            <span className="spacer" />
            <button className="small-btn" onClick={() => act({ type: "pick", targetId: p.id, on: false })}>Take off</button>
          </div>
        ))}
        <div className="section-title" style={{ marginTop: 14 }}>Want to play ({volunteers.length})</div>
        {volunteers.length === 0 && <div className="waiting">People who sign up at the link above show up here.</div>}
        {volunteers.map((p) => (
          <div key={p.id} className="person">
            <Who p={p} />
            <span className="spacer" />
            <button className="small-btn" disabled={onStage.length >= STAGE_MAX} onClick={() => act({ type: "pick", targetId: p.id, on: true })}>Pick</button>
          </div>
        ))}
        {!meP.volunteer && meP.audience && (
          <button className="link-btn" onClick={() => setAsking(true)}>Add myself</button>
        )}
      </div>
      {asking && self}
      <SettingsCard s={s} act={act} />
    </div>
  );
}

const LETTERS = ["A", "B", "C", "D"];

function StageVoting({ s, act, now }: { s: GameView; act: Act; now: () => number }) {
  const q = s.stage!.prompt!;
  const me = q.answers.some((a) => a.mine);
  if (me) return <Note mood="happy" big="Your answers are up!" small="The audience is voting." />;
  if (!q.answers.length) return null;
  if (q.myVote !== null) {
    return (
      <div className="card stack center pop-soft">
        <MyEgg mood="happy" />
        <div className="big-line">Voted!</div>
        <div className="picked"><b>{LETTERS[q.myVote]}</b> {q.answers[q.myVote].text}</div>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="card stack">
        <div className="prompt-top"><span className="pill">Pick the funniest</span><Clock s={s} now={now} /></div>
        <div className="prompt-text small"><PromptText text={q.prompt} /></div>
      </div>
      {q.answers.map((a) => (
        <button key={a.key} className={`btn answer-btn letter-btn c${a.key}`} onClick={() => act({ type: "stageVote", key: a.key })}>
          <span className="letter">{LETTERS[a.key]}</span>{a.text}
        </button>
      ))}
    </div>
  );
}

function StageResult({ s }: { s: GameView }) {
  const q = s.stage!.prompt;
  if (!q) return null;
  const mine = q.answers.find((a) => a.mine);
  const top = Math.max(...q.answers.map((a) => a.votes ?? 0));
  if (mine) {
    return (
      <div className="card stack center pop-soft">
        <MyEgg mood={(mine.votes ?? 0) === top && top > 0 ? "win" : "sad"} />
        <div className="big-line">{q.sweep === mine.key ? "Landslide!" : (mine.votes ?? 0) === top && top > 0 ? "The crowd loved it!" : "So close!"}</div>
        <div className="points">+<CountUp to={mine.points ?? 0} wait={1.4} /></div>
      </div>
    );
  }
  if (q.myVote !== null) {
    const won = (q.answers[q.myVote].votes ?? 0) === top && top > 0;
    return <Note mood={won ? "win" : "sad"} big={won ? "Your pick won!" : "Your pick lost!"} />;
  }
  return <Note big="Watch the TV!" />;
}

createRoot(document.getElementById("root")!).render(<Safety><PhoneApp /></Safety>);
