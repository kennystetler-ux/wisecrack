import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINES, clipName, markUsed, pickLine, type Moment } from "../web/src/common/lines";
import { CONDITIONAL, asideFor, linesFor, talkFor, type Lull } from "../web/src/common/talk";
import { ANSWERS_IN_MS, FINAL_REVEAL_MS, REVEAL_MS, SCORES_MS, SWEEP_REVEAL_MS, type GameView } from "../shared/types";

const moments = Object.keys(LINES) as Moment[];
const file = (m: Moment, l: string) => `${clipName(m, l)}.mp3`;
const crowd = (n: number, more: object = {}) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { id: `p${i}`, joinedAt: i, score: i, audience: false, ...more }]));
const view = (phase: string, more: object = {}) =>
  ({ phase, players: crowd(4), settings: { mode: "party" }, round: null, stage: null, final: null, audienceOnline: 0, clockMs: null, ...more }) as unknown as GameView;
const [always, never] = [() => 0, () => 0.99];

describe("announcer lines", () => {
  it("has a recording for every line, and no leftovers (npm run lines)", () => {
    const want = moments.flatMap((m) => LINES[m].map((l) => file(m, l))).sort();
    expect(readdirSync("web/src/voice").sort()).toEqual(want);
    expect(new Set(want).size).toBe(want.length);
  });

  it("fits every line in the time its screen is up", () => {
    // Clips are 64 kbit/s, so 8 bytes a millisecond. Lines start 700 ms in (`answers`: 450).
    const longest = (...ms: Moment[]) => Math.max(...ms.flatMap((m) => LINES[m].map((l) => statSync(`web/src/voice/${file(m, l)}`).size / 8)));
    expect(longest("answers") + 450).toBeLessThan(ANSWERS_IN_MS);
    expect(longest("reveal", "close", "split", "helped") + 700).toBeLessThan(REVEAL_MS);
    expect(longest("sweep", "stageLandslide") + 700).toBeLessThan(SWEEP_REVEAL_MS);
    expect(longest("scores") + 700).toBeLessThan(SCORES_MS);
    expect(longest("finalResults") + 700).toBeLessThan(FINAL_REVEAL_MS);
  });

  it("uses every line once before repeating, and never twice running", () => {
    let used: string[] = ["something else"];
    let before = "";
    for (let lap = 0; lap < 5; lap++) {
      const said: string[] = [];
      for (let i = 0; i < LINES.tie.length; i++) {
        const line = pickLine(LINES.tie, used);
        expect(line).not.toBe(before);
        before = line;
        said.push(line);
        used = markUsed(LINES.tie, used, line);
      }
      if (lap === 0) expect(new Set(said).size).toBe(LINES.tie.length);
    }
    expect(used).toContain("something else");
    expect(used.length).toBeLessThanOrEqual(LINES.tie.length + 1);
  });

  it("only says a line where it's true", () => {
    const all = moments.flatMap((m) => LINES[m] as string[]);
    for (const l of CONDITIONAL) expect(all).toContain(l);
    expect(linesFor("welcome", view("lobby", { players: {} }))).toHaveLength(LINES.welcome.length - 2);
    expect(linesFor("welcome", view("lobby"))).toHaveLength(LINES.welcome.length);
    expect(linesFor("finalVote", view("finalVote", { settings: { mode: "stage" } })).join()).not.toMatch(/voting for yourself/);
    for (const m of moments) expect(linesFor(m, view("lobby", { players: {} })).length).toBeGreaterThan(1);
  });
});

describe("what a new screen calls for", () => {
  const opens = (s: GameView, random = always) => talkFor(s, random).before;

  it("only promises double or triple points when they're real", () => {
    const at = (n: number) => opens(view("answer", { round: { n } }));
    expect([at(1), at(2), at(3)]).toEqual(["start", "double", "triple"]);
    expect(opens(view("stageAnswer", { stage: { n: 2 } }))).toBe("double");
  });

  it("knows a tie from a win, ignoring the audience", () => {
    const p = (score: number, audience = false) => ({ score, audience, joinedAt: 0 });
    expect(opens(view("gameOver", { players: { a: p(9), b: p(5) } }))).toBe("winner");
    expect(opens(view("gameOver", { players: { a: p(9), b: p(9) } }))).toBe("tie");
    expect(opens(view("gameOver", { players: { a: p(9), b: p(5), c: p(9, true) } }))).toBe("winner");
  });

  it("asks for votes on a round's first prompt, then only sometimes", () => {
    const vote = (current: number, roll: number) => talkFor(view("vote", { round: { n: 1, current } }), () => roll);
    expect(vote(0, 0.99)).toEqual({ before: null, after: "vote" });
    expect(vote(1, 0.1)).toEqual({ before: "next", after: null });
    expect(vote(1, 0.5)).toEqual({ before: null, after: "vote" });
    expect(vote(1, 0.9)).toEqual({ before: null, after: null });
    expect(talkFor(view("stageVote", { stage: { n: 1, current: 0 } })).after).toBe("stageVote");
  });

  it("matches the result of a matchup", () => {
    const reveal = (a: number, b: number, more: object = {}, random = always) => {
      const sweep = a + b > 0 && (!a || !b) ? (a ? 0 : 1) : null;
      const m = { id: 7, votes: [Array(a).fill("x"), Array(b).fill("x")], help: [false, false], result: { points: [0, 0], sweep, forfeit: null }, ...more };
      return opens(view("reveal", { round: { n: 1, current: 0, order: [7], matchups: [m] } }), random);
    };
    expect(reveal(3, 0)).toBe("sweep");
    expect(reveal(2, 2)).toBe("split");
    expect(reveal(3, 2)).toBe("close");
    expect(reveal(4, 1)).toBe("reveal");
    expect(reveal(4, 1, {}, never)).toBeNull();
    expect(reveal(4, 1, { help: [true, false] })).toBe("helped");
    expect(reveal(0, 0)).toBeNull();
    expect(reveal(0, 0, { result: { points: [1000, 0], sweep: null, forfeit: 0 } })).toBeNull();
  });

  it("tells a landslide from a clean sweep on stage", () => {
    const reveal = (votes: number[], sweep: number | null) => opens(view("stageReveal", {
      stage: { n: 1, current: 0, prompt: { answers: votes.map((v) => ({ votes: v, help: false })), total: votes.reduce((a, b) => a + b, 0), sweep } },
    }));
    expect(reveal([10, 0], 0)).toBe("sweep");
    expect(reveal([1, 19], 1)).toBe("stageLandslide");
    expect(reveal([5, 5, 2], null)).toBe("split");
    expect(reveal([0, 0], null)).toBeNull();
  });
});

describe("asides", () => {
  const lull = (more: Partial<Lull> = {}): Lull => ({ elapsed: 60000, quiet: 60000, left: 40000, said: [], ...more });
  const writing = (done: number, n = 2, mode = "party") =>
    view(mode === "stage" ? "stageAnswer" : "answer", { settings: { mode }, clockMs: 90000, [mode === "stage" ? "stage" : "round"]: { n, done: Array(done).fill("x") } });

  it("welcomes people, then leaves the lobby in peace", () => {
    expect(asideFor(view("lobby"), lull())).toBe("welcome");
    expect(asideFor(view("lobby"), lull({ elapsed: 500 }))).toBeNull();
    expect(asideFor(view("lobby"), lull({ said: ["welcome"], quiet: 20000 }))).toBeNull();
    expect(asideFor(view("lobby"), lull({ said: ["welcome"] }))).toBe("welcome");
    expect(asideFor(view("lobby"), lull({ said: ["welcome", "welcome", "welcome", "welcome"] }))).toBeNull();
    expect(asideFor(view("lobby", { settings: { mode: "stage" } }), lull())).toBe("stageWelcome");
  });

  it("chats while people write, but not over the last seconds", () => {
    expect(asideFor(writing(0), lull())).toBe("writing");
    expect(asideFor(writing(0, 1, "stage"), lull())).toBe("stageWriting");
    expect(asideFor(writing(0), lull({ left: 80000 }))).toBeNull();
    expect(asideFor(writing(0), lull({ left: 15000 }))).toBeNull();
    expect(asideFor(writing(0), lull({ left: 35000, said: ["writing"] }))).toBe("banter");
    expect(asideFor(writing(0, 1), lull({ left: 35000, said: ["writing"] }))).toBeNull();
    expect(asideFor(writing(0), lull({ left: 35000, said: ["writing", "banter"] }))).toBeNull();
  });

  it("nudges the last one writing, once", () => {
    expect(asideFor(writing(3), lull())).toBe("hurry");
    expect(asideFor(writing(3), lull({ said: ["hurry"] }))).toBeNull();
    expect(asideFor(writing(3), lull({ left: 9000 }))).toBeNull();
    expect(asideFor(writing(4), lull())).toBeNull();
  });

  it("waits with the host, and says goodbye once", () => {
    expect(asideFor(view("approving"), lull({ elapsed: 1000 }))).toBeNull();
    expect(asideFor(view("approving"), lull())).toBe("checking");
    expect(asideFor(view("gameOver"), lull())).toBe("goodbye");
    expect(asideFor(view("gameOver"), lull({ said: ["goodbye"] }))).toBeNull();
    expect(asideFor(view("vote"), lull())).toBeNull();
  });
});
