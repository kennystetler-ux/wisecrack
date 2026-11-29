import { describe, expect, it } from "vitest";
import { actingHost, createGame, reduce } from "../shared/engine";
import type { Action, GameState } from "../shared/types";

let clock = 1_000_000;
function act(s: GameState, a: Action, advance = 10): GameState {
  clock += advance;
  const r = reduce(s, a, clock);
  if (r.error) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
}
const join = (s: GameState, id: string, name = id) => act(s, { type: "join", playerId: id, name });

describe("lobby", () => {
  it("makes the first person the host and gives everyone a color", () => {
    let s = createGame("TEST", 1);
    s = join(s, "a1234567", "Kenny");
    s = join(s, "b1234567", "Lily");
    expect(s.hostId).toBe("a1234567");
    expect(s.players.b1234567.color).not.toBe(s.players.a1234567.color);
    expect(s.players.a1234567.audience).toBe(false);
  });

  it("refuses a name that's already taken, ignoring case and spaces", () => {
    let s = join(createGame("TEST", 1), "a1234567", "Kenny");
    const r = reduce(s, { type: "join", playerId: "b1234567", name: "  kenny " }, clock);
    expect(r.error).toMatch(/already called Kenny/);
  });

  it("lets a connected contestant stand in while the host's phone is offline", () => {
    let s = createGame("TEST", 1);
    s = join(s, "a1234567");
    s = join(s, "b1234567");
    s = act(s, { type: "disconnect", playerId: "a1234567" });
    expect(actingHost(s)).toBe("b1234567");
    s = act(s, { type: "settings", playerId: "b1234567", patch: { answerSecs: 60 } });
    expect(s.settings.answerSecs).toBe(60);
    s = act(s, { type: "connect", playerId: "a1234567" });
    expect(actingHost(s)).toBe("a1234567");
  });

  it("clamps settings and only lets the host change them", () => {
    let s = join(join(createGame("TEST", 1), "a1234567"), "b1234567");
    expect(reduce(s, { type: "settings", playerId: "b1234567", patch: { voteSecs: 30 } }, clock).error).toBeTruthy();
    s = act(s, { type: "settings", playerId: "a1234567", patch: { voteSecs: 999, tier: "10+", approval: false } });
    expect(s.settings).toMatchObject({ voteSecs: 45, tier: "10+", approval: false });
  });

  it("lets the host remove someone", () => {
    let s = join(join(createGame("TEST", 1), "a1234567"), "b1234567");
    s = act(s, { type: "kick", playerId: "a1234567", targetId: "b1234567" });
    expect(s.players.b1234567).toBeUndefined();
  });

  it("needs three players to start", () => {
    let s = join(join(createGame("TEST", 1), "a1234567"), "b1234567");
    expect(reduce(s, { type: "start", playerId: "a1234567", deck: buildDeck(SEED_PROMPTS, 2, "all", Math.random) }, clock).error).toMatch(/at least 3/);
  });
});

// ------------------------------------------------------------ a round

import { buildDeck, SEED_PROMPTS } from "../shared/prompts";
import { currentMatchup, viewFor, contestants } from "../shared/engine";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `player${String(i).padStart(3, "0")}`);
function startedGame(n: number, settings: Partial<GameState["settings"]> = {}): GameState {
  let s = createGame("TEST", 7);
  for (const id of ids(n)) s = join(s, id);
  if (Object.keys(settings).length) s = act(s, { type: "settings", playerId: ids(n)[0], patch: settings });
  let i = 0;
  const deck = buildDeck(SEED_PROMPTS, n, "all", () => ((i = (i * 9301 + 49297) % 233280) / 233280));
  return act(s, { type: "start", playerId: ids(n)[0], deck });
}
function answerAll(s: GameState): GameState {
  for (const m of s.round!.matchups) for (const a of m.authors) s = act(s, { type: "answer", playerId: a, matchupId: m.id, text: `${a} on ${m.id}` });
  return s;
}

describe("round 1", () => {
  it.each([3, 4, 5, 7, 12, 30])("deals %i players two prompts each, never against themselves", (n) => {
    const s = startedGame(n);
    expect(s.phase).toBe("answer");
    expect(s.round!.matchups).toHaveLength(n);
    const count: Record<string, number> = {};
    for (const m of s.round!.matchups) {
      expect(m.authors[0]).not.toBe(m.authors[1]);
      for (const a of m.authors) count[a] = (count[a] ?? 0) + 1;
    }
    expect(Object.values(count).every((c) => c === 2)).toBe(true);
    expect(Object.keys(count)).toHaveLength(n);
  });

  it("moves on as soon as everyone has answered, then plays each matchup", () => {
    let s = answerAll(startedGame(4));
    expect(s.phase).toBe("answersIn");
    s = act(s, { type: "tick" }, 3000);
    expect(s.phase).toBe("vote");
    expect(s.round!.order).toHaveLength(4);
  });

  it("scores share of votes x 1000 and a sweep bonus", () => {
    let s = answerAll(startedGame(5));
    s = act(s, { type: "tick" }, 3000);
    const m = currentMatchup(s)!;
    const voters = contestants(s).map((p) => p.id).filter((id) => !m.authors.includes(id));
    // 2 of 3 for side 0.
    s = act(s, { type: "vote", playerId: voters[0], side: 0 });
    s = act(s, { type: "vote", playerId: voters[1], side: 0 });
    s = act(s, { type: "vote", playerId: voters[2], side: 1 });
    expect(s.phase).toBe("reveal");
    const done = s.round!.matchups.find((x) => x.id === m.id)!;
    expect(done.result!.points).toEqual([667, 333]);
    expect(done.result!.sweep).toBeNull();
    // Next matchup: a clean sweep.
    s = act(s, { type: "tick" }, 8000);
    const m2 = currentMatchup(s)!;
    for (const id of contestants(s).map((p) => p.id).filter((id) => !m2.authors.includes(id))) s = act(s, { type: "vote", playerId: id, side: 1 });
    const r2 = s.round!.matchups.find((x) => x.id === m2.id)!.result!;
    expect(r2.sweep).toBe(1);
    expect(r2.points).toEqual([0, 1250]);
    expect(s.players[m2.authors[1]].score).toBeGreaterThanOrEqual(1250);
  });

  it("gives a forfeit win when only one side answered, and skips the vote", () => {
    let s = startedGame(3);
    const m0 = s.round!.matchups[0];
    for (const m of s.round!.matchups) for (const a of m.authors) {
      if (m.id === m0.id && a === m0.authors[1]) continue;
      s = act(s, { type: "answer", playerId: a, matchupId: m.id, text: "hi" });
    }
    s = act(s, { type: "tick" }, 100_000); // answer clock runs out
    for (let i = 0; i < 10 && s.phase !== "scores"; i++) {
      const m = currentMatchup(s)!;
      if (m.id === m0.id && s.phase !== "answersIn") {
        expect(s.phase).toBe("reveal");
        expect(m.result!.forfeit).toBe(0);
        expect(m.result!.points).toEqual([1000, 0]);
      }
      s = act(s, { type: "tick" }, 30_000);
    }
    expect(s.phase).toBe("scores");
  });

  it("closes a vote early once every connected voter has voted", () => {
    let s = answerAll(startedGame(5));
    s = act(s, { type: "tick" }, 3000);
    const m = currentMatchup(s)!;
    const voters = contestants(s).map((p) => p.id).filter((id) => !m.authors.includes(id));
    s = act(s, { type: "disconnect", playerId: voters[2] });
    s = act(s, { type: "vote", playerId: voters[0], side: 0 });
    expect(s.phase).toBe("vote");
    s = act(s, { type: "vote", playerId: voters[1], side: 0 });
    expect(s.phase).toBe("reveal");
  });

  it("in big games shows only maxMatchups on the TV and scores the rest at half", () => {
    let s = answerAll(startedGame(20, { maxMatchups: 5 }));
    expect(s.round!.order).toHaveLength(5);
    for (let i = 0; i < 40 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    expect(s.phase).toBe("scores");
    const off = s.round!.matchups.filter((m) => !m.onTv);
    expect(off).toHaveLength(15);
    expect(off.every((m) => m.result!.points[0] === 500 && m.result!.points[1] === 500)).toBe(true);
  });

  it("hides authors, other answers and votes until the reveal", () => {
    let s = startedGame(4);
    const me = ids(4)[0];
    let v = viewFor(s, me);
    expect(v.round!.mine).toHaveLength(2);
    expect(v.round!.matchups.every((m) => m.answers === null && m.authors === null)).toBe(true);
    s = act(answerAll(s), { type: "tick" }, 3000);
    v = viewFor(s, "tv");
    const cur = v.round!.matchups.find((m) => m.id === v.round!.order[0])!;
    expect(cur.answers).not.toBeNull();
    expect(cur.authors).toBeNull();
    expect(v.round!.matchups.filter((m) => m.answers !== null)).toHaveLength(1);
    expect((v as unknown as { deck?: unknown }).deck).toBeUndefined();
  });

  it("goes back to the lobby after the scores, with late joiners as players", () => {
    let s = answerAll(startedGame(3));
    s = join(s, "latecomer1");
    expect(s.players.latecomer1.audience).toBe(true);
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    s = act(s, { type: "next", playerId: ids(3)[0] });
    expect(s.phase).toBe("lobby");
    expect(s.players.latecomer1.audience).toBe(false);
    expect(Object.values(s.players).every((p) => p.score === 0)).toBe(true);
  });
});
