// Placeholder prompts for testing, and the deck a game draws from.
// The real bank lives in D1 (step 4); these seed it.
import type { Prompt, Tier } from "./types";

const p = (id: string, round: Prompt["round"], text: string, tier: Tier = "all"): Prompt => ({ id, round, text, tier });

export const SEED_PROMPTS: Prompt[] = [
  p("s01", "1", "The worst thing to find in your cereal box"),
  p("s02", "1", "A terrible name for a pet goldfish"),
  p("s03", "1", "What the dog is really thinking during dinner"),
  p("s04", "1", "The secret ingredient in Grandma's famous cookies"),
  p("s05", "1", "A flavor of ice cream that got rejected"),
  p("s06", "1", "The worst superpower to have at school"),
  p("s07", "1", "What's really at the bottom of the laundry basket"),
  p("s08", "1", "A bad thing to yell on a roller coaster"),
  p("s09", "1", "The real reason the dinosaurs disappeared"),
  p("s10", "1", "A new rule for long car rides"),
  p("s11", "1", "A strange thing to bring to show-and-tell"),
  p("s12", "1", "The worst thing to hear from your dentist", "10+"),
  p("s13", "2", "A terrible theme for a birthday party"),
  p("s14", "2", "What the moon does all day"),
  p("s15", "2", "The title of the world's most boring movie"),
  p("s16", "2", "A new holiday everyone should celebrate"),
  p("s17", "2", "Something you should never say to a pirate"),
  p("s18", "2", "The worst advice a fortune cookie could give"),
  p("s19", "2", "A weird thing in the school lost and found"),
  p("s20", "2", "What cats write in their diaries"),
  p("s21", "2", "A bad name for a superhero"),
  p("s22", "2", "A bad text to accidentally send your teacher", "10+"),
  p("s23", "2", "The most awkward thing that could happen at a wedding", "10+"),
  p("s24", "2", "The worst excuse for not doing your chores"),
  p("s25", "final", "Three things to pack for a trip to the moon"),
  p("s26", "final", "Three words that describe a perfect Saturday"),
  p("s27", "final", "Three things a robot would order at a restaurant"),
  p("s28", "final", "Three bad names for a brand-new planet"),
  p("s29", "final", "Three things you'd find in a wizard's backpack"),
  p("s30", "final", "Three ways to annoy a dragon", "10+"),
];

/** The prompts one game uses, picked when it starts. */
export interface Deck {
  r1: Prompt[];
  r2: Prompt[];
  final: Prompt[];
}

/**
 * Picks prompts for a game of `players` contestants: one per player for each of rounds 1
 * and 2, and one final. Prefers each round's own prompts; if a round runs short it borrows
 * from the other round, and only repeats when the bank is truly too small. Prompts in
 * `avoid` (already played in this room) are used only when nothing fresh is left.
 * `random` returns [0, 1).
 */
export function buildDeck(pool: Prompt[], players: number, tier: Tier, random: () => number, avoid: Set<string> = new Set()): Deck {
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
  const take = (want: number, ...sources: Prompt[][]): Prompt[] => {
    const got: Prompt[] = [];
    // Fresh prompts from every source (own round first), then ones this room has played.
    const ordered = [
      ...sources.flatMap((src) => shuffle(src.filter((q) => !avoid.has(q.id)))),
      ...sources.flatMap((src) => shuffle(src.filter((q) => avoid.has(q.id)))),
    ];
    for (const q of ordered) {
      if (got.length >= want) return got;
      if (used.has(q.id)) continue;
      used.add(q.id);
      got.push(q);
    }
    // Still short: repeat prompts rather than stall the game.
    const backup = shuffle(sources.flat());
    for (let i = 0; got.length < want && backup.length; i++) got.push(backup[i % backup.length]);
    return got;
  };
  const r1 = allowed.filter((q) => q.round === "1");
  const r2 = allowed.filter((q) => q.round === "2");
  const fin = allowed.filter((q) => q.round === "final");
  return {
    r1: take(players, r1, r2),
    r2: take(players, r2, r1),
    final: take(1, fin.length ? fin : pool.filter((q) => q.round === "final")),
  };
}
