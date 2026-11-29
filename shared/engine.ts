// The game rules: a pure reducer from (state, action, time) to the next state.
import {
  DEFAULT_SETTINGS, MAX_PEOPLE, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, SETTING_LIMITS,
  type Action, type GameState, type GameView, type Player, type Settings,
} from "./types";

export function createGame(code: string, seed: number): GameState {
  return { code, seed, seq: 0, phase: "lobby", players: {}, hostId: null, settings: { ...DEFAULT_SETTINGS } };
}

export type Who = Pick<GameState, "players" | "hostId">;

/** People answering this game (not the audience), in join order. */
export const contestants = (s: Pick<GameState, "players">): Player[] =>
  Object.values(s.players).filter((p) => !p.audience).sort((a, b) => a.joinedAt - b.joinedAt);

export const audience = (s: Pick<GameState, "players">): Player[] =>
  Object.values(s.players).filter((p) => p.audience).sort((a, b) => a.joinedAt - b.joinedAt);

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
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
export const findByName = (s: Pick<GameState, "players">, name: string): Player | undefined =>
  Object.values(s.players).find((p) => sameName(p.name, cleanName(name)));

/** The next server-side deadline (a clock running out), or null if nothing is timed. */
export function nextDeadline(_s: GameState): number | null {
  return null;
}

export function viewFor(s: GameState, _viewer: string): GameView {
  const { seed: _seed, ...view } = s;
  return view;
}

const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, Math.round(n)));

export interface Result { state: GameState; error?: string }

export function reduce(prev: GameState, action: Action, now: number): Result {
  const s = structuredClone(prev);
  const fail = (error: string): Result => ({ state: prev, error });
  const done = (): Result => {
    s.seq = prev.seq + 1;
    return { state: s };
  };

  switch (action.type) {
    case "join": {
      const name = cleanName(action.name);
      if (!name) return fail("Type a name.");
      const me = s.players[action.playerId];
      const clash = findByName(s, name);
      if (clash && clash.id !== action.playerId) return fail(`Someone is already called ${clash.name}. Try another name.`);
      if (me) {
        me.name = name;
        me.connected = true;
        return done();
      }
      if (Object.keys(s.players).length >= MAX_PEOPLE) return fail("This room is full.");
      const n = Object.keys(s.players).length;
      s.players[action.playerId] = {
        id: action.playerId,
        name,
        color: PLAYER_COLORS[n % PLAYER_COLORS.length],
        joinedAt: now,
        connected: true,
        score: 0,
        audience: s.phase !== "lobby",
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
      if (p.tier === "all" || p.tier === "10+") next.tier = p.tier;
      if (typeof p.approval === "boolean") next.approval = p.approval;
      if (typeof p.teamMode === "boolean") next.teamMode = p.teamMode;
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
      if (contestants(s).length < MIN_PLAYERS) return fail(`You need at least ${MIN_PLAYERS} players.`);
      return fail("Rounds are coming in step 2.");
    }

    case "tick":
      return { state: prev };
  }
}
