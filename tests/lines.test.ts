import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINES, clipName, momentFor, pickLine, type Moment } from "../web/src/common/lines";
import type { GameView } from "../shared/types";

const moments = Object.keys(LINES) as Moment[];
const view = (phase: string, more: object = {}) => ({ phase, players: {}, round: null, stage: null, ...more }) as unknown as GameView;

describe("announcer lines", () => {
  it("has a recording for every line, and no leftovers (npm run lines)", () => {
    const want = moments.flatMap((m) => LINES[m].map((l) => `${clipName(m, l)}.mp3`)).sort();
    expect(readdirSync("web/src/voice").sort()).toEqual(want);
    expect(new Set(want).size).toBe(want.length);
  });

  it("only promises double or triple points when they're real", () => {
    const at = (n: number) => momentFor(view("answer", { round: { n } }));
    expect([at(1), at(2), at(3)]).toEqual(["start", "double", "triple"]);
    expect(momentFor(view("stageAnswer", { stage: { n: 2 } }))).toBe("double");
    expect(momentFor(view("vote", { round: { n: 2 } }))).toBeNull();
  });

  it("knows a tie from a win, ignoring the audience", () => {
    const p = (score: number, audience = false) => ({ score, audience });
    expect(momentFor(view("gameOver", { players: { a: p(9), b: p(5) } }))).toBe("winner");
    expect(momentFor(view("gameOver", { players: { a: p(9), b: p(9) } }))).toBe("tie");
    expect(momentFor(view("gameOver", { players: { a: p(9), b: p(5), c: p(9, true) } }))).toBe("winner");
  });

  it("uses every line once before repeating, and never twice running", () => {
    let used: string[] = ["something else"];
    let before = "";
    for (let lap = 0; lap < 5; lap++) {
      const said: string[] = [];
      for (let i = 0; i < LINES.tie.length; i++) {
        const pick = pickLine("tie", used);
        expect(pick.line).not.toBe(before);
        before = pick.line;
        said.push(pick.line);
        used = pick.used;
      }
      if (lap === 0) expect(new Set(said).size).toBe(LINES.tie.length);
    }
    expect(used).toContain("something else");
    expect(used.length).toBeLessThanOrEqual(LINES.tie.length + 1);
  });
});
