// Checks web/src/voice against the announcer's set lines (web/src/common/lines.ts): npm run lines
// Records what's missing in the stand-in voice, says which those are, and removes clips whose words are gone.
// Needs ffmpeg. For the real voice, see "Look, music and announcer" in CLAUDE.md.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KokoroTTS } from "kokoro-js";
import { LINES, clipName } from "../web/src/common/lines.ts";
import { VOICE, packing } from "../web/src/common/voices.ts";

const DIR = new URL("../web/src/voice/", import.meta.url).pathname.replace(/%20/g, " ");
mkdirSync(DIR, { recursive: true });
const want = Object.entries(LINES).flatMap(([m, all]) => all.map((line) => ({ file: `${clipName(m, line)}.mp3`, line })));
for (const f of readdirSync(DIR)) if (!want.some((w) => w.file === f)) rmSync(join(DIR, f));
const missing = want.filter((w) => !existsSync(join(DIR, w.file)));
if (missing.length) {
  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
  const wav = join(tmpdir(), `line-${process.pid}.wav`);
  for (const { file, line } of missing) {
    const a = await tts.generate(line, { voice: VOICE.voice, speed: VOICE.speed });
    await a.save(wav);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, ...packing(a.sampling_rate), join(DIR, file)]);
    console.log(`${(a.audio.length / a.sampling_rate / VOICE.lift).toFixed(1)}s  ${file}  ${line}`);
  }
  rmSync(wav, { force: true });
}
console.log(`${want.length} lines, ${missing.length} new${missing.length ? " (in the stand-in voice)" : ""}.`);
