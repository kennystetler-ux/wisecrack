import { describe, expect, it } from "vitest";
import { countdownFrom, cuesFor } from "../web/src/common/cues";
import type { GameView, Phase } from "../shared/types";

/** Just the parts of a view that the sound looks at. */
function view(phase: Phase, over: Record<string, unknown> = {}): GameView {
  return { phase, players: { a: {}, b: {} }, settings: { rounds: 3 }, deadline: null, round: null, stage: null, final: null, ...over } as unknown as GameView;
}
const round = (n: number, m: Record<string, unknown> = {}, done: string[] = []) =>
  ({ n, order: [0], current: 0, done, matchups: [{ id: 0, voted: [], result: null, ...m }] });
const names = (p: GameView, s: GameView, now = 0) => cuesFor(p, s, now).map((c) => c.cue);

describe("effects", () => {
  it("tells time running out from everyone finishing", () => {
    const p = view("answer", { round: round(1), deadline: 10_000 });
    expect(names(p, view("answersIn"), 10_050)).toEqual(["timeUp"]);
    expect(names(p, view("approving"), 4_000)).toEqual(["allIn"]);
  });
  it("marks a sweep, including one by the first side", () => {
    const p = view("vote", { round: round(1) });
    expect(names(p, view("reveal", { round: round(1, { result: { sweep: 0 } }) }))).toEqual(["sweep"]);
    expect(names(p, view("reveal", { round: round(1, { result: { sweep: null } }) }))).toEqual(["reveal"]);
  });
  it("counts answers and votes as they come in, and stays quiet otherwise", () => {
    expect(cuesFor(view("answer", { round: round(1) }), view("answer", { round: round(1, {}, ["a"]) }), 0)).toEqual([{ cue: "done", n: 1 }]);
    expect(cuesFor(view("vote", { round: round(1) }), view("vote", { round: round(1, { voted: ["a", "b"] }) }), 0)).toEqual([{ cue: "vote", n: 2 }]);
    expect(cuesFor(view("vote", { round: round(1) }), view("vote", { round: round(1) }), 0)).toEqual([]);
  });
  it("is silent going back to the lobby", () => {
    expect(names(view("gameOver"), view("lobby"))).toEqual([]);
  });
});

describe("countdown", () => {
  it("runs 10 s for writing, 5 s for votes, and not at all without a clock", () => {
    expect(countdownFrom(view("finalAnswer", { deadline: 1 }))).toBe(10);
    expect(countdownFrom(view("vote", { deadline: 1 }))).toBe(5);
    expect(countdownFrom(view("reveal", { deadline: 1 }))).toBe(0);
    expect(countdownFrom(view("answer"))).toBe(0);
  });
});
