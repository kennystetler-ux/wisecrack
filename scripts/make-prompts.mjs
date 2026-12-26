// Makes sure every prompt that's switched on in the live bank has a recording: npm run prompts
// Records what's missing in the stand-in voice and removes clips whose prompt is gone or off, so run it (then
// deploy) after changing prompts on the admin page. Silent. Needs ffmpeg. --check only counts what's missing.
import { execFile, execFileSync, fork } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { setPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { promptClip, spoken } from "../shared/prompts.ts";
import { VOICE, packing } from "../web/src/common/voices.ts";

/** Not in git: the repo is public and the prompt bank isn't. Vite copies it into the build. */
const DIR = fileURLToPath(new URL("../web/public/prompts/", import.meta.url));

if (process.send) {
  // A helper: records the lines it's handed, one at a time, giving way to whatever else the computer is doing.
  setPriority(15);
  const { KokoroTTS } = await import("kokoro-js");
  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
  const run = promisify(execFile);
  const wav = join(tmpdir(), `prompt-${process.pid}.wav`);
  process.on("message", async (job) => {
    if (!job) { rmSync(wav, { force: true }); process.disconnect(); return; }
    const a = await tts.generate(job.line, { voice: VOICE.voice, speed: VOICE.speed });
    await a.save(wav);
    // Written beside its place, then moved in: a stopped run can't leave half a clip.
    const part = join(DIR, `${job.clip}.part`);
    await run("ffmpeg", ["-v", "error", "-y", "-i", wav, ...packing(a.sampling_rate), "-f", "mp3", part]);
    renameSync(part, join(DIR, `${job.clip}.mp3`));
    process.send(a.audio.length / a.sampling_rate);
  });
  process.send(0);
} else {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "wisecrack", "--remote", "--json", "--command", "SELECT text FROM prompts WHERE active = 1"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "inherit"] });
  const bank = JSON.parse(out)[0].results.map((r) => r.text);
  if (!bank.length) throw new Error("The live prompt bank came back empty; nothing changed.");
  const want = new Map(bank.map((t) => [promptClip(t), spoken(t)]));
  if (want.size !== new Set(want.values()).size || new Set(bank.map(spoken)).size !== want.size) throw new Error("Two prompts share a clip name.");
  mkdirSync(DIR, { recursive: true });
  const todo = [...want].filter(([clip]) => !existsSync(join(DIR, `${clip}.mp3`))).map(([clip, line]) => ({ clip, line }));
  if (process.argv.includes("--check")) {
    console.log(`${want.size} prompts, ${todo.length} without a recording.`);
    process.exitCode = todo.length ? 1 : 0;
  } else {
    for (const f of readdirSync(DIR)) if (!want.has(f.replace(/\.mp3$/, ""))) rmSync(join(DIR, f));
    const total = todo.length;
    let made = 0;
    await Promise.all(Array.from({ length: Math.min(2, total) }, () => new Promise((ok, fail) => {
      const p = fork(fileURLToPath(import.meta.url));
      p.on("message", (secs) => {
        if (secs && (++made % 50 === 0 || made === total)) console.log(`${new Date().toLocaleTimeString()}  ${made} of ${total}`);
        p.send(todo.shift() ?? null);
      });
      p.on("exit", (code) => (code ? fail(new Error(`A recorder stopped (${code}). Run it again to carry on.`)) : ok()));
    })));
    console.log(`${want.size} prompts, ${total} new${total ? " (in the stand-in voice)" : ""}.`);
  }
}
