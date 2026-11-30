// Reading prompt lists from CSV (as exported by Google Sheets, Excel or Numbers).
import type { Prompt, Tier } from "./types";

export const PROMPT_MAX = 140;

/** Splits CSV text into rows of cells. Handles quotes, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const quote = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => quote(String(c))).join(",")).join("\n") + "\n";

export type NewPrompt = Omit<Prompt, "id"> & { active: boolean };
export interface ImportRow { line: number; prompt?: NewPrompt; skip?: string; raw: string }

/**
 * "Round 1", "1" -> "1"; "round 2" -> "2"; "Final", "3", "Round 3" -> "final" (the third
 * round is the final). Rows for either of rounds 1 and 2 go in round 1.
 */
export function readRound(v: string): Prompt["round"] | null {
  const s = v.trim().toLowerCase();
  if (/^last$/.test(s) || /\bfinal\b/.test(s) || /^(round\s*)?3$/.test(s)) return "final";
  if (/^(round\s*)?1$/.test(s)) return "1";
  if (/^(round\s*)?2$/.test(s)) return "2";
  if (/^(both|any|either|1\s*(-|or|&|and|\/)\s*2|rounds?\s*1\s*(-|or|&|and|\/)\s*2)$/.test(s)) return "1";
  return null;
}

/** "All ages", "all", "everyone" -> "all"; anything mentioning 10 -> "10+". */
export function readTier(v: string): Tier | null {
  const s = v.trim().toLowerCase();
  if (s === "" || /^(all|all ages|everyone|kids|family|e)$/.test(s)) return "all";
  if (/10/.test(s)) return "10+";
  return null;
}

/** Blank counts as yes. */
export function readActive(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (s === "" || /^(1|y|yes|true|x|✓|✔|active|on|keep)$/.test(s)) return true;
  if (/^(0|n|no|false|inactive|off|cut)$/.test(s)) return false;
  return null;
}

const HEADERS = {
  text: /^(text|prompt|prompts|question)$/,
  round: /^(round|rounds)$/,
  tier: /^(tier|age|ages|age tier|rating)$/,
  active: /^(active|keep|keep\?|on|enabled)$/,
};

/**
 * Turns CSV rows into prompts. The first row must name the columns: a text column
 * ("text" or "prompt") and a "round" column are required; "tier" and "active" are optional
 * (missing means all ages and active). Other columns are ignored.
 */
export function readPromptCsv(text: string): { rows: ImportRow[]; error?: string } {
  const cells = parseCsv(text);
  if (cells.length < 2) return { rows: [], error: "The file needs a header row and at least one prompt." };
  const head = cells[0].map((h) => h.trim().toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ti = col(HEADERS.text);
  const ri = col(HEADERS.round);
  const gi = col(HEADERS.tier);
  const ai = col(HEADERS.active);
  if (ti < 0) return { rows: [], error: 'No prompt column. Name one column "text" or "prompt".' };
  if (ri < 0) return { rows: [], error: 'No round column. Name one column "round" (1, 2, or 3 / final).' };
  const seen = new Set<string>();
  const rows = cells.slice(1).map((r, i): ImportRow => {
    const line = i + 2;
    const raw = r.join(", ");
    const t = (r[ti] ?? "").replace(/\s+/g, " ").trim();
    if (!t) return { line, raw, skip: "No prompt text." };
    if (t.length > PROMPT_MAX) return { line, raw, skip: `Longer than ${PROMPT_MAX} characters.` };
    const round = readRound(r[ri] ?? "");
    if (!round) return { line, raw, skip: `Round "${r[ri] ?? ""}" isn't 1, 2, 3 or final.` };
    const tier = gi < 0 ? "all" : readTier(r[gi] ?? "");
    if (!tier) return { line, raw, skip: `Tier "${r[gi]}" isn't "all ages" or "10+".` };
    const active = ai < 0 ? true : readActive(r[ai] ?? "");
    if (active === null) return { line, raw, skip: `Active "${r[ai]}" isn't yes or no.` };
    const key = t.toLowerCase();
    if (seen.has(key)) return { line, raw, skip: "Same prompt as an earlier row." };
    seen.add(key);
    return { line, raw, prompt: { text: t, round, tier, active } };
  });
  return { rows };
}
