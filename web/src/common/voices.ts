// The announcer's voice, shared by the TV and scripts/make-lines.mjs.
/** `lift` speeds the clip up, which raises the pitch: that's what makes it a cartoon. */
const VOICES = {
  puck: { voice: "am_puck", speed: 0.88, lift: 1.42 },
  bella: { voice: "af_bella", speed: 0.92, lift: 1.27 },
  fable: { voice: "bm_fable", speed: 0.88, lift: 1.4 },
  santa: { voice: "am_santa", speed: 0.9, lift: 1.12 },
};
/** The owner picked Santa for his expressiveness, and then this pitch (sample 1 of 3). */
export const VOICE = VOICES.santa;
