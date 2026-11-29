// Game state shared by the room server and the screens.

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
}

export type Tier = "all" | "10+";

export interface Settings {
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
}

export const DEFAULT_SETTINGS: Settings = {
  answerSecs: 90,
  voteSecs: 20,
  tier: "all",
  approval: true,
  teamMode: false,
  maxMatchups: 8,
};

export const SETTING_LIMITS = {
  answerSecs: [30, 180],
  voteSecs: [10, 45],
  maxMatchups: [3, 15],
} as const;

/** Above this many players, rounds show only `maxMatchups` matchups on the TV. */
export const BIG_GAME = 12;
export const MIN_PLAYERS = 3;
/** Players plus audience; a safety limit, not a game rule. */
export const MAX_PEOPLE = 100;
export const NAME_MAX = 14;

/** Bright, distinct colors that read with dark text on top. Assigned in join order. */
export const PLAYER_COLORS = [
  "#ffd23f", "#7dd3fc", "#fda4af", "#86efac", "#c4b5fd", "#fdba74",
  "#5eead4", "#f0abfc", "#bef264", "#fca5a5", "#93c5fd", "#fde68a",
];

export type Phase = "lobby";

export interface GameState {
  code: string;
  seed: number;
  /** Bumped on every change. */
  seq: number;
  phase: Phase;
  players: Record<string, Player>;
  /** The first person to join. Runs settings and Start. */
  hostId: string | null;
  settings: Settings;
}

/** What one screen is allowed to see. */
export type GameView = Omit<GameState, "seed">;

export type Action =
  | { type: "join"; playerId: string; name: string }
  | { type: "connect"; playerId: string }
  | { type: "disconnect"; playerId: string }
  | { type: "settings"; playerId: string; patch: Partial<Settings> }
  | { type: "kick"; playerId: string; targetId: string }
  | { type: "start"; playerId: string }
  | { type: "tick" };
