// Records the announcer's set lines (web/src/common/lines.ts) into web/src/voice: npm run lines
// Only makes what's missing and removes clips whose words are gone. Needs ffmpeg.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KokoroTTS } from "kokoro-js";
import { LINES, clipName } from "../web/src/common/lines.ts";
import { VOICE } from "../web/src/common/voices.ts";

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
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, "-ac", "1", "-b:a", "56k", join(DIR, file)]);
    console.log(`${(a.audio.length / a.sampling_rate / VOICE.lift).toFixed(1)}s  ${file}  ${line}`);
  }
  rmSync(wav, { force: true });
}
console.log(`${want.length} lines, ${missing.length} new.`);
