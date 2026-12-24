// The announcer: reads each prompt aloud in a cartoon voice, made on this computer.
// Lines are made ahead while people type. If the voice model can't load, or a line isn't
// ready in time, the browser's own voice reads it instead.
import kokoroLib from "../../../node_modules/kokoro-js/dist/kokoro.web.js?url";
import { splitBlanks } from "../../../shared/prompts";
import { LINES, clipName, pickLine, type Moment } from "./lines";
import { playClip, soundPrefs, voiceContext, type Clip } from "./sound";
import { VOICE } from "./voices";

let worker: Worker | null = null;
let broken = false;
const lines = new Map<string, { clip: Promise<AudioBuffer | null>; settle: (b: AudioBuffer | null) => void }>();

/** The words to say for a prompt: a blank is read as "blank". */
export const spoken = (prompt: string) => splitBlanks(prompt).join(" blank ").replace(/\s+/g, " ").replace(/ ([,.!?])/g, "$1").trim();

function giveUp() {
  broken = true;
  worker?.terminate();
  worker = null;
  lines.forEach((l) => l.settle(null));
  lines.clear();
}

/** Starts loading the voice. Call once sound is on. */
export function warmUpVoice() {
  if (worker || broken || !soundPrefs().voice) return;
  try {
    worker = new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
  } catch {
    broken = true;
    return;
  }
  worker.onerror = giveUp;
  worker.onmessage = (ev: MessageEvent<{ t: string; text: string; audio: Float32Array | null; rate: number }>) => {
    const m = ev.data;
    if (m.t === "failed") return giveUp();
    if (m.t !== "line") return;
    const ctx = voiceContext();
    let buf: AudioBuffer | null = null;
    if (ctx && m.audio && m.audio.length) {
      buf = ctx.createBuffer(1, m.audio.length, m.rate);
      buf.getChannelData(0).set(m.audio);
    }
    lines.get(m.text)?.settle(buf);
  };
  worker.postMessage({ t: "load", lib: new URL(kokoroLib, location.href).href });
}

function lineFor(text: string): Promise<AudioBuffer | null> {
  const have = lines.get(text);
  if (have) return have.clip;
  warmUpVoice();
  if (!worker) return Promise.resolve(null);
  let settle: (b: AudioBuffer | null) => void = () => {};
  const clip = new Promise<AudioBuffer | null>((res) => { settle = res; });
  lines.set(text, { clip, settle });
  worker.postMessage({ t: "say", text, voice: VOICE.voice, speed: VOICE.speed });
  return clip;
}

/** Makes these prompts' lines ahead of time, in this order, and forgets older ones. */
export function prepareLines(prompts: string[]) {
  if (!soundPrefs().voice || broken) return;
  const want = prompts.map(spoken);
  lines.forEach((l, text) => { if (want.indexOf(text) < 0) { l.settle(null); lines.delete(text); } });
  want.forEach(lineFor);
  worker?.postMessage({ t: "order", texts: want });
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

/**
 * Reads a prompt aloud. `onMouth` gets 0-1 as the voice opens and closes,
 * then 0 at the end. `patience` (ms): how long to hold for a line that's still being made before the
 * browser's voice steps in. */
export async function announce(prompt: string, onMouth: (open: number) => void, patience = 2500) {
  hush();
  if (!soundPrefs().voice) return;
  const mine = turn;
  const text = spoken(prompt);
  const line = lineFor(text);
  worker?.postMessage({ t: "say", text, voice: VOICE.voice, speed: VOICE.speed, now: true });
  const late = new Promise<null>((res) => setTimeout(() => res(null), patience));
  const buf = await Promise.race([line, late]);
  if (mine !== turn) return;
  if (buf) {
    clip = playClip(buf, VOICE.lift, onMouth);
    return;
  }
  browserVoice(text, onMouth);
}

/** The stand-in: whatever voice the computer has, pitched up. */
function browserVoice(text: string, onMouth: (open: number) => void) {
  if (!("speechSynthesis" in window)) return;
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
