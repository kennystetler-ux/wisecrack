// Keeps answers and names family-friendly: anything containing a blocked word is refused
// before it reaches the host's approval list or the TV. Edit the lists below to taste.
// Silly bathroom words (butt, fart, poop) are allowed on purpose.

/** Blocked anywhere inside a word ("fudge" is fine; anything containing these isn't). */
const STEMS = [
  "fuck", "fuk", "shit", "bitch", "cunt", "whore", "nigger", "nigga", "faggot", "asshole", "motherf",
  "porn", "dildo", "penis", "vagina", "retard", "wank", "jizz", "cum shot", "blowjob", "handjob",
];

/** Blocked as whole words only ("class" and "cocktail" stay fine). */
const WORDS = [
  "ass", "arse", "asses", "dick", "dicks", "cock", "cocks", "tit", "tits", "titty", "boob", "boobs", "boobies",
  "sex", "sexy", "slut", "sluts", "slutty", "damn", "damned", "dammit", "hell", "bastard", "piss", "pissed",
  "kys", "rape", "raped", "rapist", "horny", "boner", "nude", "nudes", "thot",
  "fag", "fags", "dyke", "spic", "chink", "kike", "wetback", "tranny",
];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "+": "t" };
const WORD_SET = new Set(WORDS);
const STEM_LIST = STEMS.map((s) => s.replace(/\s/g, ""));

/** Lowercase letters only, with look-alike digits and symbols turned back into letters. */
function words(text: string): string[] {
  const plain = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[013457@$!+]/g, (c) => LEET[c] ?? c);
  const tokens = plain.split(/[^a-z*]+/).filter((t) => /[a-z]/.test(t)).flatMap(unmask);
  // "f u c k" and "f.u.c.k" become one word.
  const merged: string[] = [];
  let run = "";
  for (const t of tokens) {
    if (t.length === 1) {
      run += t;
      continue;
    }
    if (run) merged.push(run);
    run = "";
    merged.push(t);
  }
  if (run) merged.push(run);
  return merged;
}

/** Letters people hide behind asterisks ("f*ck", "sh*t", "a**"). */
const MASK_FILLS = ["", "a", "e", "i", "o", "u", "s", "ss", "uc", "c", "k", "h"];

/** A word with asterisks becomes every likely spelling (up to two masked spots). */
function unmask(t: string): string[] {
  if (!t.includes("*")) return [t];
  const parts = t.split(/\*+/);
  if (parts.length > 3) return [parts.join("")];
  let forms = [parts[0]];
  for (let i = 1; i < parts.length; i++) forms = forms.flatMap((f) => MASK_FILLS.map((fill) => f + fill + parts[i]));
  return forms;
}

/** "shiiiit" -> "shit": repeated letters collapsed. */
const squeeze = (w: string) => w.replace(/(.)\1+/g, "$1");

/** True if the text contains a blocked word. */
export function isBlocked(text: string): boolean {
  for (const w of words(text)) {
    const forms = [w, squeeze(w)];
    for (const f of forms) {
      if (WORD_SET.has(f)) return true;
      if (STEM_LIST.some((s) => f.includes(s))) return true;
    }
  }
  return false;
}
