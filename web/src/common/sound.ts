// The TV's sound: the owner's looping music track, plus synthesized effects (no files).
import swing from "../music/swing.mp3";
import type { Cue } from "./cues";
import { LIGHT } from "./light";

/**
 * This game's one track ("Buant Boardgame Swing"; each of the owner's games has its own).
 * It plays from the start, then repeats loopStart..loopEnd (seconds) for good.
 * scripts/make-loops.py finds the points and bakes the crossfade into the file.
 */
const TRACK = { url: swing, loopStart: 2.79, loopEnd: 111.039 };
/** Music sits under the effects and the room's laughter. */
const MUSIC_LEVEL = 0.45;

interface Mixer { ctx: AudioContext; master: GainNode; music: GainNode; hush: GainNode; talk: GainNode; dip: GainNode; fx: GainNode }
let mix: Mixer | null = null;

// ------------------------------------------------------------------ volume (kept on this screen)

const PREFS = "wisecrack:tvSound";
export interface SoundPrefs { music: boolean; voice: boolean; volume: number }
let prefs: SoundPrefs = { music: true, voice: true, volume: 0.8 };
try {
  const saved = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<SoundPrefs>;
  if (typeof saved.music === "boolean") prefs.music = saved.music;
  if (typeof saved.voice === "boolean") prefs.voice = saved.voice;
  if (typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 1) prefs.volume = saved.volume;
} catch { /* storage off or unreadable: keep the defaults */ }

export const soundPrefs = () => prefs;
export function setSoundPrefs(patch: Partial<SoundPrefs>): SoundPrefs {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* fine, just not remembered */ }
  if (mix) {
    glide(mix.master.gain, prefs.volume * prefs.volume, 0.03);
    glide(mix.music.gain, prefs.music ? MUSIC_LEVEL : 0, 0.15);
  }
  return prefs;
}

function glide(p: AudioParam, to: number, tc: number, at = mix!.ctx.currentTime) {
  p.setTargetAtTime(to, at, tc);
}

/** Must be called from a tap/click so browsers allow audio. */
export function unlockAudio() {
  if (!mix) {
    // The music is held unpacked, about 43 MB at a computer's usual rate; a TV gets a smaller copy.
    const ctx = LIGHT ? new AudioContext({ sampleRate: 32000 }) : new AudioContext();
    const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);
    const master = gain(prefs.volume * prefs.volume, limiter);
    const music = gain(prefs.music ? MUSIC_LEVEL : 0, master);
    const hush = gain(1, music);
    const talk = gain(1, hush);
    mix = { ctx, master, music, hush, talk, dip: gain(1, talk), fx: gain(1, master) };
    // A sleeping computer or a changed speaker can pause the sound: bring it back on the next chance.
    for (const ev of ["pointerdown", "keydown", "visibilitychange"]) document.addEventListener(ev, () => { if (!document.hidden) unlockAudio(); });
  }
  if (mix.ctx.state !== "running") mix.ctx.resume().catch(() => {});
}

// ------------------------------------------------------------------ music

let track: Promise<AudioBuffer> | null = null;
function loadTrack(): Promise<AudioBuffer> {
  if (track) return track;
  const { ctx } = mix!;
  const p = fetch(TRACK.url)
    .then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
    .then((data) => new Promise<AudioBuffer>((res, rej) => { ctx.decodeAudioData(data, res, rej); }));
  track = p;
  p.catch(() => { track = null; }); // try again next time it's wanted
  return p;
}

let wanted = false;
let playing: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

/** Starts the music (it then loops until stopped). Does nothing if it's already playing. */
export async function startMusic() {
  wanted = true;
  if (!mix || playing) return;
  let buffer: AudioBuffer;
  try { buffer = await loadTrack(); } catch { return; } // no music is fine; the game goes on
  if (!wanted || playing) return;
  const src = mix.ctx.createBufferSource();
  const gain = mix.ctx.createGain();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = TRACK.loopStart;
  src.loopEnd = TRACK.loopEnd;
  src.connect(gain).connect(mix.dip);
  src.start();
  playing = { src, gain };
}

/** Fades the music out. */
export function stopMusic() {
  wanted = false;
  if (!mix || !playing) return;
  glide(playing.gain.gain, 0, 0.25);
  playing.src.stop(mix.ctx.currentTime + 1.5);
  playing = null;
}

/** Holds the music lower while the clock runs out. */
export function hushMusic(on: boolean) {
  if (mix) glide(mix.hush.gain, on ? 0.5 : 1, on ? 0.4 : 0.2);
}

/** Dips the music for a moment so a big sound lands. */
function dipFor(start: number, secs: number) {
  if (!mix) return;
  const t = mix.ctx.currentTime + start;
  mix.dip.gain.cancelScheduledValues(t);
  glide(mix.dip.gain, 0.3, 0.05, t);
  glide(mix.dip.gain, 1, 0.35, t + secs);
}

// ------------------------------------------------------------------ the announcer's clips

/** `done` settles when the clip ends or is stopped. */
export interface Clip { stop: () => void; done: Promise<void> }
export const voiceContext = () => mix?.ctx ?? null;

/** Plays a spoken line over lowered music, reporting how open the mouth should be. */
export function playClip(buffer: AudioBuffer, rate: number, onMouth: (open: number) => void): Clip {
  if (!mix) return { stop: () => {}, done: Promise.resolve() };
  const { ctx, fx, talk } = mix;
  const src = ctx.createBufferSource();
  const level = ctx.createGain();
  const meter = ctx.createAnalyser();
  meter.fftSize = 512;
  level.gain.value = 1.5;
  src.buffer = buffer;
  src.playbackRate.value = rate;
  src.connect(meter).connect(level).connect(fx);
  const wave = new Float32Array(meter.fftSize);
  let frame = 0;
  let over = false;
  let finish: () => void = () => {};
  const done = new Promise<void>((res) => { finish = res; });
  const watch = () => {
    meter.getFloatTimeDomainData(wave);
    let sum = 0;
    for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
    onMouth(Math.min(1, Math.sqrt(sum / wave.length) * 7));
    frame = requestAnimationFrame(watch);
  };
  const end = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    onMouth(0);
    glide(talk.gain, 1, 0.3);
    finish();
  };
  src.onended = end;
  glide(talk.gain, 0.4, 0.08);
  src.start();
  frame = requestAnimationFrame(watch);
  return { stop: () => { try { src.stop(); } catch { /* already over */ } end(); }, done };
}

// ------------------------------------------------------------------ effects

/** Note frequency from a MIDI number (60 = middle C). */
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function tone(freq: number, start: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) {
  if (!mix) return;
  const { ctx, fx } = mix;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(fx);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** A burst of noise through a band filter: brushes, snares, whooshes. */
function noise(start: number, dur: number, vol: number, from: number, to = from, q = 0.7) {
  if (!mix) return;
  const { ctx, fx } = mix;
  const t0 = ctx.currentTime + start;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  filter.type = "bandpass";
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t0);
  if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  gain.gain.value = vol;
  src.buffer = buf;
  src.connect(filter).connect(gain).connect(fx);
  src.start(t0);
}

/** A wooden marimba note: a round tone with a short bright knock on top. */
function mallet(note: number, start: number, vol = 0.3, dur = 0.5) {
  tone(hz(note), start, dur, "sine", vol);
  tone(hz(note) * 4, start, dur * 0.2, "sine", vol * 0.35);
  noise(start, 0.015, vol * 0.5, 2500);
}
const chord = (notes: number[], start: number, vol: number, dur: number) => notes.forEach((n) => mallet(n, start, vol, dur));
const roll = (start: number, dur: number, vol: number) => {
  const hits = Math.round(dur / 0.045);
  for (let i = 0; i < hits; i++) noise(start + i * 0.045, 0.05, vol * (0.35 + (0.65 * i) / hits), 1600);
};
const cymbal = (start: number, vol: number) => noise(start, 0.9, vol, 7000, 5000, 0.4);
const boom = (start: number, vol: number) => tone(120, start, 0.35, "sine", vol, 45);

/** Notes that climb as more people finish: C major pentatonic. */
const CLIMB = [72, 74, 76, 79, 81, 84, 86, 88, 91];

const EFFECTS: Record<Cue, (start: number, n: number) => void> = {
  join: (t) => { mallet(76, t, 0.3); mallet(83, t + 0.09, 0.3); },
  /** Someone sent all their answers. */
  done: (t, n) => { mallet(CLIMB[(n - 1) % CLIMB.length], t, 0.28); noise(t, 0.04, 0.12, 900); },
  /** A vote came in. */
  vote: (t, n) => tone(hz(CLIMB[(n - 1) % CLIMB.length]), t, 0.09, "triangle", 0.12, hz(CLIMB[(n - 1) % CLIMB.length] + 5)),
  round: (t) => {
    dipFor(t, 1.1);
    [67, 72, 76, 79].forEach((n, i) => mallet(n, t + i * 0.11, 0.35));
    chord([72, 76, 79, 84], t + 0.5, 0.24, 0.9);
    boom(t + 0.5, 0.4);
    cymbal(t + 0.5, 0.16);
  },
  final: (t) => {
    dipFor(t, 2);
    roll(t, 0.9, 0.3);
    [60, 64, 67, 72, 76, 79].forEach((n, i) => mallet(n, t + 0.3 + i * 0.1, 0.3));
    chord([72, 76, 79, 84, 88], t + 0.95, 0.24, 1.3);
    boom(t + 0.95, 0.5);
    cymbal(t + 0.95, 0.24);
  },
  /** Everyone answered before the clock ran out. */
  allIn: (t) => { dipFor(t, 0.6); [79, 84, 88].forEach((n, i) => mallet(n, t + i * 0.08, 0.32, 0.6)); },
  /** The clock ran out. */
  timeUp: (t) => {
    dipFor(t, 0.9);
    [0, 0.16, 0.32].forEach((d) => { tone(hz(88), t + d, 0.13, "triangle", 0.3); tone(hz(95), t + d, 0.1, "sine", 0.14); });
    tone(hz(60), t + 0.5, 0.5, "triangle", 0.35, hz(48));
    boom(t + 0.5, 0.4);
  },
  /** A new pair of answers slides in. */
  matchup: (t) => { dipFor(t, 0.4); noise(t, 0.32, 0.35, 500, 3500, 1.2); mallet(72, t + 0.24, 0.32); mallet(79, t + 0.36, 0.32); },
  /** The votes flip over; the author pops in at 1 s and the points at 1.4 s. */
  reveal: (t) => {
    dipFor(t, 1.6);
    boom(t, 0.45);
    chord([67, 72], t, 0.26, 0.5);
    mallet(76, t + 1, 0.3);
    chord([79, 84], t + 1.4, 0.3, 0.8);
  },
  sweep: (t) => {
    dipFor(t, 2.9);
    boom(t, 0.45);
    chord([67, 72], t, 0.26, 0.5);
    roll(t + 0.35, 0.85, 0.32);
    boom(t + 1.2, 0.55);
    cymbal(t + 1.2, 0.28);
    [72, 76, 79, 84, 79, 84, 88].forEach((n, i) => mallet(n, t + 1.2 + i * 0.11, 0.34));
    chord([76, 79, 84, 88], t + 2, 0.24, 1.1);
  },
  scores: (t) => {
    dipFor(t, 1.3);
    roll(t, 0.7, 0.26);
    chord([65, 69, 72], t + 0.7, 0.24, 0.4);
    chord([67, 72, 76, 79], t + 0.95, 0.26, 1);
    cymbal(t + 0.95, 0.15);
  },
  winner: (t) => {
    roll(t, 1, 0.34);
    boom(t + 1, 0.55);
    cymbal(t + 1, 0.3);
    ([[72, 0], [72, 0.14], [72, 0.28], [79, 0.42], [76, 0.7], [79, 0.9], [84, 1.1]] as const).forEach(([n, d]) => { mallet(n, t + 1 + d, 0.36); mallet(n - 12, t + 1 + d, 0.2); });
    chord([72, 76, 79, 84, 88], t + 2.1, 0.24, 1.5);
    boom(t + 2.1, 0.5);
    cymbal(t + 2.1, 0.26);
  },
  /** One second of the countdown (n left): a soft tick-tock, then louder and rising from 5. */
  tick: (t, n) => {
    if (n > 5) {
      tone(hz(n % 2 ? 84 : 79), t, 0.05, "triangle", 0.2);
      noise(t, 0.02, 0.2, n % 2 ? 2600 : 1900, undefined, 2);
      return;
    }
    const note = [88, 86, 84, 81, 79][n - 1];
    mallet(note, t, 0.36, 0.22);
    noise(t, 0.02, 0.25, 2600, undefined, 2);
    if (n <= 3) mallet(note, t + 0.5, 0.2, 0.15);
  },
};

/** Plays an effect after `at` seconds. `n` is a count or the seconds left, for the cues that use one. */
export function playCue(cue: Cue, at = 0, n = 1) {
  if (mix) EFFECTS[cue](at, n);
}
