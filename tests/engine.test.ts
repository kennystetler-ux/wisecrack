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
    expect(reduce(s, { type: "start", playerId: "a1234567", deck: buildDeck(SEED_PROMPTS, 2, 2, "all", Math.random) }, clock).error).toMatch(/at least 3/);
  });
});

// ------------------------------------------------------------ a round

import { buildDeck } from "../shared/prompts";
import { TEST_PROMPTS as SEED_PROMPTS } from "./fixtures";
import { currentMatchup, viewFor, contestants } from "../shared/engine";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `player${String(i).padStart(3, "0")}`);
function startedGame(n: number, settings: Partial<GameState["settings"]> = {}): GameState {
  let s = createGame("TEST", 7);
  for (const id of ids(n)) s = join(s, id);
  // Most tests skip answer approval; the approval tests turn it on.
  s = act(s, { type: "settings", playerId: ids(n)[0], patch: { approval: false, rounds: 2, ...settings } });
  let i = 0;
  const deck = buildDeck(SEED_PROMPTS, n * (settings?.laps ?? 1), settings?.rounds ?? 2, "all", () => ((i = (i * 9301 + 49297) % 233280) / 233280));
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
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
    expect(s.phase).toBe("vote");
    expect(s.round!.order).toHaveLength(4);
  });

  it("scores share of votes x 1000 and a sweep bonus", () => {
    let s = answerAll(startedGame(5));
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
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
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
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
    s = act(answerAll(s), { type: "tick" }, ANSWERS_IN_MS);
    v = viewFor(s, "tv");
    const cur = v.round!.matchups.find((m) => m.id === v.round!.order[0])!;
    expect(cur.answers).not.toBeNull();
    expect(cur.authors).toBeNull();
    expect(v.round!.matchups.filter((m) => m.answers !== null)).toHaveLength(1);
    expect((v as unknown as { deck?: unknown }).deck).toBeUndefined();
  });

  it("sends a phone only the matchup on the TV, and the TV all of them", () => {
    const s = act(answerAll(startedGame(4)), { type: "tick" }, ANSWERS_IN_MS);
    const r = s.round!;
    expect(viewFor(s, ids(4)[0]).round!.matchups.map((m) => m.id)).toEqual([r.order[r.current]]);
    expect(viewFor(s, "tv").round!.matchups).toHaveLength(4);
  });

  it("plays round 2 at double points, then the final, then game over", () => {
    let s = answerAll(startedGame(4));
    s = join(s, "latecomer1");
    expect(s.players.latecomer1.audience).toBe(true);
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    expect(s.round!.n).toBe(1);
    // The scoreboard moves on by itself to round 2.
    s = act(s, { type: "tick" }, 13_000);
    expect(s.phase).toBe("answer");
    expect(s.round!.n).toBe(2);
    expect(s.round!.mult).toBe(2);
    s = answerAll(s);
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
    const m = currentMatchup(s)!;
    for (const id of Object.keys(s.players).filter((id) => !m.authors.includes(id))) s = act(s, { type: "vote", playerId: id, side: 0 });
    expect(s.round!.matchups.find((x) => x.id === m.id)!.result!.points).toEqual([2500, 0]);
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    // Host skips the scoreboard: on to the final.
    s = act(s, { type: "next", playerId: ids(4)[0] });
    expect(s.phase).toBe("finalAnswer");
    expect(viewFor(s, "tv").final!.prompt).toBeTruthy();
    // The audience doesn't answer.
    expect(reduce(s, { type: "finalAnswer", playerId: "latecomer1", answers: ["a", "b", "c"] }, clock).error).toBeTruthy();
    expect(reduce(s, { type: "finalAnswer", playerId: ids(4)[0], answers: ["a", "", "c"] }, clock).error).toMatch(/all 3/);
    for (const id of ids(4)) s = act(s, { type: "finalAnswer", playerId: id, answers: [`${id} 1`, `${id} 2`, `${id} 3`] });
    expect(s.phase).toBe("finalVote");
    // Everyone (audience too) gives 3 votes, never to themselves.
    const v0 = viewFor(s, ids(4)[0]).final!;
    expect(v0.myVoteCount).toBe(3);
    // Every answer is its own option: 4 players x 3 answers.
    expect(v0.entries).toHaveLength(12);
    const own = v0.entries.filter((e) => e.mine).map((e) => e.key);
    const others = v0.entries.filter((e) => !e.mine).map((e) => e.key);
    expect(own).toHaveLength(3);
    expect(reduce(s, { type: "finalVote", playerId: ids(4)[0], keys: [own[0], others[0], others[1]] }, clock).error).toMatch(/own/);
    expect(reduce(s, { type: "finalVote", playerId: ids(4)[0], keys: [others[0]] }, clock).error).toMatch(/Pick 3/);
    expect(reduce(s, { type: "finalVote", playerId: ids(4)[0], keys: [others[0], others[0], others[1]] }, clock).error).toMatch(/Pick 3/);
    expect(v0.entries.every((e) => e.author === null)).toBe(true);
    const before = { ...Object.fromEntries(Object.values(s.players).map((p) => [p.id, p.score])) };
    for (const id of [...ids(4), "latecomer1"]) {
      const v = viewFor(s, id).final!;
      const keys = v.entries.filter((e) => !e.mine).slice(0, 3).map((e) => e.key);
      s = act(s, { type: "finalVote", playerId: id, keys });
    }
    expect(s.phase).toBe("finalReveal");
    const total = Object.values(s.final!.result!.options).reduce((a, r) => a + r.votes, 0);
    expect(total).toBe(15);
    // Each player scores 1000 per vote (round 2 x1000, the final one step more) their answers got, added up.
    for (const [id, t] of Object.entries(s.final!.result!.players)) {
      expect(t.points).toBe(t.votes * 1000);
      expect(s.players[id].score - before[id]).toBe(t.points);
    }
    const totals = viewFor(s, "tv").final!.totals!;
    expect(totals.map((t) => t.points)).toEqual([...totals.map((t) => t.points)].sort((a, b) => b - a));
    s = act(s, { type: "tick" }, 13_000);
    expect(s.phase).toBe("gameOver");
    // Play again: back to the lobby, scores cleared, the audience joins in.
    s = act(s, { type: "next", playerId: ids(4)[0] });
    expect(s.phase).toBe("lobby");
    expect(s.players.latecomer1.audience).toBe(false);
    expect(Object.values(s.players).every((p) => p.score === 0)).toBe(true);
  });

  it("gives fewer final votes when there aren't three other entries", () => {
    let s = answerAll(startedGame(3));
    for (let i = 0; i < 40 && s.phase !== "finalAnswer"; i++) {
      if (s.phase === "answer") s = answerAll(s);
      s = act(s, { type: "tick" }, 60_000);
    }
    for (const id of ids(3)) s = act(s, { type: "finalAnswer", playerId: id, answers: ["x", "y", "z"] });
    // 9 answers, 6 of them someone else's: a full 3 picks.
    expect(viewFor(s, ids(3)[0]).final!.myVoteCount).toBe(3);
  });
});

describe("dealing prompts", () => {
  const pool = SEED_PROMPTS;
  it("prefers prompts the room hasn't played", () => {
    const first = buildDeck(pool, 5, 2, "10+", Math.random);
    const ids = new Set([...first.rounds[0], ...first.rounds[1], ...first.final].map((q) => q.id));
    const second = buildDeck(pool, 5, 2, "10+", Math.random, ids);
    const again = [...second.rounds[0], ...second.rounds[1]].filter((q) => ids.has(q.id));
    // 24 head-to-head prompts, 10 used: the next 10 can all be fresh.
    expect(again).toHaveLength(0);
  });
  it("keeps 10+ prompts out of all-ages games", () => {
    const d = buildDeck(pool, 12, 2, "all", Math.random);
    expect([...d.rounds[0], ...d.rounds[1], ...d.final].every((q) => q.tier === "all")).toBe(true);
  });
});

// ------------------------------------------------------------ family-safe features

import { isBlocked } from "../shared/wordfilter";
import { pendingReview } from "../shared/engine";
import { HELP_ANSWERS } from "../shared/safety";

describe("word filter", () => {
  it.each(["what the f*ck", "SH1T", "f u c k", "you are a b!tch", "shiiiit", "kiss my ass"])("blocks %s", (t) => {
    expect(isBlocked(t)).toBe(true);
  });
  it.each(["A class of grass-loving bass", "Hello there", "Scrabble cocktail party", "A butt-shaped balloon", "Fart jokes", "Shell shock", "Assume the position"])(
    "allows %s", (t) => expect(isBlocked(t)).toBe(false));

  it("refuses blocked answers and names before they reach anyone", () => {
    let s = startedGame(3);
    const m = s.round!.matchups[0];
    expect(reduce(s, { type: "answer", playerId: m.authors[0], matchupId: m.id, text: "holy sh!t" }, clock).error).toMatch(/family-friendly/);
    expect(reduce(s, { type: "join", playerId: "late12345", name: "Butthead D1ck" }, clock).error).toMatch(/family-friendly/);
  });
});

describe("answer approval", () => {
  it("holds answers for the host, then lets the round go on", () => {
    let s = startedGame(4, { approval: true });
    const host = ids(4)[0];
    s = answerAll(s);
    expect(s.phase).toBe("approving");
    const items = pendingReview(s);
    // The host's own answers don't need checking: 8 answers, 2 by the host.
    expect(items).toHaveLength(6);
    expect(items.every((i) => i.author !== host)).toBe(true);
    // Only the host sees the list.
    expect(viewFor(s, host).review).toHaveLength(6);
    expect(viewFor(s, ids(4)[1]).review).toHaveLength(0);
    expect(viewFor(s, "tv").pending).toBe(6);
    expect(reduce(s, { type: "approve", playerId: ids(4)[1], keys: [items[0].key] }, clock).error).toBeTruthy();
    // Replace one: it becomes a silly safe answer, already approved.
    s = act(s, { type: "replace", playerId: host, key: items[0].key });
    const [, mid, side] = items[0].key.match(/^m(\d+):(\d)$/)!;
    const replaced = s.round!.matchups.find((m) => m.id === Number(mid))!.answers[Number(side)]!;
    expect(HELP_ANSWERS).toContain(replaced.text);
    expect(replaced.ok).toBe(true);
    // Approve the rest the host has seen; then the matchups start.
    s = act(s, { type: "approve", playerId: host, keys: items.slice(1).map((i) => i.key) });
    expect(s.phase).toBe("answersIn");
  });

  it("only approves what the host actually saw", () => {
    let s = startedGame(3, { approval: true });
    const host = ids(3)[0];
    const [m0, m1] = s.round!.matchups.filter((m) => !m.authors.includes(host) || m.authors.indexOf(host) >= 0);
    const other = m0.authors.find((a) => a !== host)!;
    s = act(s, { type: "answer", playerId: other, matchupId: m0.id, text: "first" });
    const seen = pendingReview(s).map((i) => i.key);
    const other2 = m1.authors.find((a) => a !== host && a !== other) ?? m1.authors.find((a) => a !== host)!;
    if (!s.round!.matchups.find((m) => m.id === m1.id)!.answers[m1.authors.indexOf(other2)]) {
      s = act(s, { type: "answer", playerId: other2, matchupId: m1.id, text: "second" });
    }
    s = act(s, { type: "approve", playerId: host, keys: seen });
    expect(pendingReview(s).length).toBeGreaterThan(0);
  });

  it("checks final entries too, and can swap a single line", () => {
    let s = startedGame(3, { approval: true });
    const host = ids(3)[0];
    for (let i = 0; i < 60 && s.phase !== "finalAnswer"; i++) {
      if (s.phase === "answer") s = answerAll(s);
      if (s.phase === "approving") s = act(s, { type: "approve", playerId: host, keys: pendingReview(s).map((x) => x.key) });
      else s = act(s, { type: "tick" }, 60_000);
    }
    for (const id of ids(3)) s = act(s, { type: "finalAnswer", playerId: id, answers: ["one", "two", "three"] });
    expect(s.phase).toBe("approving");
    const item = pendingReview(s)[0];
    s = act(s, { type: "replace", playerId: host, key: item.key, line: 1 });
    expect(s.final!.entries[item.author].answers[1]).not.toBe("two");
    s = act(s, { type: "approve", playerId: host, keys: pendingReview(s).map((x) => x.key) });
    expect(s.phase).toBe("finalVote");
  });
});

describe("help me", () => {
  it("fills in a pre-written answer worth half points", () => {
    let s = startedGame(5);
    const m = s.round!.matchups[0];
    s = act(s, { type: "answer", playerId: m.authors[0], matchupId: m.id, text: "", help: true });
    expect(HELP_ANSWERS).toContain(s.round!.matchups[0].answers[0]!.text);
    s = answerAll2(s);
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
    // Play until that matchup is decided; everyone votes for the helped side.
    for (let i = 0; i < 20 && !s.round!.matchups[0].result; i++) {
      const cur = currentMatchup(s)!;
      if (s.phase === "vote" && cur.id === m.id) {
        for (const id of Object.keys(s.players).filter((id) => !cur.authors.includes(id))) s = act(s, { type: "vote", playerId: id, side: 0 });
      } else s = act(s, { type: "tick" }, 60_000);
    }
    expect(s.round!.matchups[0].result!.points).toEqual([625, 0]);
    expect(viewFor(s, "tv").round!.matchups[0].help).toEqual([true, false]);
  });

  it("fills blank final lines and halves the final votes", () => {
    let s = startedGame(3);
    for (let i = 0; i < 60 && s.phase !== "finalAnswer"; i++) {
      if (s.phase === "answer") s = answerAll2(s);
      s = act(s, { type: "tick" }, 60_000);
    }
    s = act(s, { type: "finalAnswer", playerId: ids(3)[0], answers: ["Rockets", "", ""], help: true });
    const e = s.final!.entries[ids(3)[0]];
    expect(e.answers[0]).toBe("Rockets");
    expect(e.answers.every(Boolean)).toBe(true);
    expect(e.help).toBe(true);
  });
});

describe("audience", () => {
  it("lets the host move someone to watch, and back", () => {
    let s = createGame("TEST", 1);
    for (const id of ids(4)) s = join(s, id);
    s = act(s, { type: "setAudience", playerId: ids(4)[0], targetId: ids(4)[3], audience: true });
    expect(contestants(s)).toHaveLength(3);
    expect(reduce(s, { type: "setAudience", playerId: ids(4)[1], targetId: ids(4)[2], audience: true }, clock).error).toBeTruthy();
    s = act(s, { type: "setAudience", playerId: ids(4)[0], targetId: ids(4)[3], audience: false });
    expect(contestants(s)).toHaveLength(4);
  });
});

/** Answers every prompt that's still blank. */
function answerAll2(s: GameState): GameState {
  for (const m of s.round!.matchups) m.authors.forEach((a, side) => {
    if (!s.round!.matchups.find((x) => x.id === m.id)!.answers[side]) s = act(s, { type: "answer", playerId: a, matchupId: m.id, text: `${a} on ${m.id}` });
  });
  return s;
}

// ------------------------------------------------------------ prompt codes and the shared pool

import { asksForThree, fillPrompt, splitBlanks, BLANK } from "../shared/prompts";

describe("prompt codes", () => {
  it("turns <BLANK>, <blank> and underscores into the one blank marker", () => {
    expect(fillPrompt("A <BLANK> in the <blank > and ______ too", [])).toBe(`A ${BLANK} in the ${BLANK} and ${BLANK} too`);
    expect(splitBlanks(fillPrompt("The best <BLANK> ever", []))).toEqual(["The best ", " ever"]);
  });
  it("puts players' names in for <ANYPLAYER>, one name per code", () => {
    expect(fillPrompt("<ANYPLAYER> and < any player > went up the hill", ["Mom", "Lily"])).toBe("Mom and Lily went up the hill");
  });
  it("names a player in the game, preferring one who isn't answering that prompt", () => {
    let s = createGame("TEST", 3);
    for (const id of ids(4)) s = join(s, id);
    s = act(s, { type: "settings", playerId: ids(4)[0], patch: { approval: false, rounds: 2 } });
    const pool = [{ id: "x1", text: "What <ANYPLAYER> hides under the bed", round: "1" as const, tier: "all" as const }];
    s = act(s, { type: "start", playerId: ids(4)[0], deck: buildDeck(pool, 4, 2, "all", Math.random) });
    for (const m of s.round!.matchups) {
      const name = m.prompt.replace("What ", "").replace(" hides under the bed", "");
      expect(ids(4)).toContain(name);
      expect(m.authors).not.toContain(name);
    }
  });
});

describe("one pool for rounds 1 and 2", () => {
  it("deals round-2 prompts in round 1 and the other way round", () => {
    const pool = [
      ...Array.from({ length: 3 }, (_, i) => ({ id: `a${i}`, text: `one ${i}`, round: "1" as const, tier: "all" as const })),
      ...Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, text: `two ${i}`, round: "2" as const, tier: "all" as const })),
    ];
    const seen = { r1: new Set<string>(), r2: new Set<string>() };
    for (let i = 0; i < 40; i++) {
      const d = buildDeck(pool, 3, 2, "all", Math.random);
      d.rounds[0].forEach((q) => seen.r1.add(q.round));
      d.rounds[1].forEach((q) => seen.r2.add(q.round));
      expect(new Set([...d.rounds[0], ...d.rounds[1]].map((q) => q.id)).size).toBe(6);
    }
    expect([...seen.r1].sort()).toEqual(["1", "2"]);
    expect([...seen.r2].sort()).toEqual(["1", "2"]);
  });
  it("uses a regular prompt for the final when none are marked final", () => {
    const pool = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, text: `one ${i}`, round: "1" as const, tier: "all" as const }));
    const d = buildDeck(pool, 3, 2, "all", Math.random);
    expect(d.final).toHaveLength(1);
    expect([...d.rounds[0], ...d.rounds[1]].map((q) => q.id)).not.toContain(d.final[0].id);
  });
});

describe("three-answer prompts", () => {
  it.each(["What are 3 <BLANK> you'd pack?", "what are three things in a pocket", "Three words for Monday", "Name 3 rejected mascots", "List three bad ideas"])(
    "sends %s to the final", (t) => expect(asksForThree(t)).toBe(true));
  it.each(["There are three bears", "The worst <BLANK> in 3 words", "A 3-legged race prize"])(
    "keeps %s in the head-to-head rounds", (t) => expect(asksForThree(t)).toBe(false));
  it("deals them only in the final", () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, text: `head ${i}`, round: "1" as const, tier: "all" as const })),
      { id: "t1", text: "What are 3 <BLANK> found in a sock drawer?", round: "1" as const, tier: "all" as const },
    ];
    for (let i = 0; i < 20; i++) {
      const d = buildDeck(pool, 3, 2, "all", Math.random);
      expect(d.final[0].id).toBe("t1");
      expect([...d.rounds[0], ...d.rounds[1]].map((q) => q.id)).not.toContain("t1");
    }
  });
});

describe("final answer count", () => {
  function toFinal(pool: { id: string; text: string; round: "1" | "2" | "final"; tier: "all" }[]) {
    let s = createGame("TEST", 5);
    for (const id of ids(3)) s = join(s, id);
    s = act(s, { type: "settings", playerId: ids(3)[0], patch: { approval: false, rounds: 2 } });
    s = act(s, { type: "start", playerId: ids(3)[0], deck: buildDeck(pool, 3, 2, "all", Math.random) });
    for (let i = 0; i < 60 && s.phase !== "finalAnswer"; i++) {
      if (s.phase === "answer") s = answerAll2(s);
      s = act(s, { type: "tick" }, 60_000);
    }
    return s;
  }
  const heads = Array.from({ length: 8 }, (_, i) => ({ id: `h${i}`, text: `The best <BLANK> number ${i}`, round: "1" as const, tier: "all" as const }));
  it("asks for three answers on a three-answer prompt", () => {
    const s = toFinal([...heads, { id: "t", text: "What are 3 things in a sock drawer?", round: "1", tier: "all" }]);
    expect(s.final!.count).toBe(3);
    expect(reduce(s, { type: "finalAnswer", playerId: ids(3)[0], answers: ["one"] }, clock).error).toMatch(/all 3/);
  });
  it("asks for one answer when the final has to use a regular prompt", () => {
    let s = toFinal(heads);
    expect(s.final!.count).toBe(1);
    expect(viewFor(s, "tv").final!.count).toBe(1);
    s = act(s, { type: "finalAnswer", playerId: ids(3)[0], answers: ["A single answer"] });
    expect(s.final!.entries[ids(3)[0]].answers).toEqual(["A single answer"]);
    s = act(s, { type: "finalAnswer", playerId: ids(3)[1], answers: [""], help: true });
    expect(HELP_ANSWERS).toContain(s.final!.entries[ids(3)[1]].answers[0]);
    // One answer each from 3 players: 2 that aren't yours, so 2 picks.
    s = act(s, { type: "finalAnswer", playerId: ids(3)[2], answers: ["Third"] });
    expect(viewFor(s, ids(3)[0]).final!.myVoteCount).toBe(2);
  });
});

// ------------------------------------------------------------ stage show

import { stageVoters } from "../shared/engine";

describe("stage show", () => {
  const heads = Array.from({ length: 10 }, (_, i) => ({ id: `h${i}`, text: `Head prompt ${i}`, round: "1" as const, tier: "all" as const }));
  const threes = [{ id: "t1", text: "Three things in a sock drawer", round: "final" as const, tier: "all" as const }];

  /** Host + 20 nameless audience phones; two volunteer and get picked. */
  function stageLobby() {
    let s = createGame("TEST", 9);
    s = join(s, "host0001", "Emcee");
    s = act(s, { type: "settings", playerId: "host0001", patch: { mode: "stage", approval: false, rounds: 2 } });
    for (let i = 0; i < 20; i++) s = act(s, { type: "join", playerId: `crowd${String(i).padStart(3, "0")}`, name: "" });
    s = act(s, { type: "volunteer", playerId: "crowd000", name: "Aunt Jo" });
    s = act(s, { type: "volunteer", playerId: "crowd001", name: "Cousin Max" });
    return s;
  }
  const deck = () => buildDeck([...heads, ...threes], 3, 2, "all", Math.random);

  it("lets the audience join with no name, volunteer, and be picked", () => {
    let s = stageLobby();
    expect(s.players.host0001.audience).toBe(true);
    expect(s.players.crowd005.anon).toBe(true);
    expect(s.players.crowd005.name).toBe("");
    // Nameless joins only work in a stage show.
    let party = join(createGame("TEST", 1), "host0001");
    expect(reduce(party, { type: "join", playerId: "nobody01", name: "" }, clock).error).toMatch(/name/);
    // Anonymous people can't be picked; volunteers can.
    expect(reduce(s, { type: "pick", playerId: "host0001", targetId: "crowd005", on: true }, clock).error).toMatch(/want to play/);
    expect(reduce(s, { type: "start", playerId: "host0001", deck: deck() }, clock).error).toMatch(/Pick 2 to 4/);
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd000", on: true });
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd001", on: true });
    expect(contestants(s).map((p) => p.name)).toEqual(["Aunt Jo", "Cousin Max"]);
    expect(stageVoters(s)).toHaveLength(19);
  });

  it("signs up players who join from the players' link, and only them", () => {
    let s = stageLobby();
    s = act(s, { type: "join", playerId: "linker01", name: "Uncle Ted", volunteer: true });
    expect(s.players.linker01).toMatchObject({ audience: true, volunteer: true, name: "Uncle Ted" });
    // An audience phone that later opens the link signs up too.
    s = act(s, { type: "join", playerId: "crowd007", name: "Grandpa Lou", volunteer: true });
    expect(s.players.crowd007).toMatchObject({ volunteer: true, anon: false, name: "Grandpa Lou" });
    // A plain named join (the normal link) doesn't.
    s = act(s, { type: "join", playerId: "plain001", name: "Just Watching" });
    expect(s.players.plain001.volunteer).toBeUndefined();
    s = act(s, { type: "pick", playerId: "host0001", targetId: "linker01", on: true });
    expect(contestants(s).map((p) => p.name)).toEqual(["Uncle Ted"]);
  });

  it("sends audience phones only the people they need", () => {
    let s = stageLobby();
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd000", on: true });
    const v = viewFor(s, "crowd010");
    expect(Object.keys(v.players).sort()).toEqual(["crowd000", "crowd010", "host0001"]);
    expect(v.audienceCount).toBe(20);
    // The host and the TV also see who volunteered.
    expect(Object.keys(viewFor(s, "tv").players)).toContain("crowd001");
    expect(Object.keys(viewFor(s, "host0001").players)).toContain("crowd001");
  });

  it("plays a whole show: 3 prompts a round, audience votes, double round 2, final, winner", () => {
    let s = stageLobby();
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd000", on: true });
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd001", on: true });
    s = act(s, { type: "start", playerId: "host0001", deck: deck() });
    expect(s.phase).toBe("stageAnswer");
    expect(s.stage!.prompts).toHaveLength(3);
    expect(viewFor(s, "crowd000").stage!.mine).toHaveLength(3);
    expect(viewFor(s, "crowd010").stage!.mine).toHaveLength(0);
    // The audience can't answer; contestants answer all three.
    expect(reduce(s, { type: "stageAnswer", playerId: "crowd010", promptId: 0, text: "hi" }, clock).error).toBeTruthy();
    const answerRound = (st: GameState) => {
      for (const q of st.stage!.prompts) for (const id of ["crowd000", "crowd001"]) st = act(st, { type: "stageAnswer", playerId: id, promptId: q.id, text: `${id} says ${q.id}` });
      return st;
    };
    s = answerRound(s);
    expect(s.phase).toBe("answersIn");
    s = act(s, { type: "tick" }, ANSWERS_IN_MS);
    expect(s.phase).toBe("stageVote");
    // Contestants don't vote; 18 of 19 audience votes for A is a landslide.
    const v = viewFor(s, "crowd010").stage!.prompt!;
    expect(v.answers).toHaveLength(2);
    expect(v.answers.every((a) => a.author === null)).toBe(true);
    expect(reduce(s, { type: "stageVote", playerId: "crowd000", key: 0 }, clock).error).toBeTruthy();
    const voters = stageVoters(s);
    voters.forEach((id, i) => { s = act(s, { type: "stageVote", playerId: id, key: i === 0 ? 1 : 0 }); });
    expect(s.phase).toBe("stageReveal");
    const q0 = s.stage!.prompts[0];
    const a = q0.order[0];
    expect(q0.result!.counts[a]).toBe(18);
    expect(q0.result!.sweep).toBe(a);
    expect(q0.result!.points[a]).toBe(Math.round((18 / 19) * 1000) + 250);
    // Let the other prompts run out with no votes, to the scores, then round 2 (double).
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    s = act(s, { type: "tick" }, 13_000);
    expect(s.phase).toBe("stageAnswer");
    expect(s.stage!.n).toBe(2);
    expect(s.stage!.mult).toBe(2);
    s = answerRound(s);
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    s = act(s, { type: "next", playerId: "host0001" });
    expect(s.phase).toBe("finalAnswer");
    expect(s.final!.count).toBe(3);
    for (const id of ["crowd000", "crowd001"]) s = act(s, { type: "finalAnswer", playerId: id, answers: ["x", "y", "z"] });
    expect(s.phase).toBe("finalVote");
    // The audience picks 3 of the 6 answers; the final (3 prompts x 1000 x 3) is split by vote share.
    expect(viewFor(s, "crowd010").final!.myVoteCount).toBe(3);
    expect(viewFor(s, "crowd010").final!.entries).toHaveLength(6);
    expect(viewFor(s, "crowd000").final!.myVoteCount).toBe(0);
    expect(viewFor(s, "tv").final!.voters).toEqual([]);
    for (const id of stageVoters(s)) s = act(s, { type: "finalVote", playerId: id, keys: [0, 1, 2] });
    expect(s.phase).toBe("finalReveal");
    const split = Object.values(s.final!.result!.players).reduce((a, t) => a + t.points, 0);
    expect(Math.abs(split - 9000)).toBeLessThanOrEqual(3);
    expect(viewFor(s, "tv").final!.entries.every((e) => e.voters === null)).toBe(true);
    s = act(s, { type: "tick" }, 13_000);
    expect(s.phase).toBe("gameOver");
    // Play again keeps the same two on stage.
    s = act(s, { type: "next", playerId: "host0001" });
    expect(contestants(s)).toHaveLength(2);
    expect(s.players.crowd010.audience).toBe(true);
  });

  it("holds stage answers for the host to check", () => {
    let s = stageLobby();
    s = act(s, { type: "settings", playerId: "host0001", patch: { approval: true } });
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd000", on: true });
    s = act(s, { type: "pick", playerId: "host0001", targetId: "crowd001", on: true });
    s = act(s, { type: "start", playerId: "host0001", deck: deck() });
    for (const q of s.stage!.prompts) for (const id of ["crowd000", "crowd001"]) s = act(s, { type: "stageAnswer", playerId: id, promptId: q.id, text: "an answer" });
    expect(s.phase).toBe("approving");
    const items = pendingReview(s);
    expect(items).toHaveLength(6);
    s = act(s, { type: "replace", playerId: "host0001", key: items[0].key });
    s = act(s, { type: "approve", playerId: "host0001", keys: items.slice(1).map((i) => i.key) });
    expect(s.phase).toBe("answersIn");
  });
});

describe("final: every answer is its own option", () => {
  it("scores each answer's votes for its writer, half for Help me! lines", () => {
    let s = createGame("TEST", 11);
    for (const id of ids(4)) s = join(s, id);
    s = act(s, { type: "settings", playerId: ids(4)[0], patch: { approval: false, rounds: 2 } });
    const pool = [...Array.from({ length: 10 }, (_, i) => ({ id: `h${i}`, text: `Head ${i}`, round: "1" as const, tier: "all" as const })),
      { id: "f", text: "Three things in a pocket", round: "final" as const, tier: "all" as const }];
    s = act(s, { type: "start", playerId: ids(4)[0], deck: buildDeck(pool, 4, 2, "all", Math.random) });
    for (let i = 0; i < 60 && s.phase !== "finalAnswer"; i++) {
      if (s.phase === "answer") s = answerAll2(s);
      s = act(s, { type: "tick" }, 60_000);
    }
    const [a, b, c, d] = ids(4);
    s = act(s, { type: "finalAnswer", playerId: a, answers: ["Lint", "Keys", "Gum"] });
    s = act(s, { type: "finalAnswer", playerId: b, answers: ["Mouse", "", ""], help: true });
    s = act(s, { type: "finalAnswer", playerId: c, answers: ["Coins", "Phone", "Note"] });
    s = act(s, { type: "finalAnswer", playerId: d, answers: ["Rock", "Shell", "Sand"] });
    const keyOf = (text: string) => s.final!.options.findIndex((o) => o.text === text);
    const helpLine = s.final!.options.find((o) => o.owner === b && o.help)!;
    // b, c and d each vote for two of a's answers and b's helped line; a votes for c's.
    for (const v of [b, c, d]) {
      const picks = v === b ? [keyOf("Lint"), keyOf("Keys"), keyOf("Coins")] : [keyOf("Lint"), keyOf("Keys"), s.final!.options.findIndex((o) => o.id === helpLine.id)];
      s = act(s, { type: "finalVote", playerId: v, keys: picks });
    }
    s = act(s, { type: "finalVote", playerId: a, keys: [keyOf("Coins"), keyOf("Phone"), keyOf("Note")] });
    const p = s.final!.result!.players;
    expect(p[a]).toEqual({ votes: 6, points: 6000 });
    expect(p[b]).toEqual({ votes: 2, points: 1000 });
    expect(p[c]).toEqual({ votes: 4, points: 4000 });
    expect(p[d]).toEqual({ votes: 0, points: 0 });
  });
});

import { finalVotePoints, stageFinalPoints } from "../shared/engine";
import { ANSWERS_IN_MS, DEFAULT_SETTINGS } from "../shared/types";

describe("game length", () => {
  it("plays 3 rounds of 4 prompts each, worth x1, x2, x3, then a final worth more", () => {
    let s = startedGame(4, { rounds: 3, laps: 2 });
    for (const n of [1, 2, 3]) {
      expect(s.phase).toBe("answer");
      expect(s.round!.n).toBe(n);
      expect(s.round!.mult).toBe(n);
      expect(s.round!.matchups).toHaveLength(8);
      // More prompts, more time: 2 x 90s.
      expect(s.deadline! - clock).toBe(180_000);
      for (const id of ids(4)) {
        const mine = s.round!.matchups.filter((m) => m.authors.includes(id));
        expect(mine).toHaveLength(4);
        expect(mine.every((m) => m.authors[0] !== m.authors[1])).toBe(true);
        expect(viewFor(s, id).round!.mine).toHaveLength(4);
      }
      // Every matchup has its own prompt (the 30-prompt test bank runs out by round 3).
      if (n === 1) expect(new Set(s.round!.matchups.map((m) => m.promptId)).size).toBe(8);
      s = answerAll(s);
      s = act(s, { type: "tick" }, ANSWERS_IN_MS);
      const m = currentMatchup(s)!;
      for (const id of ids(4).filter((id) => !m.authors.includes(id))) s = act(s, { type: "vote", playerId: id, side: 0 });
      // A clean sweep: (1000 + 250) x the round number.
      expect(s.round!.matchups.find((x) => x.id === m.id)!.result!.points).toEqual([1250 * n, 0]);
      for (let i = 0; i < 40 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
      expect(s.phase).toBe("scores");
      s = act(s, { type: "next", playerId: ids(4)[0] });
    }
    expect(s.phase).toBe("finalAnswer");
    // Final: one step past round 3 (x4), twice as long a game: 4 x 1000 x 2 / 3 votes.
    expect(finalVotePoints(s.settings)).toBe(2650);
  });

  it("sizes the final one step above the last round", () => {
    expect(DEFAULT_SETTINGS.rounds).toBe(3);
    expect(finalVotePoints(DEFAULT_SETTINGS)).toBe(1350);
    expect(finalVotePoints({ ...DEFAULT_SETTINGS, rounds: 2 })).toBe(1000);
    expect(finalVotePoints({ ...DEFAULT_SETTINGS, rounds: 1 })).toBe(650);
        expect(stageFinalPoints(DEFAULT_SETTINGS)).toBe(12000);
    expect(stageFinalPoints({ ...DEFAULT_SETTINGS, rounds: 2, laps: 2 })).toBe(18000);
  });

  it("goes straight to the final after one round when set to 1", () => {
    let s = answerAll(startedGame(3, { rounds: 1 }));
    for (let i = 0; i < 20 && s.phase !== "scores"; i++) s = act(s, { type: "tick" }, 60_000);
    s = act(s, { type: "next", playerId: ids(3)[0] });
    expect(s.phase).toBe("finalAnswer");
  });

  it("keeps the settings in range and locked once the game starts", () => {
    let s = createGame("TEST", 1);
    s = join(s, "host0001");
    s = act(s, { type: "settings", playerId: "host0001", patch: { rounds: 9, laps: 0 } });
    expect(s.settings.rounds).toBe(3);
    expect(s.settings.laps).toBe(1);
    const started = startedGame(3);
    expect(reduce(started, { type: "settings", playerId: ids(3)[0], patch: { rounds: 3 } }, clock).error).toBeTruthy();
  });
});
