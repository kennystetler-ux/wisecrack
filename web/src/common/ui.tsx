// Small pieces shared by the TV and the phones.
import { useMemo, type CSSProperties } from "react";
import { splitBlanks } from "../../../shared/prompts";

export function Logo({ size }: { size: number | string }) {
  return (
    <h1 className="logo" style={{ fontSize: size }}>
      WISECRACK<span className="bang">!</span>
    </h1>
  );
}

/** A name on a colored sticker. */
export function Sticker({ name, color, offline = false, tag, className = "", style }: {
  name: string; color: string; offline?: boolean; tag?: string; className?: string; style?: CSSProperties;
}) {
  return (
    <span className={`sticker${offline ? " offline" : ""} ${className}`} style={{ background: color, ...style }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
      {tag && <span className="tag">{tag}</span>}
    </span>
  );
}

/** A countdown ring for the TV. */
export function TimerRing({ seconds, total, size }: { seconds: number; total: number; size: string }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, seconds / total)) : 0;
  const r = 42;
  const c = 2 * Math.PI * r;
  const low = seconds <= 5;
  return (
    <div className={`timer${low ? " low" : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="47" fill="#fff" stroke="#1d1340" strokeWidth="5" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eee8ff" strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={low ? "#ff4d6d" : "#2ec4b6"} strokeWidth="9"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} strokeLinecap="round" transform="rotate(-90 50 50)"
          style={{ transition: "stroke-dashoffset 0.25s linear" }} />
      </svg>
      <div className="num">{Math.ceil(seconds)}</div>
    </div>
  );
}

const CONFETTI_COLORS = ["#ffd23f", "#2ec4b6", "#ff4d6d", "#3a86ff", "#8338ec", "#ffffff"];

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
