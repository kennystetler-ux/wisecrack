// Prompts for tests only. The game itself deals from the prompt bank (D1).
import type { Prompt, Tier } from "../shared/types";

const p = (id: string, round: Prompt["round"], text: string, tier: Tier = "all"): Prompt => ({ id, round, text, tier });

export const TEST_PROMPTS: Prompt[] = [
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
