// Game state shared by the room server and the screens.
import type { Deck } from "./prompts";

export interface Player {
  id: string;
  /** A person's name, or a team's name ("Grandma & Lily") in team mode. */
  name: string;
  color: string;
  joinedAt: number;
  connected: boolean;
  score: number;
  /** Joined after the game started: votes, doesn't answer. Becomes a player next game. */
  audience: boolean;
  /** Stage show: joined with one tap and no name. Never shown on the TV. */
  anon?: boolean;
  /** Stage show: asked to play ("I want to play"); the host picks from these. */
  volunteer?: boolean;
}

/** "party": everyone plays (living room). "stage": 2-4 contestants, the audience votes. */
export type Mode = "party" | "stage";

export type Tier = "all" | "10+";

export interface Settings {
  mode: Mode;
  /** Seconds to write answers. */
  answerSecs: number;
  /** Seconds to vote on each matchup. */
  voteSecs: number;
  /** "all": all-ages prompts only. "10+": all-ages plus 10+ prompts. */
  tier: Tier;
  /** The host approves each answer on their phone before it reaches the TV. */
  approval: boolean;
  /** 2-3 people share one phone and one name. */
  teamMode: boolean;
  /** With more than BIG_GAME players, only this many matchups per round are voted on the TV. */
  maxMatchups: number;
  /** Rounds before the final (each worth more than the last). */
  rounds: number;
  /** Game length: living room, each player answers 2 x this per round; stage, STAGE_PROMPTS x this per round. */
  laps: number;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "party",
  answerSecs: 90,
  voteSecs: 20,
  tier: "all",
  approval: true,
  teamMode: false,
  maxMatchups: 8,
  rounds: 3,
  laps: 1,
};

export const SETTING_LIMITS = {
  answerSecs: [30, 180],
  voteSecs: [10, 45],
  maxMatchups: [3, 15],
  rounds: [1, 3],
  laps: [1, 3],
} as const;

/** Above this many players, rounds show only `maxMatchups` matchups on the TV. */
export const BIG_GAME = 12;
export const MIN_PLAYERS = 3;
/** Players plus audience; a safety limit, not a game rule. */
export const MAX_PEOPLE = 100;
/** A stage show's crowd limit (one room). */
export const STAGE_MAX_PEOPLE = 500;
/** Contestants on stage. */
export const STAGE_MIN = 2;
export const STAGE_MAX = 4;
/** Prompts per stage round; every contestant answers each one. */
export const STAGE_PROMPTS = 3;
/** A stage answer with this share of the votes (and at least 2 votes) gets the sweep bonus. */
export const STAGE_SWEEP_SHARE = 0.9;
export const NAME_MAX = 14;
export const ANSWER_MAX = 60;

/** Points for winning every vote in a matchup, before the round multiplier. */
export const MATCHUP_POINTS = 1000;
/** Bonus for a clean sweep (every vote), before the round multiplier. */
export const SWEEP_BONUS = 250;
/** How long the TV shows each reveal before moving on (the host can skip ahead). */
export const REVEAL_MS = 7000;
export const SWEEP_REVEAL_MS = 9000;
/** A beat on the TV between the last answer and the first matchup: long enough for any of the announcer's `answers` lines. */
export const ANSWERS_IN_MS = 4000;
/** The scoreboard after rounds 1 and 2 moves on by itself after this (the host can go sooner). */
export const SCORES_MS = 12000;
/** Each final-round answer (there are three) is short. */
export const FINAL_ANSWER_MAX = 30;
export const FINAL_ANSWERS = 3;
/** Votes each person spreads in the final. */
export const FINAL_VOTES = 3;
export const FINAL_REVEAL_MS = 12000;

/** Bright, distinct colors that read with dark text on top. Assigned in join order. */
export const PLAYER_COLORS = [
  "#ffd23f", "#7dd3fc", "#fda4af", "#86efac", "#c4b5fd", "#fdba74",
  "#5eead4", "#f0abfc", "#bef264", "#fca5a5", "#93c5fd", "#fde68a",
];

export interface Prompt {
  id: string;
  text: string;
  round: "1" | "2" | "final";
  tier: Tier;
}

export interface Answer {
  text: string;
  at: number;
  /** Filled in by "Help me!": worth half points. */
  help?: boolean;
  /** Cleared for the TV: approved by the host, or approval isn't needed. */
  ok: boolean;
}

/** One prompt, two players, one vote. */
export interface Matchup {
  id: number;
  promptId: string;
  prompt: string;
  /** The announcer's recording of it (promptClip). */
  clip?: string;
  /** The two players who answer this prompt. */
  authors: [string, string];
  answers: [Answer | null, Answer | null];
  /** Voted on the TV. In big games the rest score without a vote. */
  onTv: boolean;
  /** Voter id -> the side they picked. */
  votes: Record<string, 0 | 1>;
  /** Set once the matchup is decided. */
  result: MatchupResult | null;
}

export interface MatchupResult {
  points: [number, number];
  /** The side that took every vote, if one did. */
  sweep: 0 | 1 | null;
  /** The side that won because the other didn't answer. */
  forfeit: 0 | 1 | null;
}

export interface Round {
  n: number;
  /** Points multiplier: the round number (round 1 x1, round 2 x2, round 3 x3). */
  mult: number;
  matchups: Matchup[];
  /** Matchup ids in the order the TV shows them. Set when answering ends. */
  order: number[];
  /** Index into `order` of the matchup on the TV. */
  current: number;
  /** Points each player gained this round. */
  gained: Record<string, number>;
}

export type Phase =
  | "lobby"
  /** Everyone writes answers on their phones. */
  | "answer"
  /** A beat after answering ends, before the first matchup. */
  | "answersIn"
  /** The host is checking answers before they go on the TV. */
  | "approving"
  /** One matchup on the TV; everyone but its two authors votes. */
  | "vote"
  /** The votes, authors and points for that matchup. */
  | "reveal"
  /** The scoreboard after a round. */
  | "scores"
  /** Stage show: the contestants answer this round's prompts. */
  | "stageAnswer"
  /** Stage show: the audience picks one answer to a prompt. */
  | "stageVote"
  /** Stage show: vote shares, who wrote what, points. */
  | "stageReveal"
  /** Final round: everyone answers the same prompt three times. */
  | "finalAnswer"
  /** Everyone spreads their votes across the final entries. */
  | "finalVote"
  /** Final votes, authors and points. */
  | "finalReveal"
  /** The winner, and the final standings. */
  | "gameOver";

/** One person's three answers to the final prompt. */
export interface FinalEntry {
  answers: string[];
  at: number;
  /** Used "Help me!" (on any line). */
  help?: boolean;
  /** Which lines "Help me!" filled in: votes for those are worth half. */
  helped?: boolean[];
  ok: boolean;
}

/** In the final, every answer is its own option to vote for. */
export interface FinalOption {
  /** "<player id>:<line>" */
  id: string;
  owner: string;
  text: string;
  /** Filled in by "Help me!": votes are worth half. */
  help: boolean;
}

export interface FinalRound {
  promptId: string;
  prompt: string;
  /** The announcer's recording of it (promptClip). */
  clip?: string;
  /** Answers each player writes: 3 when the prompt asks for three things, otherwise 1. */
  count: number;
  /** Entry owner id -> their answers. */
  entries: Record<string, FinalEntry>;
  /** Every answer as its own option, shuffled. Set when voting starts. */
  options: FinalOption[];
  /** Voter id -> the option ids they picked. */
  votes: Record<string, string[]>;
  /** Votes and points per option and per player, once decided. */
  result: {
    options: Record<string, { votes: number; points: number }>;
    players: Record<string, { votes: number; points: number }>;
  } | null;
}

/** Stage show: one prompt every contestant answers. */
export interface StagePrompt {
  id: number;
  promptId: string;
  prompt: string;
  /** The announcer's recording of it (promptClip). */
  clip?: string;
  /** Contestant id -> their answer. */
  answers: Record<string, Answer>;
  /** Contestants in the order the TV labels them A, B, C, D. Set when voting starts. */
  order: string[];
  /** Voter id -> the contestant they picked. */
  votes: Record<string, string>;
  result: { points: Record<string, number>; counts: Record<string, number>; total: number; sweep: string | null } | null;
}

export interface StageRound {
  n: number;
  mult: number;
  prompts: StagePrompt[];
  current: number;
  gained: Record<string, number>;
}

export interface GameState {
  code: string;
  seed: number;
  /** Advances each time the game draws a random number. */
  rng: number;
  /** Bumped on every change. */
  seq: number;
  phase: Phase;
  players: Record<string, Player>;
  /** The first person to join. Runs settings and Start. */
  hostId: string | null;
  settings: Settings;
  round: Round | null;
  /** Stage show rounds (instead of `round`). */
  stage: StageRound | null;
  final: FinalRound | null;
  /** When the current phase ends by itself (server time), or null. */
  deadline: number | null;
  /** How long the current phase's clock is, for timer rings. */
  clockMs: number | null;
  /** The prompts this game uses, picked at the start. */
  deck: Deck | null;
  /** Prompt ids this room has played, across games, so "play again" brings new ones. */
  seen?: string[];
}

// ------------------------------------------------------------ what screens see

export interface MatchupView {
  id: number;
  prompt: string;
  /** TV only: the announcer's recording. */
  clip?: string;
  onTv: boolean;
  /** Answer texts, once the matchup is on the TV or decided. */
  answers: [string | null, string | null] | null;
  /** Who wrote them: only after the reveal. */
  authors: [string, string] | null;
  /** Which side the viewer wrote, if any. */
  mine: 0 | 1 | null;
  /** Who has voted (not how), while voting. */
  voted: string[];
  /** Voters for each side, after the reveal. */
  votes: [string[], string[]] | null;
  /** The side the viewer voted for. */
  myVote: 0 | 1 | null;
  /** Everyone allowed to vote on it. */
  voters: string[];
  result: MatchupResult | null;
  /** Which sides used "Help me!", after the reveal. */
  help: [boolean, boolean] | null;
}

export interface RoundView {
  n: number;
  mult: number;
  order: number[];
  current: number;
  /** The TV gets every matchup (it reads the prompts ahead); a phone gets only the current one. */
  matchups: MatchupView[];
  /** Contestants who've answered everything. */
  done: string[];
  /** The viewer's prompts while answering. */
  mine: { id: number; prompt: string; answer: string | null }[];
  gained: Record<string, number>;
}

/** One answer in the final, as everyone votes on it. */
export interface FinalEntryView {
  /** Position in the shuffled list everyone sees. */
  key: number;
  text: string;
  /** Who wrote it: only after the reveal. */
  author: string | null;
  mine: boolean;
  votes: number | null;
  voters: string[] | null;
  points: number | null;
  /** Used "Help me!", after the reveal. */
  help: boolean | null;
}

/** An answer waiting for the host's OK. */
export interface ReviewItem {
  /** "m<matchup>:<side>" for a round answer, "f:<player>" for a final entry. */
  key: string;
  prompt: string;
  lines: string[];
  author: string;
}

export interface FinalView {
  prompt: string;
  clip?: string;
  /** Answers each player writes: 3 or 1. */
  count: number;
  /** Contestants who've sent their answers. */
  done: string[];
  /** The viewer's own answers, once sent. */
  mine: string[] | null;
  /** Every answer as its own option, once voting starts. */
  entries: FinalEntryView[];
  /** Each player's final-round votes and points, best first, after the reveal. */
  totals: { id: string; votes: number; points: number }[] | null;
  /** How many votes the viewer has to give (0 if none). */
  myVoteCount: number;
  /** Entry keys the viewer voted for. */
  myVotes: number[] | null;
  /** Who has voted, while voting. */
  voted: string[];
  /** Everyone who may vote. */
  voters: string[];
  /** How many have voted, and may vote (stage shows send counts, not names). */
  voteCount: number;
  voterCount: number;
}

export interface StageAnswerView {
  /** 0-3: A-D on the TV. */
  key: number;
  text: string;
  /** Who wrote it: only after the reveal. */
  author: string | null;
  mine: boolean;
  votes: number | null;
  points: number | null;
  help: boolean | null;
}

export interface StageView {
  n: number;
  mult: number;
  current: number;
  total: number;
  /** The prompt on the TV (voting or revealed). */
  prompt: { id: number; prompt: string; clip?: string; answers: StageAnswerView[]; myVote: number | null; voteCount: number; voterCount: number; sweep: number | null; total: number } | null;
  /** The viewer's prompts while contestants answer. */
  mine: { id: number; prompt: string; clip?: string; answer: string | null }[];
  /** Contestants who've answered everything. */
  done: string[];
  gained: Record<string, number>;
}

export type GameView = Omit<GameState, "seed" | "rng" | "round" | "stage" | "deck" | "final" | "seen"> & {
  round: RoundView | null;
  stage: StageView | null;
  final: FinalView | null;
  /** Stage show: people in the audience, and how many are connected. */
  audienceCount: number;
  audienceOnline: number;
  /** Answers waiting for the host's OK (only the host sees them). */
  review: ReviewItem[];
  /** How many answers are waiting, for everyone. */
  pending: number;
};

export type Action =
  /** `volunteer`: signed up at the stage players' link (/stageplayers). */
  | { type: "join"; playerId: string; name: string; volunteer?: boolean }
  | { type: "connect"; playerId: string }
  | { type: "disconnect"; playerId: string }
  | { type: "settings"; playerId: string; patch: Partial<Settings> }
  | { type: "kick"; playerId: string; targetId: string }
  /** The server adds the deck; phones send just the type. */
  | { type: "start"; playerId: string; deck?: Deck }
  /** `help`: fill in a pre-written answer instead (half points). */
  | { type: "answer"; playerId: string; matchupId: number; text: string; help?: boolean }
  | { type: "vote"; playerId: string; side: 0 | 1 }
  /** `help`: fill the blank lines with pre-written answers (half points). */
  | { type: "finalAnswer"; playerId: string; answers: string[]; help?: boolean }
  /** Host: these answers are fine. */
  | { type: "approve"; playerId: string; keys: string[] }
  /** Host: swap an answer (or one line of a final entry) for a silly safe one. */
  | { type: "replace"; playerId: string; key: string; line?: number }
  /** Stage show audience: "I want to play" (with a name), or take it back. */
  | { type: "volunteer"; playerId: string; name: string }
  | { type: "unvolunteer"; playerId: string }
  /** Stage show host: put someone on stage, or take them off. */
  | { type: "pick"; playerId: string; targetId: string; on: boolean }
  | { type: "stageAnswer"; playerId: string; promptId: number; text: string; help?: boolean }
  | { type: "stageVote"; playerId: string; key: number }
  /** Host, in the lobby: move someone between playing and watching. */
  | { type: "setAudience"; playerId: string; targetId: string; audience: boolean }
  | { type: "finalVote"; playerId: string; keys: number[] }
  /** Host: move on now (end a reveal or the scoreboard early). */
  | { type: "next"; playerId: string }
  | { type: "lobby"; playerId: string }
  | { type: "tick" };
