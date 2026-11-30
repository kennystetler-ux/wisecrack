// Messages between screens and the room server.
import type { Action, GameView } from "./types";

/** An action as a phone sends it: the server fills in playerId from the connection. */
export type ClientAction = Action extends infer A
  ? A extends { playerId: string } ? Omit<A, "playerId"> : never
  : never;

export type ClientMessage =
  /** `player`: joining from the stage players' link (/stageplayers), to be picked to play. */
  | { t: "join"; name: string; player?: boolean }
  | { t: "act"; action: ClientAction };
// Heartbeats are the plain text "ping"; the room's auto-response answers "pong" without waking it.

export type ServerMessage =
  | { t: "state"; state: GameView; you: string | null; serverNow: number }
  | { t: "error"; message: string }
  /** Rejoining by name: this phone now holds an existing seat. Reconnect as it. */
  | { t: "seat"; pid: string }
  | { t: "closed"; reason: string };

/** Room codes: four consonants, no look-alikes, so no accidental words. */
export const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
export const isRoomCode = (c: string) => /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(c);
