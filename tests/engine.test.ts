import { describe, expect, it } from "vitest";
import { actingHost, createGame, reduce } from "../shared/engine";
import type { Action, GameState } from "../shared/types";

let clock = 1_000_000;
function act(s: GameState, a: Action): GameState {
  clock += 10;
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
    expect(reduce(s, { type: "start", playerId: "a1234567" }, clock).error).toMatch(/at least 3/);
  });
});
