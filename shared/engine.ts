// The game rules: a pure reducer from (state, action, time) to the next state.
import {
  ANSWER_MAX, ANSWERS_IN_MS, BIG_GAME, DEFAULT_SETTINGS, FINAL_ANSWER_MAX, FINAL_ANSWERS, FINAL_REVEAL_MS,
  FINAL_VOTES, MATCHUP_POINTS, MAX_PEOPLE, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, REVEAL_MS, SCORES_MS, SETTING_LIMITS,
  STAGE_MAX, STAGE_MAX_PEOPLE, STAGE_MIN, STAGE_PROMPTS, STAGE_SWEEP_SHARE, SWEEP_BONUS, SWEEP_REVEAL_MS,
  type StagePrompt, type StageView,
  type Action, type FinalView, type GameState, type GameView, type Matchup, type MatchupView, type Player, type ReviewItem,
  type RoundView, type Settings,
} from "./types";
import { isBlocked } from "./wordfilter";
import { HELP_ANSWERS, HELP_SHORT } from "./safety";
import { asksForThree, fillPrompt, promptClip } from "./prompts";

const FAMILY_FRIENDLY = "Let's keep it family-friendly. Try different words.";

export function createGame(code: string, seed: number): GameState {
  return {
    code, seed, rng: 0, seq: 0, phase: "lobby", players: {}, hostId: null, settings: { ...DEFAULT_SETTINGS },
    round: null, stage: null, final: null, deadline: null, clockMs: null, deck: null,
  };
}

// ------------------------------------------------------------ who's who

export type Who = Pick<GameState, "players" | "hostId">;

/** People answering this game (not the audience), in join order. */
export const contestants = (s: Pick<GameState, "players">): Player[] =>
  Object.values(s.players).filter((p) => !p.audience).sort((a, b) => a.joinedAt - b.joinedAt);

export const audience = (s: Pick<GameState, "players">): Player[] =>
  Object.values(s.players).filter((p) => p.audience).sort((a, b) => a.joinedAt - b.joinedAt);

export const isStage = (s: Pick<GameState, "settings">) => s.settings.mode === "stage";

/**
 * Who can run the game right now: the host, or while the host's phone is offline
 * (locked, say), the longest-here contestant who is online, so the game never stalls.
 */
export function actingHost(s: Who): string | null {
  const host = s.hostId ? s.players[s.hostId] : undefined;
  if (host?.connected) return host.id;
  const stand = contestants(s).find((p) => p.connected);
  return stand?.id ?? host?.id ?? null;
}
export const isHost = (s: Who, id: string) => actingHost(s) === id;

export const cleanName = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
export const cleanAnswer = (raw: string, max = ANSWER_MAX) => raw.replace(/\s+/g, " ").trim().slice(0, max);
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
export const findByName = (s: Pick<GameState, "players">, name: string): Player | undefined =>
  Object.values(s.players).find((p) => sameName(p.name, cleanName(name)));

// ------------------------------------------------------------ the round

/** The matchup on the TV right now, if any. */
export function currentMatchup(s: Pick<GameState, "round">): Matchup | null {
  const r = s.round;
  if (!r || r.current >= r.order.length) return null;
  return r.matchups.find((m) => m.id === r.order[r.current]) ?? null;
}

/** Everyone who may vote on a matchup: all players and audience except its two authors. */
export const votersFor = (s: Pick<GameState, "players">, m: Matchup): string[] =>
  Object.values(s.players).filter((p) => !m.authors.includes(p.id)).map((p) => p.id);

/** A contestant has answered every prompt they were given. */
const answeredAll = (s: GameState, id: string) =>
  !!s.round && s.round.matchups.every((m) => m.authors.indexOf(id) < 0 || m.answers[m.authors.indexOf(id)] !== null);

/** The next server-side deadline (a clock running out), or null if nothing is timed. */
export function nextDeadline(s: GameState): number | null {
  return s.deadline;
}

/** Deterministic randomness from the room's seed, so a game can be replayed in tests. */
function random(s: GameState): number {
  let t = (s.seed + 0x6d2b79f5 * ++s.rng) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle<T>(s: GameState, a: T[]): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Names for a prompt's <ANYPLAYER> codes, shuffled: players other than the ones answering
 * it come first (it's funnier about someone else), then the rest.
 */
function namesFor(s: GameState, answering: string[]): string[] {
  const all = contestants(s);
  const others = shuffle(s, all.filter((p) => !answering.includes(p.id)));
  const them = shuffle(s, all.filter((p) => answering.includes(p.id)));
  return [...others, ...them].map((p) => p.name);
}

/** The prompts dealt for round n (1-based). */
const roundPrompts = (s: GameState, n: number) => s.deck?.rounds[n - 1] ?? [];

/**
 * Points climb every round: round n is worth n times round 1, and the final is worth one
 * step more than the last round. A living-room final pays per vote, sized so its total
 * (everyone spreads FINAL_VOTES votes) matches that step; a stage final splits a fixed prize.
 */
export const finalMult = (st: Settings) => st.rounds + 1;
export const finalVotePoints = (st: Settings) =>
  Math.round((MATCHUP_POINTS * finalMult(st) * st.laps) / FINAL_VOTES / 50) * 50;
export const stageFinalPoints = (st: Settings) => MATCHUP_POINTS * STAGE_PROMPTS * st.laps * finalMult(st);

const setClock = (s: GameState, now: number, ms: number | null) => {
  s.deadline = ms === null ? null : now + ms;
  s.clockMs = ms;
};

/**
 * Deals a round. Prompts go round a ring of the contestants: prompt i to players i and
 * i+1 (wrapping), so everyone answers two prompts and is in two matchups, for any count.
 * A longer game deals the ring again (`laps` times), reshuffled so opponents change.
 */
function startRound(s: GameState, n: number, now: number) {
  const prompts = roundPrompts(s, n);
  const laps = s.settings.laps;
  const matchups: Matchup[] = [];
  for (let lap = 0; lap < laps; lap++) {
    const people = shuffle(s, contestants(s).map((p) => p.id));
    const k = people.length;
    for (let i = 0; i < k; i++) {
      const id = matchups.length;
      const q = prompts[id % prompts.length];
      const authors: [string, string] = [people[i], people[(i + 1) % k]];
      matchups.push({
        id, promptId: q.id, prompt: fillPrompt(q.text, namesFor(s, authors)), clip: promptClip(q.text),
        authors, answers: [null, null], onTv: false, votes: {}, result: null,
      });
    }
  }
  s.round = { n, mult: n, matchups, order: [], current: 0, gained: {} };
  s.phase = "answer";
  // The answer time covers two prompts; more prompts get more time.
  setClock(s, now, s.settings.answerSecs * 1000 * laps);
}

/** Answering is over: choose what the TV shows, in a random order. */
function endAnswers(s: GameState, now: number) {
  const r = s.round!;
  const playable = shuffle(s, r.matchups.filter((m) => m.answers[0] || m.answers[1]));
  const shown = contestants(s).length > BIG_GAME ? playable.slice(0, s.settings.maxMatchups * s.settings.laps) : playable;
  for (const m of shown) m.onTv = true;
  // Answers that won't be on the TV don't need checking.
  for (const m of r.matchups) if (!m.onTv) for (const a of m.answers) if (a) a.ok = true;
  r.order = shown.map((m) => m.id);
  r.current = 0;
  if (r.order.length === 0) return finishRound(s, now);
  checkThenGo(s, now);
}

// ------------------------------------------------------------ answer approval

/** Answers that still need the host's OK before the TV can show them. */
export function pendingReview(s: GameState): ReviewItem[] {
  if (s.final && (s.phase === "finalAnswer" || s.phase === "approving")) {
    const f = s.final;
    return Object.entries(f.entries).filter(([, e]) => !e.ok)
      .sort((a, b) => a[1].at - b[1].at)
      .map(([id, e]) => ({ key: `f:${id}`, prompt: f.prompt, lines: e.answers, author: id }));
  }
  if (s.stage && (s.phase === "stageAnswer" || s.phase === "approving")) {
    const items: (ReviewItem & { at: number })[] = [];
    for (const p of s.stage.prompts) {
      for (const [id, a] of Object.entries(p.answers)) {
        if (!a.ok) items.push({ key: `s${p.id}:${id}`, prompt: p.prompt, lines: [a.text], author: id, at: a.at });
      }
    }
    return items.sort((a, b) => a.at - b.at).map(({ at: _at, ...item }) => item);
  }
  const r = s.round;
  if (!r || (s.phase !== "answer" && s.phase !== "approving")) return [];
  const items: (ReviewItem & { at: number })[] = [];
  for (const m of r.matchups) {
    m.answers.forEach((a, side) => {
      if (a && !a.ok) items.push({ key: `m${m.id}:${side}`, prompt: m.prompt, lines: [a.text], author: m.authors[side], at: a.at });
    });
  }
  return items.sort((a, b) => a.at - b.at).map(({ at: _at, ...item }) => item);
}

function setOk(s: GameState, key: string) {
  const sm = key.match(/^s(\d+):(.+)$/);
  if (sm) {
    const a = s.stage?.prompts.find((p) => p.id === Number(sm[1]))?.answers[sm[2]];
    if (a) a.ok = true;
    return;
  }
  const mm = key.match(/^m(\d+):([01])$/);
  if (mm) {
    const a = s.round?.matchups.find((x) => x.id === Number(mm[1]))?.answers[Number(mm[2])];
    if (a) a.ok = true;
    return;
  }
  const e = s.final?.entries[key.replace(/^f:/, "")];
  if (e) e.ok = true;
}

/** Answering is done: wait for the host to check what's left, then carry on. */
function checkThenGo(s: GameState, now: number) {
  if (pendingReview(s).length > 0) {
    s.phase = "approving";
    setClock(s, now, null);
    return;
  }
  if (s.final) return startFinalVote(s, now);
  s.phase = "answersIn";
  setClock(s, now, ANSWERS_IN_MS);
}

/** Pre-written answers: short ones for the final's three, full ones otherwise. */
const helpersFor = (count: number) => (count === 1 ? HELP_ANSWERS : HELP_SHORT);

/** Whether a new answer by `author` goes straight to the TV. */
const preApproved = (s: GameState, author: string) => !s.settings.approval || author === s.hostId;

function pick<T>(s: GameState, list: T[], not: T[] = []): T {
  const fresh = list.filter((x) => !not.includes(x));
  const from = fresh.length ? fresh : list;
  return from[Math.floor(random(s) * from.length)];
}

/** Puts the next matchup up for a vote, or straight to its result if only one side answered. */
function startMatchup(s: GameState, now: number) {
  const m = currentMatchup(s);
  if (!m) return finishRound(s, now);
  if (!m.answers[0] || !m.answers[1] || votersFor(s, m).length === 0) return decide(s, m, now);
  s.phase = "vote";
  setClock(s, now, s.settings.voteSecs * 1000);
}

/** Scores a matchup: share of the votes x 1000 (x round multiplier), plus a sweep bonus. */
function decide(s: GameState, m: Matchup, now: number) {
  const r = s.round!;
  const full = MATCHUP_POINTS * r.mult;
  const points: [number, number] = [0, 0];
  let sweep: 0 | 1 | null = null;
  let forfeit: 0 | 1 | null = null;
  if (!m.answers[0] || !m.answers[1]) {
    forfeit = m.answers[0] ? 0 : 1;
    if (m.answers[forfeit]) points[forfeit] = full;
  } else {
    const counts = [0, 0];
    for (const side of Object.values(m.votes)) counts[side]++;
    const total = counts[0] + counts[1];
    if (total > 0) {
      points[0] = Math.round((counts[0] / total) * full);
      points[1] = full - points[0];
      if (counts[0] === 0 || counts[1] === 0) {
        sweep = counts[0] ? 0 : 1;
        points[sweep] += SWEEP_BONUS * r.mult;
      }
    }
  }
  // "Help me!" answers earn half.
  for (const side of [0, 1] as const) if (m.answers[side]?.help) points[side] = Math.round(points[side] / 2);
  m.result = { points, sweep, forfeit };
  award(s, m.authors[0], points[0]);
  award(s, m.authors[1], points[1]);
  if (m.onTv) {
    s.phase = "reveal";
    setClock(s, now, sweep !== null ? SWEEP_REVEAL_MS : REVEAL_MS);
  }
}

function award(s: GameState, id: string, pts: number) {
  if (!pts) return;
  const p = s.players[id];
  if (p) p.score += pts;
  const gained = (s.stage ?? s.round)!.gained;
  gained[id] = (gained[id] ?? 0) + pts;
}

/** Big games: matchups that weren't on the TV score half points for each answer, no vote. */
function scoreOffscreen(s: GameState) {
  const r = s.round!;
  const half = (MATCHUP_POINTS / 2) * r.mult;
  for (const m of r.matchups) {
    if (m.onTv || m.result) continue;
    const points: [number, number] = [m.answers[0] ? half : 0, m.answers[1] ? half : 0];
    m.result = { points, sweep: null, forfeit: null };
    award(s, m.authors[0], points[0]);
    award(s, m.authors[1], points[1]);
  }
}

function finishRound(s: GameState, now: number) {
  scoreOffscreen(s);
  s.phase = "scores";
  setClock(s, now, SCORES_MS);
}

// ------------------------------------------------------------ the final round

/**
 * How many answers someone picks in the final: 3, or fewer if there aren't 3 they can
 * pick (never their own). Stage shows: the audience picks; contestants don't vote.
 */
export const finalVoteCount = (s: Pick<GameState, "final" | "settings" | "players">, voter: string): number => {
  const f = s.final;
  if (!f) return 0;
  if (isStage(s)) return s.players[voter]?.audience ? Math.min(FINAL_VOTES, f.options.length) : 0;
  return Math.min(FINAL_VOTES, f.options.filter((o) => o.owner !== voter).length);
};
const finalVoters = (s: GameState) => Object.keys(s.players).filter((id) => finalVoteCount(s, id) > 0);

function startFinal(s: GameState, now: number) {
  const q = s.deck?.final[0];
  if (!q) return gameOver(s, now);
  // Three answers only when the prompt asks for three things; otherwise one, like any prompt.
  const count = q.round === "final" || asksForThree(q.text) ? FINAL_ANSWERS : 1;
  s.final = { promptId: q.id, prompt: fillPrompt(q.text, namesFor(s, [])), clip: promptClip(q.text), count, entries: {}, options: [], votes: {}, result: null };
  s.phase = "finalAnswer";
  setClock(s, now, s.settings.answerSecs * 1000);
}

function startFinalVote(s: GameState, now: number) {
  const f = s.final!;
  // Every answer becomes its own option, shuffled so nobody can tell whose is whose.
  f.options = shuffle(s, Object.entries(f.entries).flatMap(([owner, e]) =>
    e.answers.map((text, line) => ({ id: `${owner}:${line}`, owner, text, help: !!e.helped?.[line] }))));
  if (f.options.length === 0) return gameOver(s, now);
  if (finalVoters(s).length === 0) return decideFinal(s, now);
  s.phase = "finalVote";
  setClock(s, now, s.settings.voteSecs * 2000);
}

/** Scores the final: each player gets the points their answers' votes earned. */
function decideFinal(s: GameState, now: number) {
  const f = s.final!;
  const options: Record<string, { votes: number; points: number }> = {};
  for (const o of f.options) options[o.id] = { votes: 0, points: 0 };
  for (const picks of Object.values(f.votes)) for (const id of picks) if (options[id]) options[id].votes++;
  const total = Object.values(options).reduce((n, r) => n + r.votes, 0);
  const players: Record<string, { votes: number; points: number }> = {};
  for (const id of Object.keys(f.entries)) players[id] = { votes: 0, points: 0 };
  for (const o of f.options) {
    const r = options[o.id];
    // Stage shows split a fixed prize by vote share (a big crowd would swamp per-vote points).
    const base = isStage(s) ? (total ? (r.votes / total) * stageFinalPoints(s.settings) : 0) : r.votes * finalVotePoints(s.settings);
    r.points = Math.round(base * (o.help ? 0.5 : 1));
    players[o.owner].votes += r.votes;
    players[o.owner].points += r.points;
  }
  for (const [id, t] of Object.entries(players)) if (s.players[id]) s.players[id].score += t.points;
  f.result = { options, players };
  s.phase = "finalReveal";
  setClock(s, now, FINAL_REVEAL_MS);
}

function gameOver(s: GameState, now: number) {
  s.phase = "gameOver";
  setClock(s, now, null);
}

/** The phase's clock ran out, or the host said "next". */
function advance(s: GameState, now: number) {
  switch (s.phase) {
    case "answer":
      return endAnswers(s, now);
    case "answersIn":
      return s.stage ? startStagePrompt(s, now) : startMatchup(s, now);
    case "stageAnswer":
      return checkThenGo(s, now);
    case "stageVote":
      return decideStage(s, now);
    case "stageReveal":
      s.stage!.current++;
      return startStagePrompt(s, now);
    case "vote":
      return decide(s, currentMatchup(s)!, now);
    case "reveal":
      s.round!.current++;
      return startMatchup(s, now);
    case "scores":
      if (s.stage) return s.stage.n < s.settings.rounds ? startStageRound(s, s.stage.n + 1, now) : startFinal(s, now);
      return s.round!.n < s.settings.rounds ? startRound(s, s.round!.n + 1, now) : startFinal(s, now);
    case "finalAnswer":
      return checkThenGo(s, now);
    case "finalVote":
      return decideFinal(s, now);
    case "finalReveal":
      return gameOver(s, now);
    default:
      return;
  }
}

/** Moves on early once nobody is left to act. */
function settle(s: GameState, now: number) {
  if (s.phase === "answer" && contestants(s).every((p) => answeredAll(s, p.id))) {
    endAnswers(s, now);
  } else if (s.phase === "vote") {
    const m = currentMatchup(s)!;
    const here = votersFor(s, m).filter((id) => s.players[id].connected);
    if (here.length > 0 && here.every((id) => m.votes[id] !== undefined)) decide(s, m, now);
  } else if (s.phase === "stageAnswer" && contestants(s).every((p) => s.stage!.prompts.every((q) => q.answers[p.id]))) {
    checkThenGo(s, now);
  } else if (s.phase === "stageVote") {
    const q = s.stage!.prompts[s.stage!.current];
    const here = stageVoters(s).filter((id) => s.players[id].connected);
    if (here.length > 0 && here.every((id) => q.votes[id] !== undefined)) decideStage(s, now);
  } else if (s.phase === "finalAnswer" && contestants(s).every((p) => s.final!.entries[p.id])) {
    checkThenGo(s, now);
  } else if (s.phase === "approving" && pendingReview(s).length === 0) {
    checkThenGo(s, now);
  } else if (s.phase === "finalVote") {
    const here = finalVoters(s).filter((id) => s.players[id].connected);
    if (here.length > 0 && here.every((id) => s.final!.votes[id])) decideFinal(s, now);
  }
}

function backToLobby(s: GameState) {
  for (const p of Object.values(s.players)) {
    p.score = 0;
    // Living room: everyone plays next game. Stage: the host's picks stay on stage.
    if (!isStage(s)) p.audience = false;
  }
  s.phase = "lobby";
  s.round = null;
  s.stage = null;
  s.final = null;
  s.deck = null;
  s.deadline = null;
  s.clockMs = null;
}

// ------------------------------------------------------------ the stage show

/** Everyone who votes in a stage show: the audience (contestants don't vote). */
export const stageVoters = (s: Pick<GameState, "players">): string[] =>
  Object.values(s.players).filter((p) => p.audience).map((p) => p.id);

/** Deals a stage round: every contestant answers the same STAGE_PROMPTS (x laps) prompts. */
function startStageRound(s: GameState, n: number, now: number) {
  const prompts = roundPrompts(s, n).slice(0, STAGE_PROMPTS * s.settings.laps);
  s.stage = {
    n,
    mult: n,
    prompts: prompts.map((q, i): StagePrompt => ({
      id: i, promptId: q.id, prompt: fillPrompt(q.text, namesFor(s, [])), clip: promptClip(q.text), answers: {}, order: [], votes: {}, result: null,
    })),
    current: 0,
    gained: {},
  };
  s.phase = "stageAnswer";
  // Three prompts take a little longer than a living-room round's two.
  setClock(s, now, s.settings.answerSecs * 1500 * s.settings.laps);
}

/** Puts the next prompt up for the audience, or ends the round. */
function startStagePrompt(s: GameState, now: number) {
  const st = s.stage!;
  const q = st.prompts[st.current];
  if (!q) {
    s.phase = "scores";
    setClock(s, now, SCORES_MS);
    return;
  }
  q.order = shuffle(s, Object.keys(q.answers));
  if (q.order.length === 0) {
    st.current++;
    return startStagePrompt(s, now);
  }
  if (q.order.length < 2 || stageVoters(s).length === 0) return decideStage(s, now);
  s.phase = "stageVote";
  setClock(s, now, s.settings.voteSecs * 1000);
}

/** Share of the audience's votes x 1000 (x round multiplier), plus a bonus for a landslide. */
function decideStage(s: GameState, now: number) {
  const st = s.stage!;
  const q = st.prompts[st.current];
  const full = MATCHUP_POINTS * st.mult;
  const counts: Record<string, number> = {};
  for (const id of q.order) counts[id] = 0;
  for (const id of Object.values(q.votes)) if (id in counts) counts[id]++;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const points: Record<string, number> = {};
  let sweep: string | null = null;
  if (q.order.length === 1) {
    points[q.order[0]] = full; // the only one who answered
  } else {
    for (const id of q.order) points[id] = total ? Math.round((counts[id] / total) * full) : 0;
    const top = q.order.reduce((a, b) => (counts[b] > counts[a] ? b : a), q.order[0]);
    if (total >= 2 && counts[top] / total >= STAGE_SWEEP_SHARE) {
      sweep = top;
      points[top] += SWEEP_BONUS * st.mult;
    }
  }
  for (const id of q.order) {
    if (q.answers[id]?.help) points[id] = Math.round(points[id] / 2);
    award(s, id, points[id]);
  }
  q.result = { points, counts, total, sweep };
  s.phase = "stageReveal";
  setClock(s, now, sweep ? SWEEP_REVEAL_MS : REVEAL_MS);
}

function stageView(s: GameState, viewer: string): StageView {
  const st = s.stage!;
  const q = st.prompts[st.current];
  const onTv = !!q && (s.phase === "stageVote" || s.phase === "stageReveal");
  const decided = !!q?.result;
  return {
    n: st.n,
    mult: st.mult,
    current: st.current,
    total: st.prompts.length,
    prompt: onTv ? {
      id: q.id,
      prompt: q.prompt,
      clip: viewer === "tv" ? q.clip : undefined,
      answers: q.order.map((id, key) => ({
        key,
        text: q.answers[id].text,
        author: decided ? id : null,
        mine: id === viewer,
        votes: decided ? q.result!.counts[id] : null,
        points: decided ? q.result!.points[id] : null,
        help: decided ? !!q.answers[id].help : null,
      })),
      myVote: q.votes[viewer] !== undefined ? q.order.indexOf(q.votes[viewer]) : null,
      voteCount: Object.keys(q.votes).length,
      voterCount: stageVoters(s).length,
      sweep: q.result?.sweep ? q.order.indexOf(q.result.sweep) : null,
      total: q.result?.total ?? Object.keys(q.votes).length,
    } : null,
    mine: s.phase === "stageAnswer" && !s.players[viewer]?.audience
      ? st.prompts.map((p) => ({ id: p.id, prompt: p.prompt, clip: viewer === "tv" ? p.clip : undefined, answer: p.answers[viewer]?.text ?? null }))
      : [],
    done: contestants(s).filter((p) => st.prompts.every((x) => x.answers[p.id])).map((p) => p.id),
    gained: st.gained,
  };
}

/**
 * Stage shows send each screen only the people it needs: the contestants, the host,
 * volunteers (for the host and the TV) and the viewer. Hundreds of nameless audience
 * phones would otherwise make every update huge.
 */
function visiblePlayers(s: GameState, viewer: string): GameState["players"] {
  if (!isStage(s)) return s.players;
  const wide = viewer === "tv" || isHost(s, viewer);
  const out: GameState["players"] = {};
  for (const p of Object.values(s.players)) {
    if (!p.audience || p.id === s.hostId || p.id === viewer || (wide && p.volunteer)) out[p.id] = p;
  }
  return out;
}

// ------------------------------------------------------------ what each screen sees

export function viewFor(s: GameState, viewer: string): GameView {
  const { seed: _seed, rng: _rng, deck: _deck, seen: _seen, round, stage, final, ...rest } = s;
  const review = pendingReview(s);
  const crowd = Object.values(s.players).filter((p) => p.audience);
  return {
    ...rest,
    players: visiblePlayers(s, viewer),
    round: round ? roundView(s, viewer) : null,
    stage: stage ? stageView(s, viewer) : null,
    final: final ? finalView(s, viewer) : null,
    review: isHost(s, viewer) ? review : [],
    pending: review.length,
    audienceCount: crowd.length,
    audienceOnline: crowd.filter((p) => p.connected).length,
  };
}

function finalView(s: GameState, viewer: string): FinalView {
  const f = s.final!;
  const decided = f.result !== null;
  const myPicks = f.votes[viewer] ?? null;
  const voting = s.phase === "finalVote";
  return {
    prompt: f.prompt,
    clip: viewer === "tv" ? f.clip : undefined,
    count: f.count,
    done: contestants(s).filter((p) => f.entries[p.id]).map((p) => p.id),
    mine: f.entries[viewer]?.answers ?? null,
    entries: f.options.map((o, key) => ({
      key,
      text: o.text,
      author: decided ? o.owner : null,
      mine: o.owner === viewer,
      votes: decided ? f.result!.options[o.id].votes : null,
      // Names of who picked it: living room only (a stage crowd would be hundreds).
      voters: decided && !isStage(s) ? Object.keys(f.votes).filter((v) => f.votes[v].includes(o.id)) : null,
      points: decided ? f.result!.options[o.id].points : null,
      help: decided ? o.help : null,
    })),
    totals: decided
      ? Object.entries(f.result!.players).map(([id, t]) => ({ id, ...t })).sort((a, b) => b.points - a.points)
      : null,
    myVoteCount: finalVoteCount(s, viewer),
    myVotes: myPicks ? myPicks.map((id) => f.options.findIndex((o) => o.id === id)) : null,
    voted: voting && !isStage(s) ? Object.keys(f.votes) : [],
    voters: voting && !isStage(s) ? finalVoters(s) : [],
    voteCount: Object.keys(f.votes).length,
    voterCount: voting ? finalVoters(s).length : 0,
  };
}

function roundView(s: GameState, viewer: string): RoundView {
  const r = s.round!;
  const cur = currentMatchup(s);
  const answering = s.phase === "answer";
  // A phone only ever shows the current matchup; the TV also reads the other prompts ahead.
  const sent = viewer === "tv" ? r.matchups : r.matchups.filter((m) => m.id === r.order[r.current]);
  const matchups: MatchupView[] = sent.map((m) => {
    const isCur = !!cur && cur.id === m.id && (s.phase === "vote" || s.phase === "reveal");
    const side = m.authors.indexOf(viewer);
    const myVote = m.votes[viewer];
    const shown = !answering && (isCur || m.result !== null);
    return {
      id: m.id,
      prompt: m.prompt,
      clip: viewer === "tv" ? m.clip : undefined,
      onTv: m.onTv,
      answers: shown ? [m.answers[0]?.text ?? null, m.answers[1]?.text ?? null] : null,
      authors: m.result ? m.authors : null,
      mine: side === 0 || side === 1 ? side : null,
      voted: isCur && s.phase === "vote" ? Object.keys(m.votes) : [],
      votes: m.result
        ? [Object.keys(m.votes).filter((id) => m.votes[id] === 0), Object.keys(m.votes).filter((id) => m.votes[id] === 1)]
        : null,
      myVote: myVote === 0 || myVote === 1 ? myVote : null,
      voters: isCur ? votersFor(s, m) : [],
      result: m.result,
      help: m.result ? [!!m.answers[0]?.help, !!m.answers[1]?.help] : null,
    };
  });
  return {
    n: r.n,
    mult: r.mult,
    order: r.order,
    current: r.current,
    matchups,
    done: contestants(s).filter((p) => answeredAll(s, p.id)).map((p) => p.id),
    mine: answering
      ? r.matchups
          .filter((m) => m.authors.includes(viewer))
          .map((m) => ({ id: m.id, prompt: m.prompt, answer: m.answers[m.authors.indexOf(viewer)]?.text ?? null }))
      : [],
    gained: r.gained,
  };
}

// ------------------------------------------------------------ the reducer

const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, Math.round(n)));

export interface Result { state: GameState; error?: string }

export function reduce(prev: GameState, action: Action, now: number): Result {
  const s = structuredClone(prev);
  const fail = (error: string): Result => ({ state: prev, error });
  const done = (): Result => {
    settle(s, now);
    s.seq = prev.seq + 1;
    return { state: s };
  };

  switch (action.type) {
    case "join": {
      const name = cleanName(action.name);
      // Stage shows: once there's a host, the audience joins with no name at all.
      if (!name && isStage(s) && s.hostId && !s.players[action.playerId]) {
        if (Object.keys(s.players).length >= STAGE_MAX_PEOPLE) return fail("This room is full.");
        s.players[action.playerId] = {
          id: action.playerId, name: "", color: "#ffffff", joinedAt: now, connected: true, score: 0, audience: true, anon: true,
        };
        return done();
      }
      if (!name) return fail("Type a name.");
      if (isBlocked(name)) return fail("Let's keep names family-friendly. Try another.");
      const me = s.players[action.playerId];
      const clash = findByName(s, name);
      if (clash && clash.id !== action.playerId) return fail(`Someone is already called ${clash.name}. Try another name.`);
      if (me) {
        me.name = name;
        me.anon = false;
        me.connected = true;
        // An audience phone that opens the players' link signs up to play.
        if (action.volunteer && isStage(s) && me.audience && s.phase === "lobby") me.volunteer = true;
        return done();
      }
      if (Object.keys(s.players).length >= (isStage(s) ? STAGE_MAX_PEOPLE : MAX_PEOPLE)) return fail("This room is full.");
      const n = Object.keys(s.players).length;
      s.players[action.playerId] = {
        id: action.playerId,
        name,
        color: PLAYER_COLORS[n % PLAYER_COLORS.length],
        joinedAt: now,
        connected: true,
        score: 0,
        // Stage shows: everyone starts in the audience; the host picks who plays.
        audience: s.phase !== "lobby" || (isStage(s) && !!s.hostId),
        // Signed up at the players' link: on the host's list to pick from.
        volunteer: action.volunteer && isStage(s) && !!s.hostId && s.phase === "lobby" ? true : undefined,
      };
      if (!s.hostId && s.phase === "lobby") s.hostId = action.playerId;
      return done();
    }

    case "connect":
    case "disconnect": {
      const p = s.players[action.playerId];
      if (!p) return { state: prev };
      const on = action.type === "connect";
      if (p.connected === on) return { state: prev };
      p.connected = on;
      return done();
    }

    case "settings": {
      if (!isHost(s, action.playerId)) return fail("Only the host can change settings.");
      if (s.phase !== "lobby") return fail("Settings can only change before the game starts.");
      const p = action.patch;
      const next: Settings = { ...s.settings };
      if (typeof p.answerSecs === "number") next.answerSecs = clamp(p.answerSecs, SETTING_LIMITS.answerSecs);
      if (typeof p.voteSecs === "number") next.voteSecs = clamp(p.voteSecs, SETTING_LIMITS.voteSecs);
      if (typeof p.maxMatchups === "number") next.maxMatchups = clamp(p.maxMatchups, SETTING_LIMITS.maxMatchups);
      if (typeof p.rounds === "number") next.rounds = clamp(p.rounds, SETTING_LIMITS.rounds);
      if (typeof p.laps === "number") next.laps = clamp(p.laps, SETTING_LIMITS.laps);
      if (p.tier === "all" || p.tier === "10+") next.tier = p.tier;
      if (typeof p.approval === "boolean") next.approval = p.approval;
      if (typeof p.teamMode === "boolean") next.teamMode = p.teamMode;
      if ((p.mode === "party" || p.mode === "stage") && p.mode !== s.settings.mode) {
        next.mode = p.mode;
        // To a stage show: everyone (the host too) starts in the audience. Back to the
        // living room: everyone with a name plays.
        for (const pl of Object.values(s.players)) {
          pl.audience = p.mode === "stage" ? true : !!pl.anon;
          pl.volunteer = false;
        }
      }
      s.settings = next;
      return done();
    }

    case "kick": {
      if (!isHost(s, action.playerId)) return fail("Only the host can remove people.");
      if (s.phase !== "lobby") return fail("People can only be removed in the lobby.");
      if (action.targetId === action.playerId) return fail("You can't remove yourself.");
      if (!s.players[action.targetId]) return { state: prev };
      delete s.players[action.targetId];
      if (s.hostId === action.targetId) s.hostId = action.playerId;
      return done();
    }

    case "start": {
      if (!isHost(s, action.playerId)) return fail("Only the host can start the game.");
      if (s.phase !== "lobby") return fail("The game has already started.");
      const onStage = contestants(s).length;
      if (isStage(s) && (onStage < STAGE_MIN || onStage > STAGE_MAX)) return fail(`Pick ${STAGE_MIN} to ${STAGE_MAX} people to play.`);
      if (!isStage(s) && onStage < MIN_PLAYERS) return fail(`You need at least ${MIN_PLAYERS} players.`);
      if (!action.deck || !action.deck.rounds[0]?.length) return fail("The prompt bank is empty. Add prompts at /admin.");
      s.deck = action.deck;
      const ids = [...action.deck.rounds.flat(), ...action.deck.final].map((q) => q.id);
      s.seen = Array.from(new Set([...(s.seen ?? []), ...ids])).slice(-600);
      for (const p of Object.values(s.players)) p.score = 0;
      if (isStage(s)) startStageRound(s, 1, now);
      else startRound(s, 1, now);
      return done();
    }

    case "answer": {
      if (s.phase !== "answer" || !s.round) return fail("Answering is over.");
      const m = s.round.matchups.find((x) => x.id === action.matchupId);
      const side = m ? m.authors.indexOf(action.playerId) : -1;
      if (!m || side < 0) return fail("That isn't your prompt.");
      if (m.answers[side]) return fail("You already answered that one.");
      if (action.help) {
        const other = m.answers[1 - side]?.text;
        m.answers[side] = { text: pick(s, HELP_ANSWERS, other ? [other] : []), at: now, help: true, ok: true };
        return done();
      }
      const text = cleanAnswer(String(action.text ?? ""));
      if (!text) return fail("Type an answer first.");
      if (isBlocked(text)) return fail(FAMILY_FRIENDLY);
      m.answers[side] = { text, at: now, ok: preApproved(s, action.playerId) };
      return done();
    }

    case "vote": {
      if (s.phase !== "vote") return fail("Voting is closed.");
      const m = currentMatchup(s)!;
      if (m.authors.includes(action.playerId)) return fail("You can't vote on your own answer.");
      if (m.votes[action.playerId] !== undefined) return fail("You already voted.");
      if (action.side !== 0 && action.side !== 1) return fail("Pick an answer.");
      m.votes[action.playerId] = action.side;
      return done();
    }

    case "finalAnswer": {
      if (s.phase !== "finalAnswer" || !s.final) return fail("Answering is over.");
      const me = s.players[action.playerId];
      if (!me || me.audience) return fail("You're in the audience this game.");
      if (s.final.entries[action.playerId]) return fail("You already answered.");
      const n = s.final.count;
      const given = Array.isArray(action.answers) ? action.answers : [];
      const answers = Array.from({ length: n }, (_, i) => cleanAnswer(String(given[i] ?? ""), n === 1 ? ANSWER_MAX : FINAL_ANSWER_MAX));
      if (answers.some((a) => a && isBlocked(a))) return fail(FAMILY_FRIENDLY);
      const typed = answers.filter(Boolean);
      const helped = answers.map(() => false);
      if (action.help) {
        // Fill the blanks; votes for the filled-in lines earn half.
        for (let i = 0; i < answers.length; i++) {
          if (answers[i]) continue;
          answers[i] = pick(s, helpersFor(n), answers);
          helped[i] = true;
        }
      } else if (typed.length < n) {
        return fail(n === 1 ? "Type an answer first." : `Fill in all ${n} answers.`);
      }
      // Pre-written lines need no checking; anything typed does.
      const ok = preApproved(s, action.playerId) || (action.help === true && typed.length === 0);
      s.final.entries[action.playerId] = { answers, at: now, help: helped.some(Boolean) || undefined, helped, ok };
      return done();
    }

    case "approve": {
      if (!isHost(s, action.playerId)) return fail("Only the host checks answers.");
      const keys = new Set(Array.isArray(action.keys) ? action.keys : []);
      let changed = false;
      for (const item of pendingReview(s)) {
        if (!keys.has(item.key)) continue;
        setOk(s, item.key);
        changed = true;
      }
      if (!changed) return { state: prev };
      return done();
    }

    case "replace": {
      if (!isHost(s, action.playerId)) return fail("Only the host checks answers.");
      const key = String(action.key ?? "");
      const mm = key.match(/^m(\d+):([01])$/);
      if (mm && s.round) {
        const m = s.round.matchups.find((x) => x.id === Number(mm[1]));
        const side = Number(mm[2]) as 0 | 1;
        const a = m?.answers[side];
        if (!m || !a || a.ok) return fail("That answer was already checked.");
        const other = m.answers[1 - side]?.text;
        m.answers[side] = { text: pick(s, HELP_ANSWERS, other ? [other, a.text] : [a.text]), at: a.at, ok: true };
        return done();
      }
      const sm = key.match(/^s(\d+):(.+)$/);
      if (sm && s.stage) {
        const q = s.stage.prompts.find((x) => x.id === Number(sm[1]));
        const a = q?.answers[sm[2]];
        if (!q || !a || a.ok) return fail("That answer was already checked.");
        const others = Object.values(q.answers).map((x) => x.text);
        q.answers[sm[2]] = { text: pick(s, HELP_ANSWERS, others), at: a.at, ok: true };
        return done();
      }
      const fm = key.match(/^f:(.+)$/);
      const e = fm && s.final ? s.final.entries[fm[1]] : undefined;
      if (!e || e.ok) return fail("That answer was already checked.");
      const line = action.line;
      if (typeof line === "number" && line >= 0 && line < e.answers.length) {
        // One line swapped; the host still approves the entry.
        e.answers[line] = pick(s, helpersFor(s.final!.count), e.answers);
        if (e.helped) e.helped[line] = false;
      } else {
        for (let i = 0; i < e.answers.length; i++) e.answers[i] = pick(s, helpersFor(s.final!.count), e.answers);
        e.helped = e.answers.map(() => false);
        e.ok = true;
      }
      return done();
    }

    case "setAudience": {
      if (!isHost(s, action.playerId)) return fail("Only the host can do that.");
      if (s.phase !== "lobby") return fail("You can only move people in the lobby.");
      const p = s.players[action.targetId];
      if (!p) return { state: prev };
      if (p.audience === !!action.audience) return { state: prev };
      p.audience = !!action.audience;
      return done();
    }

    case "finalVote": {
      if (s.phase !== "finalVote" || !s.final) return fail("Voting is closed.");
      const f = s.final;
      if (f.votes[action.playerId]) return fail("You already voted.");
      const want = finalVoteCount(s, action.playerId);
      if (want === 0) return fail("There's nothing for you to vote on.");
      const keys = Array.isArray(action.keys) ? action.keys : [];
      const picks = Array.from(new Set(keys)).map((k) => f.options[k]);
      if (picks.length !== want || picks.some((o) => !o)) return fail(want === 1 ? "Pick an answer." : `Pick ${want} answers.`);
      if (picks.some((o) => o.owner === action.playerId)) return fail("You can't vote for your own answers.");
      f.votes[action.playerId] = picks.map((o) => o.id);
      return done();
    }

    case "volunteer": {
      const me = s.players[action.playerId];
      if (!isStage(s) || !me || !me.audience) return fail("Only the audience can volunteer.");
      if (s.phase !== "lobby") return fail("You can volunteer before the next game starts.");
      const name = cleanName(String(action.name ?? ""));
      if (!name) return fail("Type your name.");
      if (isBlocked(name)) return fail("Let's keep names family-friendly. Try another.");
      const clash = findByName(s, name);
      if (clash && clash.id !== me.id) return fail(`Someone is already called ${clash.name}. Try another name.`);
      me.name = name;
      me.anon = false;
      me.volunteer = true;
      if (me.color === "#ffffff") me.color = PLAYER_COLORS[Object.values(s.players).filter((p) => !p.anon).length % PLAYER_COLORS.length];
      return done();
    }

    case "unvolunteer": {
      const me = s.players[action.playerId];
      if (!me?.volunteer || !me.audience) return { state: prev };
      me.volunteer = false;
      return done();
    }

    case "pick": {
      if (!isHost(s, action.playerId)) return fail("Only the host picks who plays.");
      if (s.phase !== "lobby") return fail("You can only pick players before the game starts.");
      const t = s.players[action.targetId];
      if (!t || t.anon) return fail("They need to tap \"I want to play\" first.");
      if (action.on) {
        if (!t.audience) return { state: prev };
        if (contestants(s).length >= STAGE_MAX) return fail(`Up to ${STAGE_MAX} people can play.`);
        t.audience = false;
        t.volunteer = false;
      } else {
        if (t.audience) return { state: prev };
        t.audience = true;
      }
      return done();
    }

    case "stageAnswer": {
      if (s.phase !== "stageAnswer" || !s.stage) return fail("Answering is over.");
      const me = s.players[action.playerId];
      if (!me || me.audience) return fail("You're in the audience.");
      const q = s.stage.prompts.find((x) => x.id === action.promptId);
      if (!q) return fail("That isn't one of your prompts.");
      if (q.answers[me.id]) return fail("You already answered that one.");
      if (action.help) {
        q.answers[me.id] = { text: pick(s, HELP_ANSWERS, Object.values(q.answers).map((a) => a.text)), at: now, help: true, ok: true };
        return done();
      }
      const text = cleanAnswer(String(action.text ?? ""));
      if (!text) return fail("Type an answer first.");
      if (isBlocked(text)) return fail(FAMILY_FRIENDLY);
      q.answers[me.id] = { text, at: now, ok: preApproved(s, me.id) };
      return done();
    }

    case "stageVote": {
      if (s.phase !== "stageVote" || !s.stage) return fail("Voting is closed.");
      const me = s.players[action.playerId];
      if (!me?.audience) return fail("The audience votes on this one.");
      const q = s.stage.prompts[s.stage.current];
      if (q.votes[me.id] !== undefined) return fail("You already voted.");
      const pickId = q.order[action.key];
      if (!pickId) return fail("Pick an answer.");
      q.votes[me.id] = pickId;
      return done();
    }

    case "next": {
      if (!isHost(s, action.playerId)) return fail("Only the host can do that.");
      if (s.phase === "gameOver") {
        backToLobby(s);
        return done();
      }
      if (s.phase === "lobby") return { state: prev };
      advance(s, now);
      return done();
    }

    case "lobby": {
      if (!isHost(s, action.playerId)) return fail("Only the host can do that.");
      if (s.phase === "lobby") return { state: prev };
      backToLobby(s);
      return done();
    }

    case "tick": {
      if (s.deadline === null || now < s.deadline) return { state: prev };
      advance(s, now);
      return done();
    }
  }
}
