// The TV screen: creates the room, shows how to join, then runs the show.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import "./common/style.css";
import { secondsLeft, useRoom, useTicker } from "./common/net";
import { sfx, unlockAudio } from "./common/sound";
import { Confetti, Logo, PromptText, Sticker, TimerRing, ranked } from "./common/ui";
import { actingHost, audience, contestants, finalVotePoints, isStage, stageFinalPoints } from "../../shared/engine";
import { isRoomCode } from "../../shared/protocol";
import { MIN_PLAYERS, type GameView, type MatchupView, type Player } from "../../shared/types";

/** "Double points! " in round 2, "Triple points! " in round 3. */
const timesPoints = (n: number) => (n === 2 ? "Double points! " : n === 3 ? "Triple points! " : "");

const TV_ROOM = "wisecrack:tvRoom";

function TvApp() {
  const [code, setCode] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(location.search).get("room")?.toUpperCase();
    if (fromUrl && isRoomCode(fromUrl)) return fromUrl;
    const saved = sessionStorage.getItem(TV_ROOM);
    return saved && isRoomCode(saved) ? saved : null;
  });
  const [err, setErr] = useState<string | null>(null);
  const [audioOn, setAudioOn] = useState(false);

  useEffect(() => {
    if (code) {
      sessionStorage.setItem(TV_ROOM, code);
      history.replaceState(null, "", `/tv?room=${code}`);
      return;
    }
    let gone = false;
    fetch("/api/rooms", { method: "POST" })
      .then((r) => r.json() as Promise<{ code?: string; error?: string }>)
      .then((d: { code?: string; error?: string }) => {
        if (gone) return;
        if (d.code) setCode(d.code);
        else setErr(d.error ?? "Couldn't make a room.");
      })
      .catch(() => !gone && setErr("Can't reach the game server."));
    return () => { gone = true; };
  }, [code]);

  const newRoom = () => {
    sessionStorage.removeItem(TV_ROOM);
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
    </div>
  );
}

function Stage({ code, audioOn, onNewRoom }: { code: string; audioOn: boolean; onNewRoom: () => void }) {
  const room = useRoom(code, { role: "tv" });
  const s = room.state;
  useCues(s, audioOn);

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
      {room.status !== "open" && <div className="tv-note" style={{ bottom: "auto", top: "calc(var(--u) * 0.8)" }}>Reconnecting...</div>}
    </>
  );
}

/** Sound cues from state changes. */
function useCues(s: GameView | null, on: boolean) {
  const prev = useRef<GameView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!on || !p || !s) return;
    if (Object.keys(s.players).length > Object.keys(p.players).length) sfx.join();
    if (s.phase === p.phase) return;
    if (s.phase === "answer") sfx.fanfare();
    if (s.phase === "answersIn") sfx.ding();
    if (s.phase === "vote" || s.phase === "stageVote") sfx.reveal();
    if (s.phase === "stageReveal") {
      const q = s.stage?.prompt;
      if (q?.sweep !== null && q?.sweep !== undefined) setTimeout(sfx.win, 1400);
      else setTimeout(sfx.ding, 600);
    }
    if (s.phase === "reveal") {
      const r = s.round!;
      const m = r.matchups.find((x) => x.id === r.order[r.current]);
      if (m?.result?.sweep !== null && m?.result?.sweep !== undefined) setTimeout(sfx.win, 1400);
      else setTimeout(sfx.ding, 600);
    }
    if (s.phase === "scores") sfx.drumroll();
  }, [s, on]);
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${location.origin}/?code=${code}`;
  useEffect(() => {
    if (canvas.current) QRCode.toCanvas(canvas.current, joinUrl, { width: 300, margin: 1, color: { dark: "#1d1340", light: "#ffffff" } });
  }, [joinUrl]);

  const players = contestants(s);
  const crowd = audience(s);
  const host = actingHost(s);
  const size = players.length > 30 ? " crowd" : players.length > 10 ? " many" : "";
  const need = MIN_PLAYERS - players.length;
  const teams = s.settings.teamMode;

  return (
    <>
      <div className="tv-top">
        <Logo size="calc(var(--u) * 5.4)" />
      </div>
      <div className="lobby-tv">
        <div className="card join-card">
          <div className="label">JOIN AT</div>
          <div className="url">{location.host}</div>
          <div className="label" style={{ marginTop: "calc(var(--u) * 1)" }}>ROOM CODE</div>
          <div className="code-tiles">{code.split("").map((c, i) => <span key={i}>{c}</span>)}</div>
          <canvas ref={canvas} />
        </div>
        <div className="roster">
          <div className="roster-head">
            <span>{players.length === 0 ? (teams ? "Teams" : "Players") : `${players.length} ${teams ? (players.length === 1 ? "team" : "teams") : players.length === 1 ? "player" : "players"}`}</span>
          </div>
          {players.length === 0 ? (
            <div className="roster-empty">Waiting for the first {teams ? "team" : "player"}...</div>
          ) : (
            <div className={`roster-grid${size}`}>
              {players.map((p, i) => (
                <Sticker key={p.id} name={p.name} color={p.color} offline={!p.connected} tag={p.id === s.hostId ? "HOST" : undefined}
                  className="pop" style={{ ["--tilt" as string]: `${((i * 37) % 7) - 3}deg` }} />
              ))}
            </div>
          )}
          {crowd.length > 0 && (
            <div className="audience-row">
              <span>Audience</span>
              {crowd.map((p) => <Sticker key={p.id} name={p.name} color="#fff" offline={!p.connected} className="pop" />)}
            </div>
          )}
        </div>
      </div>
      <div className="tv-foot">
        <div className="status-pill">
          {players.length === 0 ? "First to join is the host" : need > 0 ? <>Need <b>{need}</b> more to start</> : host ? <><b>{s.players[host].name}</b> starts the game</> : "Ready"}
        </div>
      </div>
    </>
  );
}


// ------------------------------------------------------------------ the game

function Game({ s, code, now }: { s: GameView; code: string; now: () => number }) {
  const r = s.round;
  const st = s.stage;
  if (!r && !st) return null;
  const cur = r ? r.matchups.find((m) => m.id === r.order[r.current]) ?? null : null;
  const f = s.final;
  return (
    <>
      <div className="tv-top">
        <Logo size="calc(var(--u) * 3.6)" />
        <div className="room-chip">{location.host}<b>{code}</b></div>
      </div>
      {s.phase === "answer" && r && (
        <Writing s={s} now={now} title={`ROUND ${r.n}`} sub={`${timesPoints(r.n)}Answer on your phone!`} done={r.done} />
      )}
      {s.phase === "stageAnswer" && st && (
        <Writing s={s} now={now} title={`ROUND ${st.n}`} sub={`${timesPoints(st.n)}The players are writing...`} done={st.done} />
      )}
      {(s.phase === "stageVote" || s.phase === "stageReveal") && st?.prompt && <StageFace s={s} now={now} key={st.prompt.id} />}
      {s.phase === "finalAnswer" && f && (
        <Writing s={s} now={now} title="FINAL ROUND" done={f.done} prompt={f.prompt}
          sub={`${f.count > 1 ? "Three answers each!" : "Everyone answers!"} ${isStage(s)
            ? `Worth ${stageFinalPoints(s.settings).toLocaleString()} points.`
            : `${finalVotePoints(s.settings).toLocaleString()} points a vote.`}`} />
      )}
      {(s.phase === "finalVote" || s.phase === "finalReveal") && f && <FinalBoard s={s} now={now} />}
      {s.phase === "gameOver" && <Winner s={s} />}
      {s.phase === "answersIn" && <Banner text="Answers are in!" />}
      {s.phase === "approving" && <Banner text="Checking answers..." small={s.pending > 0 ? `${s.pending} to go` : undefined} />}
      {(s.phase === "vote" || s.phase === "reveal") && cur && <Face s={s} m={cur} now={now} key={cur.id} />}
      {s.phase === "scores" && <Scores s={s} />}
    </>
  );
}

function Banner({ text, small }: { text: string; small?: string }) {
  return (
    <div className="banner-wrap">
      <div className="banner pop">{text}</div>
      {small && <div className="banner-small">{small}</div>}
    </div>
  );
}

function useSeconds(s: GameView, now: () => number) {
  useTicker(s.deadline !== null, 200);
  return secondsLeft(now(), s.deadline, null);
}

function Writing({ s, now, title, sub, done: doneIds, prompt }: {
  s: GameView; now: () => number; title: string; sub: string; done: string[]; prompt?: string;
}) {
  const left = useSeconds(s, now);
  const people = contestants(s);
  const done = new Set(doneIds);
  const size = people.length > 20 ? " crowd" : people.length > 10 ? " many" : "";
  return (
    <div className="writing">
      <div className="writing-head">
        <div>
          <div className="round-title pop">{title}</div>
          <div className="round-sub">{sub}</div>
        </div>
        <TimerRing seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 11)" />
      </div>
      {prompt && <div className="card prompt-card pop" style={{ flex: "none" }}><PromptText text={prompt} /></div>}
      <div className={`roster-grid${size}`}>
        {people.map((p) => (
          <span key={p.id} className={`sticker writer${done.has(p.id) ? " done" : ""}`} style={{ background: done.has(p.id) ? p.color : "#fff" }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
            {done.has(p.id) && <span className="check">✓</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** One matchup: the prompt and two answers, then the votes, authors and points. */
function Face({ s, m, now }: { s: GameView; m: MatchupView; now: () => number }) {
  const left = useSeconds(s, now);
  const r = s.round!;
  const revealed = s.phase === "reveal" && !!m.result;
  const res = m.result;
  const counts = m.votes ? [m.votes[0].length, m.votes[1].length] : [0, 0];
  const total = counts[0] + counts[1];
  const winner = res ? (res.points[0] === res.points[1] ? null : res.points[0] > res.points[1] ? 0 : 1) : null;
  const voters = m.voters.map((id) => s.players[id]).filter(Boolean) as Player[];
  const voted = new Set(m.voted);
  return (
    <div className="face">
      <div className="face-top">
        <div className="matchup-count">{r.current + 1} / {r.order.length}</div>
        <div className="card prompt-card pop"><PromptText text={m.prompt} /></div>
        <div className="face-timer">{s.phase === "vote" && <TimerRing seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 8)" />}</div>
      </div>
      <div className="duel">
        {[0, 1].map((side) => {
          const text = m.answers?.[side] ?? null;
          const author = m.authors ? s.players[m.authors[side]] : null;
          const pct = total ? Math.round((counts[side] / total) * 100) : 0;
          const won = revealed && winner === side;
          return (
            <div key={side} className={`answer-col side${side}${revealed ? (won ? " won" : winner === null ? "" : " lost") : ""}`}>
              <div className={`card answer-card${text ? "" : " empty"}`}>
                <span>{text ?? "(no answer)"}</span>
                {revealed && res && !res.forfeit && total > 0 && <div className="pct">{pct}%</div>}
              </div>
              {revealed && res && (
                <div className="reveal-under">
                  {author && <Sticker name={author.name} color={author.color} className="author" />}
                  <div className="gain">+{res.points[side]}{m.help?.[side] && <span className="help-tag">HELP ME! ½</span>}</div>
                  <div className="vote-chips">
                    {(m.votes?.[side] ?? []).map((id) => s.players[id] && <span key={id} className="chip" style={{ background: s.players[id].color }}>{s.players[id].name}</span>)}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className="vs">VS</div>
      </div>
      {s.phase === "vote" && (
        <div className="voter-row">
          {voters.map((p) => <span key={p.id} className={`chip${voted.has(p.id) ? " in" : ""}`} style={{ background: voted.has(p.id) ? p.color : undefined }}>{p.name}</span>)}
        </div>
      )}
      {revealed && res?.forfeit !== null && res?.forfeit !== undefined && <div className="stamp-wrap"><div className="stamp">NO ANSWER!</div></div>}
      {revealed && res?.sweep !== null && res?.sweep !== undefined && (
        <>
          <div className="stamp-wrap"><div className="stamp sweep">CLEAN SWEEP!</div></div>
          <Confetti x={res.sweep === 0 ? 28 : 72} y={45} count={110} />
        </>
      )}
    </div>
  );
}

/** During the vote the TV pages through this many answers at a time (phones list them all). */
const FINAL_PAGE = 15;
const FINAL_PAGE_MS = 6000;

function FinalBoard({ s, now }: { s: GameView; now: () => number }) {
  const left = useSeconds(s, now);
  const f = s.final!;
  const revealed = s.phase === "finalReveal";
  const voters = f.voters.map((id) => s.players[id]).filter(Boolean) as Player[];
  const voted = new Set(f.voted);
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
  const cols = n <= 4 ? n : n <= 8 ? 4 : n <= 12 ? 4 : 5;
  const size = n <= 4 ? "" : n <= 8 ? " m" : " s";

  return (
    <div className="face">
      <div className="face-top">
        <div className="matchup-count">FINAL</div>
        <div className="card prompt-card pop"><PromptText text={f.prompt} /></div>
        <div className="face-timer">{!revealed && <TimerRing seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 8)" />}</div>
      </div>
      {revealed ? <FinalReveal s={s} /> : (
        <>
          <div className={`final-grid opts${size}`} key={page} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {showing.map((e, i) => (
              <div key={e.key} className="card final-card" style={{ animationDelay: `${i * 0.04}s` }}>
                <div className="final-line">{e.text}</div>
              </div>
            ))}
          </div>
          {paged && <div className="page-dots">{Array.from({ length: pages }, (_, i) => <i key={i} className={i === page ? "on" : ""} />)}</div>}
          {s.settings.mode === "stage" ? (
            <div className="vote-counter">{f.voteCount} <span>of {f.voterCount} voted</span></div>
          ) : (
            <div className="voter-row" style={{ marginTop: "auto" }}>
              {voters.map((p) => <span key={p.id} className={`chip${voted.has(p.id) ? " in" : ""}`} style={{ background: voted.has(p.id) ? p.color : undefined }}>{p.name}</span>)}
            </div>
          )}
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
      <div className="final-best">
        {best.map((e, i) => {
          const author = e.author ? s.players[e.author] : null;
          return (
            <div key={e.key} className={`card final-card${top > 0 && e.votes === top ? " best" : ""}`} style={{ animationDelay: `${(best.length - i) * 0.08}s` }}>
              <div className="final-line">{e.text}</div>
              <div className="final-foot">
                {author && <Sticker name={author.name} color={author.color} />}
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
            <div key={t.id} className="total-row" style={{ animationDelay: `${0.6 + i * 0.08}s` }}>
              <Sticker name={p.name} color={p.color} />
              <span className="spacer" />
              <span className="total-votes">{t.votes}</span>
              <span className="total-points">+{t.points}</span>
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
        <div className="round-title pop">{winners.length > 1 ? "WINNERS!" : "WINNER!"}</div>
        <div className="winner-names">
          {winners.map((w) => (
            <span key={w.id} className="sticker winner-sticker" style={{ background: w.color }}>{w.name}</span>
          ))}
        </div>
        <div className="winner-score">{winners[0]?.score ?? 0} points</div>
      </div>
      <ScoreList list={list} />
      <Confetti x={25} y={35} count={140} />
    </div>
  );
}

function Scores({ s }: { s: GameView }) {
  const r = (s.stage ?? s.round)!;
  const list = ranked(contestants(s));
  return (
    <div className="scores">
      <div className="round-title pop">SCORES</div>
      <ScoreList list={list} gained={r.gained} />
    </div>
  );
}

function ScoreList({ list, gained }: { list: (Player & { place: number })[]; gained?: Record<string, number> }) {
  const top = Math.max(1, ...list.map((p) => p.score));
  const twoCols = list.length > 10;
  return (
    <div className="scores-wrap">
      <div className={`score-list${twoCols ? " two" : ""}`} style={{ ["--rows" as string]: Math.ceil(list.length / 2) }}>
        {list.map((p, i) => (
          <div key={p.id} className="score-row" style={{ animationDelay: `${0.15 + (list.length - i) * 0.06}s` }}>
            <span className="place">{p.place}</span>
            <span className="bar-track">
              <span className="bar" style={{ width: `${Math.max(4, (p.score / top) * 100)}%`, background: p.color }}>
                <span className="bar-name">{p.name}</span>
              </span>
            </span>
            <span className="score-num">{p.score}</span>
            <span className="score-gain">{gained?.[p.id] ? `+${gained[p.id]}` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ stage show

function useQr(code: string, width: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${location.origin}/?code=${code}`;
  useEffect(() => {
    if (canvas.current) QRCode.toCanvas(canvas.current, joinUrl, { width, margin: 1, color: { dark: "#1d1340", light: "#ffffff" } });
  }, [joinUrl, width]);
  return canvas;
}

function StageLobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useQr(code, 420);
  const onStage = contestants(s);
  const volunteers = Object.values(s.players).filter((p) => p.audience && p.volunteer);
  return (
    <>
      <div className="tv-top">
        <Logo size="calc(var(--u) * 5.4)" />
        <div className="crowd-count"><b>{s.audienceOnline}</b> in the audience</div>
      </div>
      <div className="stage-lobby">
        <div className="card stage-join">
          <canvas ref={canvas} />
          <div className="stage-join-text">
            <div className="big-scan">Scan to vote!</div>
            <div className="label">OR GO TO</div>
            <div className="url">{location.host}</div>
            <div className="label">AND ENTER</div>
            <div className="code-tiles">{code.split("").map((c, i) => <span key={i}>{c}</span>)}</div>
          </div>
        </div>
        <div className="stage-cast">
          <div className="roster-head"><span>Playing tonight</span></div>
          {onStage.length === 0 ? <div className="roster-empty">The host picks 2 to 4 players...</div> : (
            <div className="cast-row">
              {onStage.map((p, i) => <Sticker key={p.id} name={p.name} color={p.color} className="pop cast" style={{ ["--tilt" as string]: `${i % 2 ? 3 : -3}deg` }} />)}
            </div>
          )}
          {volunteers.length > 0 && (
            <div className="audience-row">
              <span>Want to play:</span>
              {volunteers.map((p) => <Sticker key={p.id} name={p.name} color="#fff" className="pop" />)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** Stage shows keep a way in on screen the whole game. */
function JoinCorner({ s, code }: { s: GameView; code: string }) {
  const canvas = useQr(code, 220);
  return (
    <div className="join-corner">
      <canvas ref={canvas} />
      <div>
        <div className="jc-code">{code}</div>
        <div className="jc-url">{location.host}</div>
        <div className="jc-count"><b>{s.audienceOnline}</b> voting</div>
      </div>
    </div>
  );
}

const LETTERS = ["A", "B", "C", "D"];

/** One stage prompt: the answers lettered A-D, then vote shares, authors and points. */
function StageFace({ s, now }: { s: GameView; now: () => number }) {
  const left = useSeconds(s, now);
  const st = s.stage!;
  const q = st.prompt!;
  const revealed = s.phase === "stageReveal";
  const top = Math.max(0, ...q.answers.map((a) => a.votes ?? 0));
  const pct = (a: { votes: number | null }) => (q.total ? Math.round(((a.votes ?? 0) / q.total) * 100) : 0);
  const sweep = revealed && q.sweep !== null ? q.answers[q.sweep] : null;
  return (
    <div className="face">
      <div className="face-top">
        <div className="matchup-count">{st.current + 1} / {st.total}</div>
        <div className="card prompt-card pop"><PromptText text={q.prompt} /></div>
        <div className="face-timer">{!revealed && <TimerRing seconds={left} total={(s.clockMs ?? 1) / 1000} size="calc(var(--u) * 8)" />}</div>
      </div>
      <div className={`stage-answers n${q.answers.length}`}>
        {q.answers.map((a, i) => {
          const author = a.author ? s.players[a.author] : null;
          const won = revealed && top > 0 && a.votes === top;
          return (
            <div key={a.key} className={`stage-col c${a.key}${revealed ? (won ? " won" : " lost") : ""}`} style={{ animationDelay: `${0.2 + i * 0.2}s` }}>
              <div className="card stage-card">
                <span className="letter-badge">{LETTERS[a.key]}</span>
                <span className="stage-text">{a.text}</span>
                {revealed && <div className="share-bar"><i style={{ width: `${pct(a)}%` }} /></div>}
              </div>
              {revealed && (
                <div className="reveal-under">
                  <div className="share-line">
                    <span className="share-num">{pct(a)}%</span>
                    <span className="gain">+{a.points ?? 0}{a.help && <span className="help-tag">HELP ME! ½</span>}</span>
                  </div>
                  {author && <Sticker name={author.name} color={author.color} className="author" />}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!revealed && <div className="vote-counter">{q.voteCount} <span>of {q.voterCount} voted</span></div>}
      {sweep && (
        <>
          <div className="stamp-wrap"><div className="stamp sweep">{sweep.votes === q.total ? "CLEAN SWEEP!" : "LANDSLIDE!"}</div></div>
          <Confetti x={(100 / q.answers.length) * (sweep.key + 0.5)} y={45} count={110} />
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TvApp />);
