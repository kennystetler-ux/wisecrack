// The announcer: plays recordings of each prompt (npm run prompts) and of the set lines (npm run lines).
// A prompt that's new since the last recording is read by the browser's own voice instead.
import { promptClip, spoken } from "../../../shared/prompts";
import { LIGHT } from "./light";
import { LINES, clipName, pickLine, type Moment } from "./lines";
import { playClip, soundPrefs, voiceContext, type Clip } from "./sound";
import { VOICE } from "./voices";

/** A prompt as this screen gets it. `clip` is missing in rooms opened before clips existed. */
export interface Said { prompt: string; clip?: string }

/** This game's prompts, fetched ahead. null: there's no recording. */
const prompts = new Map<string, Promise<ArrayBuffer | null>>();
function promptFile({ prompt, clip }: Said): Promise<ArrayBuffer | null> {
  const name = clip ?? promptClip(prompt);
  let f = prompts.get(name);
  if (!f) {
    f = fetch(`/prompts/${name}.mp3`).then((r) => {
      if (r.ok) return r.arrayBuffer();
      if (r.status === 404) return null;
      throw new Error(`prompt clip ${r.status}`);
    });
    f.catch(() => prompts.delete(name)); // a network blip: try again when it's wanted
    prompts.set(name, f);
  }
  return f;
}

/** Fetches these prompts' recordings (about 30 KB each) and forgets older ones. */
export function prepareLines(coming: Said[]) {
  if (!soundPrefs().voice) return;
  const want = coming.map((s) => s.clip ?? promptClip(s.prompt));
  prompts.forEach((_, name) => { if (want.indexOf(name) < 0) prompts.delete(name); });
  coming.forEach((s) => { promptFile(s).catch(() => {}); });
}

let turn = 0;
let clip: Clip | null = null;

export function hush() {
  turn++;
  clip?.stop();
  clip = null;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

// ------------------------------------------------------------------ set lines, recorded ahead (lines.ts)

const recorded = import.meta.glob<string>("../voice/*.mp3", { eager: true, query: "?url", import: "default" });
const files = new Map<string, Promise<ArrayBuffer>>();
function fileFor(moment: Moment, line: string): Promise<ArrayBuffer> {
  const url = recorded[`../voice/${clipName(moment, line)}.mp3`];
  let f = files.get(url);
  if (!f) {
    f = url ? fetch(url).then((r) => { if (!r.ok) throw new Error(`voice clip ${r.status}`); return r.arrayBuffer(); }) : Promise.reject(new Error(`No recording of "${line}": npm run lines`));
    f.catch(() => files.delete(url));
    files.set(url, f);
  }
  return f;
}

/** Fetches the set lines (about 1.5 MB in all) so they start on cue. */
export function warmUpLines() {
  (Object.keys(LINES) as Moment[]).forEach((m) => LINES[m].forEach((l) => { fileFor(m, l).catch(() => {}); }));
}

/** Lines already used on this screen, so the next game gets fresh ones. */
const USED = "wisecrack:linesUsed";
function nextLine(moment: Moment): string {
  let used: string[] = [];
  try { const saved = JSON.parse(localStorage.getItem(USED) ?? "[]"); if (Array.isArray(saved)) used = saved; } catch { /* start over */ }
  const pick = pickLine(moment, used);
  try { localStorage.setItem(USED, JSON.stringify(pick.used)); } catch { /* storage off */ }
  return pick.line;
}

/** Says something for this moment. Settles when it's over: true if nothing cut it off. */
export async function sayLine(moment: Moment, onMouth: (open: number) => void): Promise<boolean> {
  hush();
  const mine = turn;
  const ctx = voiceContext();
  if (!soundPrefs().voice || !ctx) return true;
  try {
    const buf = await ctx.decodeAudioData((await fileFor(moment, nextLine(moment))).slice(0));
    if (mine !== turn) return false;
    clip = playClip(buf, VOICE.lift, onMouth);
    await clip.done;
  } catch (e) {
    console.warn("Skipped an announcer line:", e);
  }
  return mine === turn;
}

/** Reads a prompt aloud. `onMouth` gets 0-1 as the voice opens and closes, then 0 at the end. */
export async function announce(said: Said, onMouth: (open: number) => void) {
  hush();
  const mine = turn;
  const ctx = voiceContext();
  if (!soundPrefs().voice || !ctx) return;
  // On a stuck connection the browser's voice steps in, so the prompt isn't read halfway through voting.
  const late = new Promise<null>((res) => setTimeout(() => res(null), 2500));
  let buf: AudioBuffer | null = null;
  try {
    const file = await Promise.race([promptFile(said), late]);
    if (file) buf = await ctx.decodeAudioData(file.slice(0));
  } catch (e) {
    console.warn("Couldn't play a prompt's recording:", e);
  }
  if (mine !== turn) return;
  if (buf) clip = playClip(buf, VOICE.lift, onMouth);
  else browserVoice(spoken(said.prompt), onMouth);
}

/** The stand-in: whatever voice the computer has, pitched up. */
function browserVoice(text: string, onMouth: (open: number) => void) {
  if (!("speechSynthesis" in window) || (LIGHT && !window.speechSynthesis.getVoices().length)) return;
  const { volume } = soundPrefs();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.pitch = 1.8;
  u.rate = 1.05;
  u.volume = Math.min(1, volume * 1.2);
  let flap: ReturnType<typeof setInterval> | undefined;
  const done = () => { clearInterval(flap); onMouth(0); };
  u.onstart = () => { let n = 0; flap = setInterval(() => onMouth(n++ % 2 ? 0.15 : 0.8), 110); };
  u.onend = done;
  u.onerror = done;
  window.speechSynthesis.speak(u);
}
