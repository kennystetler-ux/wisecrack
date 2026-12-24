// What the announcer says between prompts. The clips are made ahead by `npm run lines` and kept in
// web/src/voice, so run that after changing any words here. No audio here, so it can be tested.
import type { GameView } from "../../../shared/types";

export const LINES = {
  /** Round 1 starts. */
  start: [
    "Let's get ready to play! Thumbs at the ready!",
    "Let's get ready to play! Stretch your thumbs. Stretch your brain. Here we go!",
    "Welcome, everybody! Let's get cracking!",
    "It's game time! Be funny. Or be loud. Loud also works.",
    "Here we go! Remember, there are no wrong answers. Just sad, quiet ones.",
    "Let's get ready to play! And Grandma, no mercy this time.",
    "Ready, set, be hilarious! No pressure. Okay, a little pressure.",
    "The show is starting! Somebody wake up Dad.",
  ],
  /** Round 2, where points really are doubled. */
  double: [
    "On to the next round! Point totals are doubled!",
    "Round two! Everything is worth double. Even the bad jokes.",
    "Time for round two! Double the points, double the drama.",
    "On to round two! Points are doubled, so your excuses should be too.",
    "Round two! Double points! If you're losing, now would be a great time to stop.",
    "On to the next round! Twice the points. Same amount of talent.",
  ],
  /** Round 3, where points are tripled. */
  triple: [
    "On to round three! Points are tripled!",
    "Round three! Triple points! My beak is sweating.",
    "Here comes round three. Everything is worth triple. Hold on to your eggs!",
    "Round three! Three times the points. Three times the bragging.",
    "Triple points this round! Last place, this is your big moment.",
    "On to the next round! Triple the points. Please, no crying on the snacks.",
  ],
  /** Between writing and voting. Keep these short: see ANSWERS_IN_MS. */
  answers: [
    "Here are your responses!",
    "The answers are in. Oh boy.",
    "Here come your answers. I'm so sorry.",
    "Your answers are ready. My lawyer is nervous.",
    "Okay, let's see what you wrote!",
    "The eggs are laid. Let's crack them open!",
    "Here are your responses. Somebody needs a nap.",
    "I read your answers. I have questions.",
  ],
  /** The scoreboard after a round. */
  scores: [
    "Let's check the scoreboard!",
    "Here's how everybody is doing. Some of you, don't look.",
    "Time for the scores! Remember, it's only a game. Unless you're winning.",
    "Let's see those scores! If you're in last place, the only way is up.",
    "Scoreboard time! Winners, be humble. Losers, blame the chicken.",
    "Here are the scores. I did the math myself. I am a chicken. Good luck.",
  ],
  /** The final round starts; its prompt is read right after. */
  last: [
    "Get ready for the last round! This one is worth the most!",
    "This is it, the last round! Anybody can still win. Probably.",
    "Get ready for the final round! Big points. Bigger egos.",
    "Last round, everybody! Save your best joke for right now.",
    "It's the final round! My feathers are standing up.",
    "Get ready for the last round! Winner gets bragging rights until breakfast.",
  ],
  /** The final's answers go up for a vote. */
  finalVote: [
    "Time to vote! Pick your favorites!",
    "Here are your final answers. Choose wisely. Or just choose.",
    "Voting time! And no, you can't vote for yourself. Nice try.",
    "Look at all these beautiful answers. Pick the ones that made you snort.",
    "Last vote of the game! Make it count!",
  ],
  winner: [
    "We have a winner! Everybody else, you were also here.",
    "That's the game! Winner, take a bow. Everybody else, take a snack.",
    "Winner, winner, no chicken dinner. Please.",
    "Congratulations to our winner! I laughed so hard, I laid an egg.",
    "The game is over! Our champion may now brag for one hour.",
  ],
  tie: [
    "It's a tie! Nobody panic.",
    "It's a tie! You'll have to share the crown. Good luck with that.",
    "A tie! Even I didn't see that coming.",
  ],
} satisfies Record<string, string[]>;
export type Moment = keyof typeof LINES;

/** The clip for a line. The words are part of the name, so an edited line can't play its old recording. */
export function clipName(moment: Moment, line: string): string {
  let h = 5381;
  for (let i = 0; i < line.length; i++) h = ((h * 33) ^ line.charCodeAt(i)) >>> 0;
  return `${moment}-${h.toString(36)}`;
}

/** What this screen calls for, or null when the announcer has nothing to add. */
export function momentFor(s: GameView): Moment | null {
  switch (s.phase) {
    case "answer":
    case "stageAnswer": {
      const n = (s.round ?? s.stage)?.n ?? 1;
      return n === 1 ? "start" : n === 2 ? "double" : n === 3 ? "triple" : null;
    }
    case "answersIn": return "answers";
    case "scores": return "scores";
    case "finalAnswer": return "last";
    case "finalVote": return "finalVote";
    case "gameOver": {
      const scores = Object.values(s.players).filter((p) => !p.audience).map((p) => p.score).sort((a, b) => b - a);
      return scores.length > 1 && scores[0] === scores[1] ? "tie" : "winner";
    }
    default: return null;
  }
}

/** Picks a line that hasn't been used until they all have, and never the same one twice running. */
export function pickLine(moment: Moment, used: string[], random: () => number = Math.random): { line: string; used: string[] } {
  const all = LINES[moment];
  const left = all.filter((l) => used.indexOf(l) < 0);
  const last = used.filter((l) => all.indexOf(l) >= 0).pop();
  const from = left.length ? left : all.filter((l) => l !== last);
  const line = from[Math.floor(random() * from.length)];
  return { line, used: [...(left.length ? used : used.filter((l) => all.indexOf(l) < 0)), line] };
}
