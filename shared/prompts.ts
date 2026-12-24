// The deck a game draws from, and filling in prompt codes.
import type { Prompt, Tier } from "./types";

/** The prompts one game uses, picked when it starts. */
export interface Deck {
  /** Prompts for each round before the final, in order. */
  rounds: Prompt[][];
  final: Prompt[];
}

/**
 * Picks prompts for a game: `perRound` for each of `rounds` rounds, from one shuffled pool (a prompt's round doesn't matter), and one for the final.
 * The final uses prompts marked "final" or that ask for three things; with none, it uses a
 * regular prompt (everyone writes three answers to it). Prompts in `avoid` (already played in this room) are used
 * only when nothing fresh is left; a bank that's truly too small repeats rather than stall.
 * `random` returns [0, 1).
 */
export function buildDeck(pool: Prompt[], perRound: number, rounds: number, tier: Tier, random: () => number, avoid: Set<string> = new Set()): Deck {
  const allowed = pool.filter((q) => tier === "10+" || q.tier === "all");
  const shuffle = <T,>(a: T[]) => {
    const out = a.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const used = new Set<string>();
  const take = (want: number, src: Prompt[]): Prompt[] => {
    const got: Prompt[] = [];
    // Fresh prompts first, then ones this room has played.
    const ordered = [...shuffle(src.filter((q) => !avoid.has(q.id))), ...shuffle(src.filter((q) => avoid.has(q.id)))];
    for (const q of ordered) {
      if (got.length >= want) return got;
      if (used.has(q.id)) continue;
      used.add(q.id);
      got.push(q);
    }
    // Still short: repeat prompts rather than stall the game.
    const backup = shuffle(src);
    for (let i = 0; got.length < want && backup.length; i++) got.push(backup[i % backup.length]);
    return got;
  };
  // Final-round prompts: marked "final", or asking for three things ("What are 3 <BLANK>?").
  const isFinal = (q: Prompt) => q.round === "final" || asksForThree(q.text);
  const heads = allowed.filter((q) => !isFinal(q));
  const finals = allowed.filter(isFinal);
  const dealt = Array.from({ length: rounds }, () => take(perRound, heads));
  return { rounds: dealt, final: finals.length ? take(1, finals) : take(1, heads) };
}

/**
 * Prompts that ask for three answers, so they belong in the final round:
 * "What are 3 ...", "What are three ...", "Three ...", "Name 3 ...", "List three ...".
 */
export const asksForThree = (text: string) =>
  /^\s*(what\s+(are|were|would\s+be)\s+(your\s+|the\s+)?|name\s+|list\s+|give\s+(me\s+)?)?(3|three)\b/i.test(text);

// ------------------------------------------------------------ prompt codes

/** How a blank to fill in is written in the bank: <BLANK>, or a run of underscores. */
const BLANK_CODES = /<\s*blank\s*>|_{3,}/gi;
/** A random player's name goes here: <ANYPLAYER> or <ANY PLAYER>. */
const PLAYER_CODES = /<\s*any\s*player\s*>/gi;
/** The one form screens draw as an underline. */
export const BLANK = "<BLANK>";

/**
 * Prepares a prompt for a game: blanks become BLANK, and each <ANYPLAYER> becomes a name
 * from `names` (in order, so pass them shuffled; reused if there are more codes than names).
 */
export function fillPrompt(text: string, names: string[]): string {
  let i = 0;
  return text
    .replace(BLANK_CODES, BLANK)
    .replace(PLAYER_CODES, () => (names.length ? names[i++ % names.length] : "someone"));
}

/** Splits a prepared prompt around its blanks, for drawing underlines. */
export const splitBlanks = (text: string): string[] => text.split(BLANK);

// ------------------------------------------------------------ the announcer's recordings

/** The words the announcer says for a prompt. A recording can't know who's playing, so a name becomes "you-know-who". */
export const spoken = (text: string): string => {
  const said = text.replace(BLANK_CODES, " blank ").replace(PLAYER_CODES, "you-know-who")
    .replace(/\s+/g, " ").replace(/ ([,.!?:;”’)])/g, "$1").replace(/([“‘(/]) /g, "$1").trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
};

/** The recording for a prompt. The words make the name, so an edited prompt can't play its old recording. */
export function promptClip(text: string): string {
  const said = spoken(text);
  let a = 5381, b = 52711;
  for (let i = 0; i < said.length; i++) {
    a = (Math.imul(a, 33) ^ said.charCodeAt(i)) >>> 0;
    b = (Math.imul(b, 31) + said.charCodeAt(i)) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}
