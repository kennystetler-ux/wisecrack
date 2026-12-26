// When the announcer talks, and about what (the words are in lines.ts). No audio here, so it can be tested.
import { contestants, isStage } from "../../../shared/engine";
import type { GameView } from "../../../shared/types";
import { LINES, type Moment } from "./lines";

/** What to say as a screen comes up: a line before its prompt is read, one after, or neither. */
export interface Talk { before: Moment | null; after: Moment | null }
const SILENT: Talk = { before: null, after: null };

/** What this screen calls for. `random` keeps the voting lines from turning up every time. */
export function talkFor(s: GameView, random: () => number = Math.random): Talk {
  const before = (m: Moment | null): Talk => ({ before: m, after: null });
  switch (s.phase) {
    case "answer":
    case "stageAnswer": {
      const n = (s.round ?? s.stage)?.n ?? 1;
      return before(n === 1 ? "start" : n === 2 ? "double" : n === 3 ? "triple" : null);
    }
    case "answersIn": return before("answers");
    case "vote":
    case "stageVote": {
      const vote: Moment = s.phase === "vote" ? "vote" : "stageVote";
      if (((s.round ?? s.stage)?.current ?? 0) === 0) return { before: null, after: vote };
      const roll = random();
      return roll < 0.35 ? before("next") : roll < 0.65 ? { before: null, after: vote } : SILENT;
    }
    case "reveal": return before(revealMoment(s, random));
    case "stageReveal": return before(stageRevealMoment(s, random));
    case "scores": return before("scores");
    case "finalAnswer": return before("last");
    case "finalVote": return before("finalVote");
    case "finalReveal": return before("finalResults");
    case "gameOver": {
      const scores = contestants(s).map((p) => p.score).sort((a, b) => b - a);
      return before(scores.length > 1 && scores[0] === scores[1] ? "tie" : "winner");
    }
    default: return SILENT;
  }
}

/** Ordinary results get a line this often; close ones, ties and sweeps always do. */
const REVEAL_ODDS = 0.6;

function revealMoment(s: GameView, random: () => number): Moment | null {
  const r = s.round;
  const m = r?.matchups.find((x) => x.id === r.order[r.current]);
  if (!m?.result || !m.votes || m.result.forfeit !== null) return null;
  const [a, b] = [m.votes[0].length, m.votes[1].length];
  if (a + b === 0) return null;
  if (m.result.sweep !== null) return "sweep";
  return pickReveal([a, b], !!m.help && (m.help[0] || m.help[1]), random);
}

function stageRevealMoment(s: GameView, random: () => number): Moment | null {
  const q = s.stage?.prompt;
  if (!q || q.answers.length < 2 || q.total === 0) return null;
  if (q.sweep !== null) return q.answers[q.sweep].votes === q.total ? "sweep" : "stageLandslide";
  return pickReveal(q.answers.map((a) => a.votes ?? 0), q.answers.some((a) => !!a.help), random);
}

/** By votes, not points: "Help me!" answers earn half, so the points can say otherwise. */
function pickReveal(votes: number[], helped: boolean, random: () => number): Moment | null {
  const [top, next] = votes.slice().sort((a, b) => b - a);
  if (top === next) return "split";
  if (helped && random() < 0.5) return "helped";
  if (top - next === 1) return "close";
  return random() < REVEAL_ODDS ? "reveal" : null;
}

/** How a screen is going, for `asideFor`. Times are in ms. */
export interface Lull {
  /** Since the screen came up. */
  elapsed: number;
  /** Since the announcer last finished talking on it. */
  quiet: number;
  /** On its clock, or null without one. */
  left: number | null;
  /** The asides already said on this screen. */
  said: Moment[];
}

/** Longest lines in a lobby before the announcer lets people get on with it. */
const LOBBY_LINES = 4;

/** Something to say while people are busy or waiting, or null to stay quiet. */
export function asideFor(s: GameView, t: Lull): Moment | null {
  const stage = isStage(s);
  const times = t.said.length;
  switch (s.phase) {
    case "lobby":
      return (times === 0 && t.elapsed > 1500) || (times > 0 && times < LOBBY_LINES && t.quiet > 40000) ? (stage ? "stageWelcome" : "welcome") : null;
    case "answer":
    case "stageAnswer":
    case "finalAnswer": {
      if (t.left === null || t.quiet < 2500) return null;
      const people = contestants(s).length;
      const waiting = people - ((s.final ?? s.round ?? s.stage)?.done.length ?? 0);
      if (waiting === 1) return people > 2 && t.left > 12000 && t.said.indexOf("hurry") < 0 ? "hurry" : null;
      const part = s.clockMs ? 1 - t.left / s.clockMs : 0;
      if (waiting < 1 || t.left < 20000 || t.quiet < 10000) return null;
      const writing: Moment = stage ? "stageWriting" : "writing";
      if (part > 0.3 && t.said.indexOf(writing) < 0) return writing;
      return part > 0.55 && (s.final || ((s.round ?? s.stage)?.n ?? 1) > 1) && t.said.indexOf("banter") < 0 ? "banter" : null;
    }
    case "approving":
      return (times === 0 && t.elapsed > 2500) || (times > 0 && times < 3 && t.quiet > 25000) ? "checking" : null;
    case "gameOver":
      return times === 0 && t.elapsed > 9000 && t.quiet > 4000 ? "goodbye" : null;
    default: return null;
  }
}

/** Lines that are only true sometimes. */
const ONLY_IF: Record<string, (s: GameView) => boolean> = {
  "Look at you all, up there in your little shells. I'm not crying. I've got something in my beady little eye.": (s) => contestants(s).length > 1,
  "Ooh, another one hatched! Everybody act casual. Don't tell them they have to be funny.": (s) => contestants(s).length > 1,
  "Look at the size of this crowd! I haven't seen this many faces since the county fair. I don't talk about the fair.": (s) => s.audienceOnline >= 20,
  // In a stage show the voters have nothing of their own up there.
  "No voting for yourself! The phone won't let you. I tried.": (s) => !isStage(s),
};
/** The lines that suit this game right now. */
export const linesFor = (moment: Moment, s: GameView): string[] =>
  (LINES[moment] as string[]).filter((l) => !ONLY_IF[l] || ONLY_IF[l](s));
/** For the tests: every condition has to belong to a real line. */
export const CONDITIONAL = Object.keys(ONLY_IF);
