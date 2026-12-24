// Makes the announcer's voice off the main thread, so the TV's animations stay smooth.
// The model (Kokoro, open source, about 90 MB) downloads once and stays in the browser's cache.
/// <reference lib="webworker" />
interface Tts { generate(text: string, o: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }> }
interface KokoroModule { KokoroTTS: { from_pretrained(id: string, o: { dtype: string; device: string }): Promise<Tts> } }
type Ask = { t: "load"; lib: string } | { t: "say"; text: string; voice: string; speed: number; now?: boolean } | { t: "order"; texts: string[] };
type Line = Extract<Ask, { t: "say" }>;

const scope = self as unknown as DedicatedWorkerGlobalScope;
let tts: Promise<Tts> | null = null;
/** Made one at a time, first to last. The line on screen (`now`) goes to the front. */
let queue: Line[] = [];
let busy = false;

async function work() {
  if (busy) return;
  busy = true;
  for (let m = queue.shift(); m; m = queue.shift()) {
    try {
      const out = await (await tts!).generate(m.text, { voice: m.voice, speed: m.speed });
      scope.postMessage({ t: "line", text: m.text, audio: out.audio, rate: out.sampling_rate }, [out.audio.buffer]);
    } catch (e) {
      scope.postMessage({ t: "line", text: m.text, audio: null, rate: 0, why: String(e) });
    }
    // Let messages in between lines, so an urgent one can jump ahead.
    await new Promise((r) => setTimeout(r, 0));
  }
  busy = false;
}

scope.onmessage = (ev: MessageEvent<Ask>) => {
  const m = ev.data;
  if (m.t === "load") {
    tts = (import(/* @vite-ignore */ m.lib) as Promise<KokoroModule>)
      .then((k) => k.KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "wasm" }));
    tts.then(() => scope.postMessage({ t: "ready" }), (e) => scope.postMessage({ t: "failed", why: String(e) }));
  } else if (m.t === "order") {
    // Keep only these lines, in this order.
    queue = queue.filter((l) => m.texts.indexOf(l.text) >= 0).sort((a, b) => m.texts.indexOf(a.text) - m.texts.indexOf(b.text));
  } else {
    const waiting = queue.filter((l) => l.text !== m.text);
    // An urgent line that's no longer waiting is being made right now: don't make it twice.
    if (m.now && waiting.length === queue.length) return;
    queue = m.now ? [m, ...waiting] : [...waiting, m];
    work();
  }
};
