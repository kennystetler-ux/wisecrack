// The stand-in announcer that scripts/make-lines.mjs and make-prompts.mjs record with (Kokoro, free, on this
// computer) when something has no recording yet. The real one is the owner's ElevenLabs voice: see CLAUDE.md.
/** `lift` speeds the clip up, which raises the pitch: that's what makes it a cartoon. Baked into the file. */
export const VOICE = { voice: "am_santa", speed: 0.9, lift: 1.12 };

/** What ffmpeg does to a stand-in recording: the lift, then the same loudness and size as the real ones. */
export const packing = (sampleRate: number): string[] =>
  ["-af", `asetrate=${Math.round(sampleRate * VOICE.lift)},aresample=44100`, "-ac", "1", "-b:a", "64k", "-map_metadata", "-1"];
