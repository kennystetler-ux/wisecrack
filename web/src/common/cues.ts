// Which sound effects go with what's happening in the game. No audio here, so it can be tested.
import type { GameView } from "../../../shared/types";

export type Cue =
  | "join" | "done" | "vote" | "round" | "final" | "allIn" | "timeUp" | "matchup"
  | "reveal" | "sweep" | "scores" | "winner" | "tick";
export interface CueCall { cue: Cue; n?: number }

/** How many have finished the thing on screen: answers sent, or votes in. */
function progress(s: GameView): number {
  if (s.phase === "answer") return s.round?.done.length ?? 0;
  if (s.phase === "stageAnswer") return s.stage?.done.length ?? 0;
  if (s.phase === "finalAnswer") return s.final?.done.length ?? 0;
  if (s.phase === "vote") return matchup(s)?.voted.length ?? 0;
  if (s.phase === "stageVote") return s.stage?.prompt?.voteCount ?? 0;
  if (s.phase === "finalVote") return s.final?.voteCount ?? 0;
  return 0;
}
const matchup = (s: GameView) => s.round?.matchups.find((m) => m.id === s.round!.order[s.round!.current]);
const WRITING_PHASES = ["answer", "stageAnswer", "finalAnswer"];
const isWriting = (s: GameView) => WRITING_PHASES.indexOf(s.phase) >= 0;

/** The effects for going from one state to the next. `now` is server time. */
export function cuesFor(p: GameView, s: GameView, now: number): CueCall[] {
  if (s.phase === p.phase) {
    if (Object.keys(s.players).length > Object.keys(p.players).length) return [{ cue: "join" }];
    const n = progress(s);
    if (n > progress(p)) return [{ cue: isWriting(s) ? "done" : "vote", n }];
    return [];
  }
  // Answering just ended: did the clock run out, or did everyone finish?
  if (isWriting(p) && !isWriting(s) && s.phase !== "lobby") {
    return [{ cue: p.deadline !== null && now >= p.deadline - 250 ? "timeUp" : "allIn" }];
  }
  switch (s.phase) {
    case "answer":
    case "stageAnswer": return [{ cue: "round" }];
    case "finalAnswer": return [{ cue: "final" }];
    case "vote":
    case "stageVote":
    case "finalVote": return [{ cue: "matchup" }];
    case "reveal": return [{ cue: (matchup(s)?.result?.sweep ?? null) !== null ? "sweep" : "reveal" }];
    case "stageReveal": return [{ cue: (s.stage?.prompt?.sweep ?? null) !== null ? "sweep" : "reveal" }];
    case "finalReveal": return [{ cue: "reveal" }];
    case "scores": return [{ cue: "scores" }];
    case "gameOver": return [{ cue: "winner" }];
    default: return [];
  }
}

/** How many seconds of countdown this moment gets (0: none). */
export function countdownFrom(s: GameView): number {
  if (s.deadline === null) return 0;
  if (isWriting(s)) return 10;
  return s.phase === "vote" || s.phase === "stageVote" || s.phase === "finalVote" ? 5 : 0;
}
