// Small pieces shared by the TV and the phones.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { splitBlanks } from "../../../shared/prompts";

/** The name, cracked in two along a zigzag. */
export function Logo({ size }: { size: number | string }) {
  return (
    <h1 className="logo" style={{ fontSize: size }} aria-label="Wisecrack!">
      <span className="half low" aria-hidden="true">Wisecrack!</span>
      <span className="half top" aria-hidden="true">Wisecrack!</span>
    </h1>
  );
}

/** Whether this screen asked for less motion. */
export const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts up to a number after a pause. */
export function CountUp({ to, from = 0, wait = 0, ms = 900 }: { to: number; from?: number; wait?: number; ms?: number }) {
  const [n, setN] = useState(() => (calm() ? to : from));
  useEffect(() => {
    if (calm()) { setN(to); return; }
    let frame = 0;
    const t0 = performance.now() + wait * 1000;
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / ms));
      setN(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A screen in the background doesn't draw frames; land on the number anyway.
    const land = setTimeout(() => setN(to), wait * 1000 + ms + 80);
    return () => { cancelAnimationFrame(frame); clearTimeout(land); };
  }, [to, from, wait, ms]);
  return <>{n.toLocaleString()}</>;
}

/** An egg timer: the yolk drains as the clock runs down. */
export function EggTimer({ seconds, total, size }: { seconds: number; total: number; size: string }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0;
  const low = seconds <= 5;
  return (
    <div className={`timer${low ? " low" : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 120">
        <defs><clipPath id="timer-egg"><path d="M50 12C69 12 87 43 87 69C87 91 71 107 50 107C29 107 13 91 13 69C13 43 31 12 50 12Z" /></clipPath></defs>
        <path d="M50 2C75 2 97 40 97 70C97 99 76 118 50 118C24 118 3 99 3 70C3 40 25 2 50 2Z" fill="#fffaf0" />
        <g clipPath="url(#timer-egg)">
          <rect width="100" height="120" fill="#ece3d2" />
          <g className="yolk" style={{ transform: `translateY(${(1 - frac) * 96}px)` }}>
            <path d="M-60 14Q-45 6 -30 14T0 14T30 14T60 14T90 14T120 14T150 14T180 14V130H-60Z" fill={low ? "#f4553d" : "#ffc531"} />
          </g>
        </g>
      </svg>
      <div className="num">{Math.ceil(seconds)}</div>
    </div>
  );
}

const CONFETTI_COLORS = ["#ffc531", "#f4553d", "#fffaf0", "#8f7bea", "#2e9e6b", "#fffaf0"];

/** A burst of confetti from a point (percentages of the layer). */
export function Confetti({ x = 50, y = 40, count = 80, colors = CONFETTI_COLORS }: {
  x?: number; y?: number; count?: number; colors?: string[];
}) {
  const bits = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const power = 0.4 + Math.random() * 0.6;
    return {
      color: colors[i % colors.length],
      dx: Math.cos(angle) * 38 * power,
      up: Math.sin(angle) * 34 * power,
      fall: 40 + Math.random() * 45,
      rot: (Math.random() - 0.5) * 1080,
      delay: Math.random() * 0.15,
      w: 0.5 + Math.random() * 0.7,
      round: Math.random() < 0.25,
    };
  }), [colors, count]);
  return (
    <div className="confetti-layer">
      <div className="confetti" style={{ left: `${x}%`, top: `${y}%` }}>
        {bits.map((b, i) => (
          <i key={i} style={{
            background: b.color, width: `${b.w}vw`, height: b.round ? `${b.w}vw` : `${b.w * 0.45}vw`, borderRadius: b.round ? "50%" : "0.1vw",
            animationDelay: `${b.delay}s`, "--dx": `${b.dx}vw`, "--up": `${b.up}vh`, "--fall": `${b.fall}vh`, "--rot": `${b.rot}deg`,
          } as CSSProperties} />
        ))}
      </div>
    </div>
  );
}

export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** Players by score, highest first, with ties sharing a place. */
export function ranked<T extends { score: number }>(list: T[]): (T & { place: number })[] {
  const sorted = list.slice().sort((a, b) => b.score - a.score);
  let place = 0;
  return sorted.map((p, i) => {
    if (i === 0 || p.score !== sorted[i - 1].score) place = i + 1;
    return { ...p, place };
  });
}

/** A prompt with its blanks drawn as underlines. */
export function PromptText({ text }: { text: string }) {
  const parts = splitBlanks(text);
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && <span className="blank" aria-label="blank" />}
        </span>
      ))}
    </>
  );
}
