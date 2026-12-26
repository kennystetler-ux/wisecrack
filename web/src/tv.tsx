// The TV screen: creates the room, shows how to join, then runs the show.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import "./common/style.css";
import { LIGHT } from "./common/light";
import { ask, secondsLeft, useRoom, useTicker, useWakeLock } from "./common/net";
import { Safety } from "./common/Safety";
import { recall, remember } from "./common/store";
import { countdownFrom, cuesFor } from "./common/cues";
import { hushMusic, playCue, setSoundPrefs, soundPrefs, startMusic, stopMusic, unlockAudio } from "./common/sound";
import type { Moment } from "./common/lines";
import { asideFor, talkFor } from "./common/talk";
import { announce, hush, prepareLines, sayLine, warmUpLines, type Said } from "./common/voice";
import { Chick, Egg, FriedEgg, Hatch, type Mood } from "./common/egg";
import { Confetti, CountUp, EggTimer, Logo, PromptText, calm, ranked } from "./common/ui";
import { actingHost, audience, contestants, finalVotePoints, isStage, stageFinalPoints } from "../../shared/engine";
import { isRoomCode } from "../../shared/protocol";
import { MIN_PLAYERS, type GameView, type MatchupView, type Phase, type Player } from "../../shared/types";

/** "Double points! " in round 2, "Triple points! " in round 3. */
const timesPoints = (n: number) => (n === 2 ? "Double points! " : n === 3 ? "Triple points! " : "");

const TV_ROOM = "wisecrack:tvRoom";

function TvApp() {
  const [code, setCode] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(location.search).get("room")?.toUpperCase();
    if (fromUrl && isRoomCode(fromUrl)) return fromUrl;
    const saved = recall(TV_ROOM, "session");
    return saved && isRoomCode(saved) ? saved : null;
  });
  const [err, setErr] = useState<string | null>(null);
  const [audioOn, setAudioOn] = useState(false);

  useEffect(() => {
    if (code) {
      remember(TV_ROOM, code, "session");
      history.replaceState(null, "", `/tv?room=${code}`);
      return;
    }
    let gone = false;
    ask<{ code?: string; error?: string; lobby?: string }>("/api/rooms", { method: "POST" })
      .then((d) => {
        if (gone) return;
        if (d.code) setCode(d.code);
        else if (d.lobby) location.replace(d.lobby);
        else setErr(d.error ?? "Couldn't make a room.");
      })
      .catch((e: Error) => !gone && setErr(e.message));
    return () => { gone = true; };
  }, [code]);

  useWakeLock(true);

  const newRoom = () => {
    remember(TV_ROOM, null, "session");
    history.replaceState(null, "", "/tv");
    setErr(null);
    setCode(null);
  };

  return (
    <div className="tv" onClick={audioOn ? undefined : () => { unlockAudio(); setAudioOn(true); }}>
      <div className="tv-frame">
        {code ? <Stage code={code} audioOn={audioOn} onNewRoom={newRoom} /> : (
          <div className="tv-message">
            <Logo size="calc(var(--u) * 8)" />
            <div className="status-pill">{err ?? "Setting up a room..."}</div>
            {err && <button className="btn" style={{ width: "auto" }} onClick={newRoom}>TRY AGAIN</button>}
          </div>
        )}
      </div>
      {code && !audioOn && <div className="tv-note">Click anywhere to turn on sound</div>}
      {audioOn && <SoundControls />}
    </div>
  );
}

function Stage({ code, audioOn, onNewRoom }: { code: string; audioOn: boolean; onNewRoom: () => void }) {
  const room = useRoom(code, { role: "tv" });
  const s = room.state;
  useSound(room.status === "gone" ? null : s, room.now, audioOn);
  const saying = useAnnouncer(room.status === "gone" ? null : s, room.now, audioOn);

  if (room.status === "gone") {
    return (
      <div className="tv-message">
        <Logo size="calc(var(--u) * 8)" />
        <div className="status-pill">{room.fatal ?? "That room has closed."}</div>
        <button className="btn" style={{ width: "auto", fontSize: "calc(var(--u) * 2.4)" }} onClick={onNewRoom}>NEW GAME</button>
      </div>
    );
  }
  if (!s) return <div className="tv-message"><div className="status-pill">Connecting...</div></div>;
  return (
    <>
      {s.phase === "lobby" ? (s.settings.mode === "stage" ? <StageLobby s={s} code={code} /> : <Lobby s={s} code={code} />) : <Game s={s} code={code} now={room.now} />}
      {s.phase !== "lobby" && s.settings.mode === "stage" && <JoinCorner s={s} code={code} />}
      {FACELESS.indexOf(s.phase) >= 0 && <Cameo up={saying} low={s.phase === "gameOver"} />}
      {room.status !== "open" && <div className="tv-note" style={{ bottom: "auto", top: "calc(var(--u) * 0.8)" }}>Reconnecting...</div>}
    </>
  );
}

/** The music, effects for each change, and ticks as the clock runs out. */
function useSound(s: GameView | null, now: () => number, on: boolean) {
  const prev = useRef<GameView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!on || !p || !s) return;
    for (const c of cuesFor(p, s, now())) playCue(c.cue, 0, c.n);
  }, [s, now, on]);

  // One track, looping under the whole game.
  const here = !!s;
  useEffect(() => {
    if (!on || !here) return;
    startMusic();
    return stopMusic;
  }, [on, here]);

  const from = s ? countdownFrom(s) : 0;
  const deadline = s?.deadline ?? null;
  useEffect(() => {
    if (!on || !from || deadline === null) return;
    let last = Infinity;
    const t = setInterval(() => {
      const left = Math.ceil((deadline - now()) / 1000); // the same number the ring shows
      if (left === last) return;
      last = left;
      if (left < 1 || left > from) return;
      hushMusic(true);
      playCue("tick", 0, left);
    }, 50);
    return () => { clearInterval(t); hushMusic(false); };
  }, [on, from, deadline, now]);
}

/** The chick on screen moves its beak through this, without re-rendering on every frame. */
const beak: { el: HTMLElement | null } = { el: null };
const setBeak = (el: HTMLElement | null) => { beak.el = el; };
const cameoBeak: { el: HTMLElement | null } = { el: null };
const setCameoBeak = (el: HTMLElement | null) => { cameoBeak.el = el; };
let beakAt = "";
const moveBeak = (open: number) => {
  // Each new position redraws the chick, so a TV gets a few big steps instead of many small ones.
  const at = LIGHT ? (Math.round(open * 3) / 3).toFixed(2) : open.toFixed(2);
  if (at === beakAt && at !== "0.00") return;
  beakAt = at;
  beak.el?.style.setProperty("--talk", at);
  cameoBeak.el?.style.setProperty("--talk", at);
};

/** Screens without the chick: it peeks in from the corner while it talks. */
const FACELESS: Phase[] = ["answer", "stageAnswer", "approving", "answersIn", "scores", "gameOver"];
/** `low`: only its head, clear of the winners' names. */
function Cameo({ up, low }: { up: boolean; low: boolean }) {
  return <div className={`cameo${up ? " up" : ""}${low ? " low" : ""}`}><Chick mood={up ? "cheer" : "idle"} innerRef={setCameoBeak} /></div>;
}

const said = ({ prompt, clip }: Said): Said => ({ prompt, clip });

/** The round's prompts, first to be voted on first. */
const inPlayOrder = (s: GameView) => {
  const { matchups, order } = s.round!;
  const at = (id: number) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return matchups.slice().sort((a, b) => at(a.id) - at(b.id)).map(said);
};

/** What the announcer has done on the screen that's up. `quietAt` is when it last stopped talking. */
interface Mic { since: number; quietAt: number; busy: boolean; said: Moment[] }
const freshMic = (): Mic => ({ since: Date.now(), quietAt: Date.now(), busy: false, said: [] });

/**
 * Hosts the show: a line for each new screen, each prompt read aloud as it comes up (downloaded while
 * people type), and a word now and then while people are busy. Returns whether a set line is playing.
 */
function useAnnouncer(s: GameView | null, now: () => number, on: boolean): boolean {
  const [saying, setSaying] = useState(false);
  const live = useRef(s);
  live.current = s;
  const here = !!s;
  useEffect(() => { if (on && here) warmUpLines(live.current!); }, [on, here]);

  // The voting order is drawn when writing ends, so this runs again then to re-sort the queue.
  const ahead = s?.phase === "answer" || s?.phase === "approving" || s?.phase === "answersIn";
  const coming = !s || s.final ? "" : ahead && s.round ? JSON.stringify(inPlayOrder(s))
    : s.phase === "stageAnswer" ? JSON.stringify(s.stage!.mine.map(said)) : "";
  useEffect(() => { if (on && coming) prepareLines(JSON.parse(coming)); }, [on, coming]);

  const r = s?.round;
  const reading = !s ? null
    : s.phase === "vote" && r ? r.matchups.find((m) => m.id === r.order[r.current])
    : s.phase === "stageVote" ? s.stage?.prompt
    : s.phase === "finalAnswer" ? s.final
    : null;
  const line = reading ? JSON.stringify(said(reading)) : null;
  const turn = s && (s.round ?? s.stage);
  const at = s ? `${s.phase}/${turn?.n ?? 0}/${turn?.current ?? 0}` : null;
  /** The screen last seen, so a TV that's refreshed or unmuted halfway doesn't announce old news. */
  const seen = useRef<string | null>(null);
  const mic = useRef<Mic>(freshMic());
  useEffect(() => {
    const fresh = at !== null && seen.current !== null && seen.current !== at;
    if (at !== null) seen.current = at;
    const mine = mic.current = freshMic();
    const { before, after } = fresh && live.current ? talkFor(live.current) : { before: null, after: null };
    if (!on || !(before || line || after)) return () => { setSaying(false); hush(); moveBeak(0); };
    let gone = false;
    mine.busy = true;
    // The final's prompt downloads while its introduction plays.
    if (before === "last" && line) prepareLines([JSON.parse(line)]);
    const say = async (m: Moment) => {
      setSaying(true);
      const finished = await sayLine(m, live.current!, moveBeak);
      if (!gone) setSaying(false);
      return finished && !gone;
    };
    // After the new egg lands and its sound is out of the way.
    const t = setTimeout(async () => {
      const go = (!before || await say(before)) && (!line || await announce(JSON.parse(line), moveBeak));
      if (go && !gone && after) await say(after);
      mine.busy = false;
      mine.quietAt = Date.now();
    }, before === "answers" ? 450 : 700);
    return () => { gone = true; clearTimeout(t); setSaying(false); hush(); moveBeak(0); };
  }, [on, at, line]);

  // While people join, write or wait: something now and then.
  useEffect(() => {
    if (!on || !here) return;
    const t = setInterval(async () => {
      const v = live.current;
      const mine = mic.current;
      if (!v || mine.busy || !soundPrefs().voice) return;
      const m = asideFor(v, {
        elapsed: Date.now() - mine.since, quiet: Date.now() - mine.quietAt,
        left: v.deadline === null ? null : v.deadline - now(), said: mine.said,
      });
      if (!m) return;
      mine.busy = true;
      mine.said.push(m);
      setSaying(true);
      await sayLine(m, v, moveBeak);
      if (mic.current !== mine) return;
      setSaying(false);
      mine.busy = false;
      mine.quietAt = Date.now();
    }, 500);
    return () => clearInterval(t);
  }, [on, here, now]);
  return saying;
}

/** Music, announcer and volume, shown while the mouse moves. M also switches the music. */
function SoundControls() {
  const [prefs, setPrefs] = useState(soundPrefs);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setShown(true); clearTimeout(t); t = setTimeout(() => setShown(false), 3000); };
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "m" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      setPrefs(setSoundPrefs({ music: !soundPrefs().music }));
      wake();
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div className={`sound-controls${shown ? "" : " away"}`}>
      <button aria-pressed={prefs.music} onClick={() => setPrefs(setSoundPrefs({ music: !prefs.music }))}>
        {prefs.music ? "Music on" : "Music off"}
      </button>
      <button aria-pressed={prefs.voice} onClick={() => {
        setPrefs(setSoundPrefs({ voice: !prefs.voice }));
        if (prefs.voice) hush();
      }}>
        {prefs.voice ? "Voice on" : "Voice off"}
      </button>
      <label>
        Volume
        <input type="range" min={0} max={100} value={Math.round(prefs.volume * 100)}
          onChange={(e) => setPrefs(setSoundPrefs({ volume: Number(e.target.value) / 100 }))} />
      </label>
    </div>
  );
}

// ------------------------------------------------------------------ the cast

/** Eggs shrink in steps as more people play. */
const sizeFor = (n: number) => (n > 20 ? " crowd" : n > 12 ? " many" : n > 6 ? " some" : "");

/** A player's egg with their name under it. */
function Person({ p, mood = "idle", crown, tag, badge, className = "", delay = 0 }: {
  p: Player; mood?: Mood; crown?: boolean; tag?: string; badge?: ReactNode; className?: string; delay?: number;
}) {
  return (
    <div className={`person-egg ${p.connected || p.anon ? "" : "offline"} ${className}`} style={{ animationDelay: `${delay}s` }}>
      <Egg id={p.id} color={p.color} mood={mood} crown={crown} />
      {badge}
      <span className="name">{p.name}</span>
      {tag && <span className="tag">{tag}</span>}
    </div>
  );
}

/** Past these lengths, words get smaller so the screen still fits. */
const LONG_PROMPT = 72;
const LONG_ANSWER = 32;

/** The chick, saying something. */
function Says({ children, mood = "idle", long = false, className = "" }: { children: ReactNode; mood?: "idle" | "cheer" | "wait"; long?: boolean; className?: string }) {
  return (
    <div className={`says ${className}`}>
      <Chick mood={mood} innerRef={setBeak} />
      <div className={`bubble${long ? " long" : ""}`}>{children}</div>
    </div>
  );
}

function CodeEggs({ code }: { code: string }) {
  return (
    <div className="code-eggs" aria-label={code}>
      {code.split("").map((c, i) => (
        <span key={i} className="code-egg" style={{ animationDelay: `${0.15 + i * 0.1}s` }}><i>{c}</i></span>
      ))}
    </div>
  );
}

/** Where phones go. `npm run dev:wifi` puts the TV on 127.0.0.1, which phones can't reach, so there it's the Mac's Wi-Fi name. */
const JOIN = new URL(
  /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && import.meta.env.VITE_JOIN_ORIGIN ? import.meta.env.VITE_JOIN_ORIGIN : location.origin,
);

/** The address people type, broken after its first dot when it doesn't fit on one line. */
function JoinHost() {
  const dot = JOIN.host.indexOf(".") + 1;
  return <>{JOIN.host.slice(0, dot)}<wbr />{JOIN.host.slice(dot)}</>;
}

function useQr(code: string, width: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${JOIN.origin}/?code=${code}`;
  useEffect(() => {
    if (canvas.current) QRCode.toCanvas(canvas.current, joinUrl, { width, margin: 1, color: { dark: "#1d2547", light: "#fffaf0" } });
  }, [joinUrl, width]);
  return canvas;
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useQr(code, 420);
  const players = contestants(s);
  const crowd = audience(s);
  const host = actingHost(s);
  const need = MIN_PLAYERS - players.length;
  const teams = s.settings.teamMode;

  return (
    <div className="lobby-tv">
      <div className="lobby-left">
        <Logo size="calc(var(--u) * 8.2)" />
        <div className="card join-card">
          <canvas ref={canvas} />
          <div className="join-how">
            <div className="label">Join at</div>
            <div className="url"><JoinHost /></div>
            <div className="label">Room code</div>
            <CodeEggs code={code} />
          </div>
        </div>
      </div>
      <div className="roster">
        <div className={`flock${sizeFor(players.length)}`}>
          {players.map((p) => <Person key={p.id} p={p} className="hop-in" tag={p.id === s.hostId ? "Host" : undefined} />)}
        </div>
        {crowd.length > 0 && (
          <div className="audience-row">
            <span>Audience</span>
            {crowd.map((p) => <span key={p.id} className="chip in">{p.name}</span>)}
          </div>
        )}
        <Says mood={need > 0 ? "wait" : "cheer"}>
          {players.length === 0 ? `First ${teams ? "team" : "one"} in is the host!` : need > 0 ? <>Need <b>{need}</b> more to start!</> : host ? <><b>{s.players[host].name}</b> starts the game!</> : "Ready!"}
        </Says>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the game

function Game({ s, code, now }: { s: GameView; code: string; now: () => number }) {
  const r = s.round;
  const st = s.stage;
  if (!r && !st) return null;
  const cur = r ? r.matchups.find((m) => m.id === r.order[r.current]) ?? null : null;
  const f = s.final;
  const voting = s.phase === "vote" || s.phase === "reveal";
  const staged = s.phase === "stageVote" || s.phase === "stageReveal";
  const count = voting && r ? `${r.current + 1} of ${r.order.length}` : staged && st ? `${st.current + 1} of ${st.total}`
    : s.phase === "finalVote" || s.phase === "finalReveal" ? "Final round" : null;
  return (
    <>
      <div className="tv-top">
        <Logo size="calc(var(--u) * 3.8)" />
        {count && <div className="matchup-count">{count}</div>}
        <div className="room-chip">{JOIN.host}<b>{code}</b></div>
      </div>
      {s.phase === "answer" && r && (
        <Writing key={`r${r.n}`} s={s} now={now} title={`Round ${r.n}`} sub={`${timesPoints(r.n)}Answer on your phone!`} done={r.done} />
      )}
      {s.phase === "stageAnswer" && st && (
        <Writing key={`s${st.n}`} s={s} now={now} title={`Round ${st.n}`} sub={`${timesPoints(st.n)}The players are writing...`} done={st.done} />
      )}
      {staged && st?.prompt && <StageFace s={s} now={now} key={st.prompt.id} />}
      {s.phase === "finalAnswer" && f && (
        <Writing key="final" s={s} now={now} title="Final round" done={f.done} prompt={f.prompt}
          sub={`${f.count > 1 ? "Three answers each!" : "Everyone answers!"} ${isStage(s)
            ? `Worth ${stageFinalPoints(s.settings).toLocaleString()} points.`
            : `${finalVotePoints(s.settings).toLocaleString()} points a vote.`}`} />
      )}
      {(s.phase === "finalVote" || s.phase === "finalReveal") && f && <FinalBoard s={s} now={now} />}
      {s.phase === "gameOver" && <Winner s={s} />}
      {(s.phase === "answersIn" || s.phase === "approving") && (
        <Waiting text={s.phase === "answersIn" ? "Answers are in!" : "Checking answers..."} ready={s.phase === "answersIn"}
          small={s.phase === "approving" && s.pending > 0 ? `${s.pending} to go` : undefined} />
      )}
      {voting && cur && <Duel s={s} m={cur} now={now} key={cur.id} />}
      {s.phase === "scores" && <Scores s={s} />}
    </>
  );
}

/** Between writing and voting: a big egg about to hatch. */
function Waiting({ text, small, ready }: { text: string; small?: string; ready: boolean }) {
  return (
    <div className="waiting-egg">
      <span className={`big-egg${ready ? " ready" : ""}`}>
        <svg viewBox="0 0 100 120" aria-hidden="true">
          <path d="M50 4C73 4 95 41 95 71C95 98 75 116 50 116C25 116 5 98 5 71C5 41 27 4 50 4Z" fill="#fffaf0" />
          <path d="M50 4C73 4 95 41 95 71C95 98 75 116 50 116C38 116 27 112 19 105C62 112 86 84 78 46C74 26 64 10 50 4Z" fill="#1d2547" opacity="0.1" />
          <path className="crackle" d="M30 20L40 34L33 44L48 54L42 66L56 74" fill="none" stroke="#1d2547" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" pathLength="100" />
          <path className="crackle two" d="M82 52L70 58L74 70L60 78L66 92" fill="none" stroke="#1d2547" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" pathLength="100" />
        </svg>
      </span>
      <div className="round-title pop">{text}</div>
      {small && <div className="round-sub">{small}</div>}
    </div>
  );
}

function useSeconds(s: GameView, now: () => number) {
  useTicker(s.deadline !== null, LIGHT ? 500 : 200);
  return secondsLeft(now(), s.deadline, null);
}

function Writing({ s, now, title, sub, done: doneIds, prompt }: {
  s: GameView; now: () => number; title: string; sub: string; done: string[]; prompt?: string;
}) {
  const left = useSeconds(s, now);
  const people = contestants(s);
  const done = new Set(doneIds);
  return (
    <div className="writing">
      <div className="writing-head">
        <div className="intro">
          <div className="round-title">{title}</div>
          <div className="round-sub">{sub}</div>
        </div>
        <EggTimer seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 11)" />
      </div>
      {prompt && <Says className="late" long={prompt.length > LONG_PROMPT}><PromptText text={prompt} /></Says>}
      <div className={`flock center late${sizeFor(people.length)}${prompt ? " short" : ""}`}>
        {people.map((p) => (
          <Person key={p.id} p={p} mood={done.has(p.id) ? "happy" : "busy"} className={done.has(p.id) ? "sent" : ""}
            badge={done.has(p.id) ? <span className="done-badge">✓</span> : <span className="dots"><i /><i /><i /></span>} />
        ))}
      </div>
    </div>
  );
}

/** The chick reads the prompt; the clock sits beside it. */
function Ask({ s, now, prompt, voting }: { s: GameView; now: () => number; prompt: string; voting: boolean }) {
  const left = useSeconds(s, now);
  return (
    <div className="ask">
      <Says mood={voting ? "idle" : "cheer"} long={prompt.length > LONG_PROMPT}><PromptText text={prompt} /></Says>
      <div className="face-timer">{voting && <EggTimer seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 9)" />}</div>
    </div>
  );
}

/** Voters waiting in a row; each hops up when their vote is in. */
function Voters({ ids, voted, s }: { ids: string[]; voted: string[]; s: GameView }) {
  const inn = new Set(voted);
  const people = ids.map((id) => s.players[id]).filter(Boolean) as Player[];
  return (
    <div className={`voter-row${people.length > 10 ? " many" : ""}`}>
      {people.map((p) => <Person key={p.id} p={p} mood={inn.has(p.id) ? "happy" : "idle"} className={inn.has(p.id) ? "in" : "out"} />)}
    </div>
  );
}

/** One matchup: two answers hatch, everyone votes, then the votes, authors and points. */
function Duel({ s, m, now }: { s: GameView; m: MatchupView; now: () => number }) {
  const revealed = s.phase === "reveal" && !!m.result;
  const res = m.result;
  const counts = m.votes ? [m.votes[0].length, m.votes[1].length] : [0, 0];
  const total = counts[0] + counts[1];
  const winner = res ? (res.points[0] === res.points[1] ? null : res.points[0] > res.points[1] ? 0 : 1) : null;
  const sweep = revealed ? res?.sweep ?? null : null;
  return (
    <div className="face">
      <Ask s={s} now={now} prompt={m.prompt} voting={s.phase === "vote"} />
      <div className="duel">
        {[0, 1].map((side) => {
          const text = m.answers?.[side] ?? null;
          const author = m.authors ? s.players[m.authors[side]] : null;
          const won = revealed && winner === side;
          const lost = revealed && winner !== null && !won;
          const votes = (m.votes?.[side] ?? []).map((id) => s.players[id]).filter(Boolean) as Player[];
          return (
            <div key={side} className={`answer-col side${side}${won ? " won" : lost ? " lost" : ""}`}>
              <Hatch color={side ? "#c9bcff" : "#ffc9b8"} delay={side * 0.25} />
              <div className={`answer-card${text ? "" : " empty"}${(text?.length ?? 0) > LONG_ANSWER ? " long" : ""}`} style={{ animationDelay: `${0.95 + side * 0.25}s` }}>
                <span>{text ?? "(no answer)"}</span>
                {revealed && res && !res.forfeit && total > 0 && <div className="pct"><CountUp to={Math.round((counts[side] / total) * 100)} wait={0.1} />%</div>}
              </div>
              {revealed && res && (
                <div className="reveal-under">
                  <div className={`vote-eggs${votes.length > 6 ? " many" : votes.length > 4 ? " some" : ""}`}>
                    {votes.map((p, i) => <Person key={p.id} p={p} mood="happy" delay={0.25 + i * Math.min(0.08, 0.7 / votes.length)} />)}
                  </div>
                  <div className="author-row">
                    {author && <Person p={author} mood={won ? "win" : lost ? "sad" : "happy"} className="author" />}
                    <div className="gain">+<CountUp to={res.points[side]} wait={1.4} ms={700} />{m.help?.[side] && <span className="help-tag">Help me! ½</span>}</div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!revealed && <div className="vs">or</div>}
      </div>
      {s.phase === "vote" && <Voters ids={m.voters} voted={m.voted} s={s} />}
      {revealed && res?.forfeit !== null && res?.forfeit !== undefined && <div className="stamp-wrap"><div className="stamp">No answer!</div></div>}
      {sweep !== null && <Sweep text="Clean sweep!" x={sweep === 0 ? 28 : 72} />}
    </div>
  );
}

function Sweep({ text, x }: { text: string; x: number }) {
  return (
    <>
      <div className="stamp-wrap"><div className="sweep"><FriedEgg /><span>{text}</span></div></div>
      <Confetti x={x} y={45} count={LIGHT ? 40 : 110} />
    </>
  );
}

/** During the vote the TV pages through this many answers at a time (phones list them all). */
const FINAL_PAGE = 15;
const FINAL_PAGE_MS = 6000;

function FinalBoard({ s, now }: { s: GameView; now: () => number }) {
  const f = s.final!;
  const revealed = s.phase === "finalReveal";
  // Big games: more answers than fit, so the TV cycles through pages while people vote.
  const pages = Math.max(1, Math.ceil(f.entries.length / FINAL_PAGE));
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (revealed || pages < 2) return;
    const t = setInterval(() => setPage((p) => (p + 1) % pages), FINAL_PAGE_MS);
    return () => clearInterval(t);
  }, [revealed, pages]);
  const paged = f.entries.length > FINAL_PAGE + 1;
  const showing = paged ? f.entries.slice(page * FINAL_PAGE, page * FINAL_PAGE + FINAL_PAGE) : f.entries;
  const n = paged ? FINAL_PAGE : showing.length;
  const cols = n <= 4 ? n : n <= 12 ? 4 : 5;
  const size = n <= 4 ? "" : n <= 8 ? " m" : " s";

  return (
    <div className="face">
      <Ask s={s} now={now} prompt={f.prompt} voting={!revealed} />
      {revealed ? <FinalReveal s={s} /> : (
        <>
          <div className={`final-grid opts${size}`} key={page} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {showing.map((e, i) => (
              <div key={e.key} className="card final-card" style={{ animationDelay: `${i * 0.06}s` }}>
                <div className="final-line">{e.text}</div>
              </div>
            ))}
          </div>
          {paged && <div className="page-dots">{Array.from({ length: pages }, (_, i) => <i key={i} className={i === page ? "on" : ""} />)}</div>}
          {s.settings.mode === "stage"
            ? <div className="vote-counter">{f.voteCount} <span>of {f.voterCount} voted</span></div>
            : <Voters ids={f.voters} voted={f.voted} s={s} />}
        </>
      )}
    </div>
  );
}

/** The final's results: the most-voted answers, and what each player's answers earned. */
function FinalReveal({ s }: { s: GameView }) {
  const f = s.final!;
  const best = f.entries.slice().sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0)).slice(0, 9);
  const top = best[0]?.votes ?? 0;
  // The winner screen comes next with everyone; here, the top of the final round.
  const all = f.totals ?? [];
  const totals = all.slice(0, 7);
  return (
    <div className="final-reveal">
      <div className={`final-best${best.length <= 6 ? " few" : ""}`}>
        {best.map((e, i) => {
          const author = e.author ? s.players[e.author] : null;
          return (
            <div key={e.key} className={`card final-card${top > 0 && e.votes === top ? " best" : ""}`} style={{ animationDelay: `${(best.length - i) * 0.14}s` }}>
              <div className="final-line">{e.text}</div>
              <div className="final-foot">
                {author && <span className="who"><Egg id={author.id} color={author.color} mood={e.votes === top && top > 0 ? "win" : "idle"} />{author.name}</span>}
                <span className="final-votes">{e.votes} {e.votes === 1 ? "vote" : "votes"}{e.help && " · ½"}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="card final-totals">
        <div className="totals-title">Final round</div>
        {totals.map((t, i) => {
          const p = s.players[t.id];
          if (!p) return null;
          return (
            <div key={t.id} className="total-row" style={{ animationDelay: `${1.2 + i * 0.1}s` }}>
              <span className="who"><Egg id={p.id} color={p.color} mood={i === 0 ? "win" : "idle"} />{p.name}</span>
              <span className="spacer" />
              <span className="total-votes">{t.votes}</span>
              <span className="total-points">+<CountUp to={t.points} wait={1.3 + i * 0.1} /></span>
            </div>
          );
        })}
        {all.length > totals.length && <div className="total-more">+{all.length - totals.length} more</div>}
      </div>
    </div>
  );
}

function Winner({ s }: { s: GameView }) {
  const list = ranked(contestants(s));
  const winners = list.filter((p) => p.place === 1);
  return (
    <div className="winner-screen">
      <div className="winner-left">
        <div className="round-title pop">{winners.length > 1 ? "Winners!" : "Winner!"}</div>
        <div className={`podium${winners.length > 2 ? " crammed" : ""}`}>
          {winners.map((w) => (
            <div key={w.id} className="champ">
              <Hatch color="#ffc531" />
              <Person p={w} mood="win" crown />
            </div>
          ))}
        </div>
        <div className="winner-score"><CountUp to={winners[0]?.score ?? 0} wait={1.2} ms={1400} /> points</div>
      </div>
      <ScoreList list={list.map((p) => ({ ...p, was: p.score }))} />
      <Confetti x={25} y={40} count={LIGHT ? 50 : 150} />
    </div>
  );
}

function Scores({ s }: { s: GameView }) {
  const gained = (s.stage ?? s.round)!.gained;
  const list = ranked(contestants(s)).map((p) => ({ ...p, was: p.score - (gained[p.id] ?? 0) }));
  return (
    <div className="scores">
      <div className="round-title pop">Scores</div>
      <ScoreList list={list} race />
    </div>
  );
}

/**
 * The standings. In a race, everyone starts in last round's order with last round's score;
 * the bars run to their new length, then the rows trade places.
 */
function ScoreList({ list, race = false }: { list: (Player & { place: number; was: number })[]; race?: boolean }) {
  const [step, setStep] = useState(race && !calm() ? 0 : 2);
  useEffect(() => {
    if (!race || calm()) return;
    const a = setTimeout(() => setStep(1), 900);
    const b = setTimeout(() => setStep(2), 2300);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [race]);
  const top = Math.max(1, ...list.map((p) => p.score));
  const before = list.slice().sort((a, b) => b.was - a.was).map((p) => p.id);
  const two = list.length > 10;
  const rows = two ? Math.ceil(list.length / 2) : list.length;
  return (
    <div className={`score-list${two ? " two" : ""}`} style={{ ["--rows" as string]: rows }}>
      {/* Rows keep their place in the page (by id) and only move with transforms, so they glide. */}
      {list.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => {
        const at = step === 2 ? list.indexOf(p) : before.indexOf(p.id);
        const score = step ? p.score : p.was;
        const gain = p.score - p.was;
        return (
          <div key={p.id} className="score-row" style={{ transform: `translate(${two && at >= rows ? "calc(100% + var(--gutter))" : "0px"}, ${(at % rows) * 100}%)` }}>
            <span className="place">{step === 2 ? p.place : ""}</span>
            <span className="lane">
              <span className="bar" style={{ width: `${Math.max(14, (score / top) * 100)}%`, background: p.color }}>
                <span className="bar-name">{p.name}</span>
                <Egg id={p.id} color={p.color} mood={step === 2 && p.place === 1 ? "win" : step === 1 ? "happy" : "idle"} crown={step === 2 && p.place === 1} />
              </span>
            </span>
            <span className="score-num"><CountUp from={p.was} to={score} ms={1200} /></span>
            {race && <span className="score-gain">{gain > 0 && step > 0 ? `+${gain.toLocaleString()}` : ""}</span>}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ stage show

function StageLobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useQr(code, 480);
  const onStage = contestants(s);
  const volunteers = Object.values(s.players).filter((p) => p.audience && p.volunteer);
  return (
    <div className="lobby-tv stage">
      <div className="lobby-left">
        <Logo size="calc(var(--u) * 7)" />
        <div className="card join-card">
          <canvas ref={canvas} />
          <div className="join-how">
            <div className="big-scan">Scan to vote!</div>
            <div className="label">Or go to</div>
            <div className="url"><JoinHost /></div>
            <div className="label">And enter</div>
            <CodeEggs code={code} />
          </div>
        </div>
      </div>
      <div className="roster">
        <div className="crowd-count"><b>{s.audienceOnline}</b> in the audience</div>
        <div className="flock">
          {onStage.map((p) => <Person key={p.id} p={p} className="hop-in" />)}
        </div>
        {volunteers.length > 0 && (
          <div className="audience-row">
            <span>Want to play</span>
            {volunteers.map((p) => <span key={p.id} className="chip in">{p.name}</span>)}
          </div>
        )}
        <Says mood={onStage.length ? "cheer" : "wait"}>{onStage.length ? "Playing tonight!" : "The host picks 2 to 4 players!"}</Says>
      </div>
    </div>
  );
}

/** Stage shows keep a way in on screen the whole game. */
function JoinCorner({ s, code }: { s: GameView; code: string }) {
  const canvas = useQr(code, 220);
  // Results reach the bottom corner, so then it moves up to where the clock was.
  const up = s.phase === "stageReveal" || s.phase === "finalReveal";
  return (
    <div className={`join-corner${up ? " up" : ""}`}>
      <canvas ref={canvas} />
      <div>
        <div className="jc-code">{code}</div>
        <div className="jc-url">{JOIN.host}</div>
        <div className="jc-count"><b>{s.audienceOnline}</b> voting</div>
      </div>
    </div>
  );
}

const LETTERS = ["A", "B", "C", "D"];
const SHELLS = ["#ffc9b8", "#c9bcff", "#c6eab0", "#b9dcff"];

/** One stage prompt: the answers lettered A-D, then vote shares, authors and points. */
function StageFace({ s, now }: { s: GameView; now: () => number }) {
  const st = s.stage!;
  const q = st.prompt!;
  const revealed = s.phase === "stageReveal";
  const top = Math.max(0, ...q.answers.map((a) => a.votes ?? 0));
  const pct = (a: { votes: number | null }) => (q.total ? Math.round(((a.votes ?? 0) / q.total) * 100) : 0);
  const sweep = revealed && q.sweep !== null ? q.answers[q.sweep] : null;
  return (
    <div className="face">
      <Ask s={s} now={now} prompt={q.prompt} voting={!revealed} />
      <div className={`duel stage n${q.answers.length}`}>
        {q.answers.map((a, i) => {
          const author = a.author ? s.players[a.author] : null;
          const won = revealed && top > 0 && a.votes === top;
          return (
            <div key={a.key} className={`answer-col side${a.key}${revealed ? (won ? " won" : " lost") : ""}`}>
              <Hatch color={SHELLS[a.key]} delay={i * 0.2} />
              <div className={`answer-card${a.text.length > LONG_ANSWER ? " long" : ""}`} style={{ animationDelay: `${0.95 + i * 0.2}s` }}>
                <span className="letter-badge">{LETTERS[a.key]}</span>
                <span className="stage-text">{a.text}</span>
                {revealed && <div className="share-bar"><i style={{ width: `${pct(a)}%` }} /></div>}
              </div>
              {revealed && (
                <div className="reveal-under">
                  <div className="share-num"><CountUp to={pct(a)} wait={0.2} />%</div>
                  <div className="author-row">
                    {author && <Person p={author} mood={won ? "win" : "sad"} className="author" />}
                    <div className="gain">+<CountUp to={a.points ?? 0} wait={1.4} ms={700} />{a.help && <span className="help-tag">Help me! ½</span>}</div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!revealed && <div className="vote-counter">{q.voteCount} <span>of {q.voterCount} voted</span></div>}
      {sweep && <Sweep text={sweep.votes === q.total ? "Clean sweep!" : "Landslide!"} x={(100 / q.answers.length) * (sweep.key + 0.5)} />}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Safety><TvApp /></Safety>);
