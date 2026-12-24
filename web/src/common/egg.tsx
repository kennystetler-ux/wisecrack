// The cast, drawn in code: every player is a painted egg, and the announcer is a chick
// still wearing its shell. Everything sizes in em, so set font-size on the parent.
import { useId, type CSSProperties, type Ref } from "react";

const INK = "#1d2547";
const BODY = "M50 4C73 4 95 41 95 71C95 98 75 116 50 116C25 116 5 98 5 71C5 41 27 4 50 4Z";

/** The same id always gets the same egg, on the TV and on the phone. */
function traits(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  const n = Math.abs(Math.imul(h, 1540483477));
  return { paint: n % 6, eyes: (n >> 4) % 5, mouth: (n >> 8) % 5, beat: (n >> 12) % 40 };
}

export type Mood = "idle" | "busy" | "happy" | "sad" | "win";

export function Egg({ id, color, mood = "idle", crown = false, className = "", style }: {
  id: string; color: string; mood?: Mood; crown?: boolean; className?: string; style?: CSSProperties;
}) {
  const clip = `egg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const t = traits(id);
  return (
    <span className={`egg ${mood} ${className}`} style={{ "--beat": `${-t.beat / 10}s`, ...style } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 -14 100 134">
        <defs><clipPath id={clip}><path d={BODY} /></clipPath></defs>
        <g className="egg-body">
          <path d={BODY} fill={color} />
          <g clipPath={`url(#${clip})`}>
            <Paint kind={t.paint} />
            {/* Shade on the right and underneath, light top left: a round, glossy egg. */}
            <path d="M50 4C73 4 95 41 95 71C95 98 75 116 50 116C38 116 27 112 19 105C62 112 86 84 78 46C74 26 64 10 50 4Z" fill={INK} opacity="0.13" />
            <ellipse cx="33" cy="29" rx="8" ry="14" fill="#fff" opacity="0.6" transform="rotate(24 33 29)" />
          </g>
          <Face eyes={t.eyes} mouth={t.mouth} mood={mood} />
          {crown && (
            <g className="egg-crown">
              <path d="M26 14L22 -10L38 1L50 -13L62 1L78 -10L74 14Q50 7 26 14Z" fill="#ffc531" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
              <circle cx="50" cy="3" r="3.4" fill="#f4553d" />
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}

function Paint({ kind }: { kind: number }) {
  const w = { fill: "#fff", opacity: 0.5 };
  if (kind === 1) return <g {...w}>{[[18, 42], [50, 20], [80, 40], [12, 92], [88, 92], [50, 104], [66, 34]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="7" />)}</g>;
  if (kind === 2) return <g {...w}><path d="M0 30Q50 44 100 30V40Q50 54 0 40Z" /><path d="M0 94Q50 108 100 94V104Q50 118 0 104Z" /></g>;
  if (kind === 3) return <path d="M0 38L14 26L28 38L42 26L56 38L70 26L84 38L100 26V37L84 49L70 37L56 49L42 37L28 49L14 37L0 49Z" {...w} />;
  if (kind === 4) return <g {...w}>{[[22, 34], [66, 22], [84, 58], [14, 84], [80, 100], [44, 108]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x} ${y - 8}l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6-5-2.9-5 2.9 1.2-5.6-4.2-3.8 5.6-.6z`} />)}</g>;
  if (kind === 5) return <path d="M0 88C12 78 22 98 34 90S56 78 68 90S90 98 100 88V120H0Z" {...w} />;
  return <g fill={INK} opacity="0.2">{[[24, 40, 2.4], [38, 22, 1.8], [62, 26, 2.8], [80, 50, 2], [14, 76, 2.6], [86, 84, 2.8], [30, 104, 2.2], [66, 106, 2.6], [52, 36, 1.6]].map(([x, y, r]) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} />)}</g>;
}

function Face({ eyes, mouth, mood }: { eyes: number; mouth: number; mood: Mood }) {
  const line = { fill: "none", stroke: INK, strokeWidth: 4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const glad = mood === "happy" || mood === "win";
  const up = mood === "busy" ? -4 : 0;
  const eye = (x: number, big: number) => {
    if (eyes === 0 || eyes === 3) {
      return <g key={x}><circle cx={x} cy={62 + up} r={5.5} fill={INK} /><circle cx={x + 1.8} cy={60 + up} r={1.8} fill="#fff" /></g>;
    }
    return <g key={x}><circle cx={x} cy="61" r={big} fill="#fff" /><circle cx={x + (up ? 2.5 : 0)} cy={62 + up} r={big * 0.52} fill={INK} /><circle cx={x + 2.2} cy={59.5 + up} r="1.8" fill="#fff" /></g>;
  };
  return (
    <g>
      <g fill="#f4553d" opacity="0.32"><ellipse cx="22" cy="76" rx="7" ry="4.5" /><ellipse cx="78" cy="76" rx="7" ry="4.5" /></g>
      {glad ? (
        <g {...line}><path d="M27 64Q35 53 43 64" /><path d="M57 64Q65 53 73 64" /></g>
      ) : (
        <g className="egg-eyes">{eye(35, eyes === 2 ? 13 : 10)}{eye(65, 10)}</g>
      )}
      {!glad && eyes === 3 && <g {...line} strokeWidth="3"><circle cx="35" cy="62" r="12" /><circle cx="65" cy="62" r="12" /><path d="M47 60Q50 58 53 60" /></g>}
      {!glad && eyes === 4 && <g {...line}><path d="M26 48L42 44" /><path d="M59 45L74 49" /></g>}
      {mood === "sad" ? <path d="M40 90Q50 81 60 90" {...line} />
        : mood === "busy" ? <path d="M42 84Q46 80 50 84T58 84" {...line} />
        : glad ? <g><path d="M36 76H64Q63 96 50 96Q37 96 36 76Z" fill={INK} /><path d="M42 91Q50 85 58 91Q54 96 50 96Q46 96 42 91Z" fill="#ff8f7d" /></g>
        : mouth === 0 ? <path d="M39 80Q50 92 61 80" {...line} />
        : mouth === 1 ? <g><path d="M38 78H62Q60 92 50 92Q40 92 38 78Z" fill={INK} /><path d="M42 78H58V82H42Z" fill="#fff" /></g>
        : mouth === 2 ? <g><path d="M39 79Q50 90 61 79" {...line} /><path d="M50 85Q51 95 57 94Q62 92 58 82Z" fill="#ff7a68" /></g>
        : mouth === 3 ? <ellipse cx="50" cy="84" rx="5" ry="6" fill={INK} />
        : <path d="M42 85Q54 88 62 78" {...line} />}
    </g>
  );
}

/** The announcer. Its beak opens with the --talk variable (0 to 1), set as the voice plays. */
export function Chick({ mood = "idle", className = "", innerRef }: { mood?: "idle" | "cheer" | "wait"; className?: string; innerRef?: Ref<HTMLSpanElement> }) {
  return (
    <span className={`chick ${mood} ${className}`} ref={innerRef} aria-hidden="true">
      <svg viewBox="0 0 140 150">
        <ellipse cx="70" cy="143" rx="48" ry="6" fill={INK} opacity="0.16" />
        <g className="chick-all">
          <g className="chick-body">
            <path className="wing left" d="M27 86C8 78 2 92 8 104C16 110 27 104 33 98Z" fill="#f2a900" />
            <path d="M70 18C99 18 114 44 114 76C114 104 96 122 70 122C44 122 26 104 26 76C26 44 41 18 70 18Z" fill="#ffc531" />
            <path d="M96 32C108 44 114 58 114 76C114 104 96 122 70 122C62 122 55 120 48 117C88 116 106 78 96 32Z" fill="#f2a900" opacity="0.55" />
            <g className="chick-eyes">
              <circle cx="53" cy="66" r="12.5" fill="#fff" /><circle cx="87" cy="66" r="12.5" fill="#fff" />
              <circle cx="55" cy="67" r="7" fill={INK} /><circle cx="85" cy="67" r="7" fill={INK} />
              <circle cx="57.6" cy="64" r="2.4" fill="#fff" /><circle cx="87.6" cy="64" r="2.4" fill="#fff" />
            </g>
            <g fill="#f4553d" opacity="0.4"><ellipse cx="38" cy="82" rx="7" ry="4.5" /><ellipse cx="102" cy="82" rx="7" ry="4.5" /></g>
            <path d="M59 82H81Q79 96 70 96Q61 96 59 82Z" fill="#8c2317" className="chick-mouth" />
            <path className="beak-low" d="M59 83H81Q78 93 70 93Q62 93 59 83Z" fill="#e8590c" />
            <path d="M56 83Q70 66 84 83Q70 88 56 83Z" fill="#ff8a1f" />
            <g className="chick-cap">
              <path d="M34 41C39 20 53 7 70 7C87 7 101 20 106 41L96 34L88 43L79 34L70 43L61 34L52 43L44 34Z" fill="#fffaf0" />
              <path d="M88 13C97 19 103 29 106 41L96 34L92 38C94 29 92 20 88 13Z" fill="#dfe6ee" />
            </g>
          </g>
          <path d="M20 90L31 100L43 88L56 100L70 88L84 100L97 88L109 100L120 90C121 122 100 143 70 143C40 143 19 122 20 90Z" fill="#fffaf0" />
          <path d="M97 88L109 100L120 90C121 122 100 143 70 143C60 143 51 141 44 136C80 138 102 118 97 88Z" fill="#dfe6ee" />
          <g className="wing right">
            <rect x="106" y="70" width="8" height="30" rx="4" fill={INK} transform="rotate(14 110 85)" />
            <circle cx="106" cy="66" r="11" fill="#5b6687" /><path d="M97 61Q106 56 115 62M96 67Q106 63 117 68" stroke="#8b95b3" strokeWidth="2" fill="none" />
            <path d="M118 84C134 80 138 94 130 104C122 108 110 104 104 98Z" fill="#f2a900" />
          </g>
        </g>
      </svg>
    </span>
  );
}

const ZIG = "L88 58L74 70L61 56L48 71L36 57L22 69L5 60";
/** An egg that drops in, shakes and splits. What's hatching appears behind it. */
export function Hatch({ color, delay = 0 }: { color: string; delay?: number }) {
  return (
    <span className="hatch" style={{ "--d": `${delay}s` } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 100 120">
        <g className="hatch-low">
          <path d={`M95 64${ZIG}C3 92 22 116 50 116C78 116 97 92 95 64Z`} fill={color} />
          <path d="M95 64L88 58L80 65C84 92 66 110 34 112C39 115 44 116 50 116C78 116 97 92 95 64Z" fill={INK} opacity="0.13" />
        </g>
        <g className="hatch-top">
          <path d={`M95 64${ZIG}C9 32 30 4 50 4C70 4 92 34 95 64Z`} fill={color} />
          <ellipse cx="33" cy="30" rx="8" ry="14" fill="#fff" opacity="0.65" transform="rotate(24 33 30)" />
        </g>
        <path className="hatch-crack" d={`M95 64${ZIG}`} fill="none" stroke={INK} strokeWidth="2.6" strokeLinejoin="round" pathLength="100" />
      </svg>
    </span>
  );
}

/** A giant fried egg: what a clean sweep lands on. */
export function FriedEgg() {
  return (
    <svg className="fried" viewBox="0 0 400 230" aria-hidden="true">
      <path d="M62 60C92 18 140 34 178 22C224 6 262 4 300 28C338 50 384 60 390 108C396 156 350 168 322 192C288 222 246 206 206 216C160 228 116 226 82 202C52 182 12 172 10 126C8 92 42 88 62 60Z" fill={INK} opacity="0.2" transform="translate(4 9)" />
      <path d="M62 60C92 18 140 34 178 22C224 6 262 4 300 28C338 50 384 60 390 108C396 156 350 168 322 192C288 222 246 206 206 216C160 228 116 226 82 202C52 182 12 172 10 126C8 92 42 88 62 60Z" fill="#fffdf6" />
      <path d="M322 192C288 222 246 206 206 216C160 228 116 226 82 202C130 214 190 200 240 194C300 188 360 170 380 80C402 150 350 168 322 192Z" fill="#e4e9ee" />
      <ellipse cx="200" cy="112" rx="142" ry="78" fill="#f2a900" />
      <ellipse cx="198" cy="106" rx="140" ry="74" fill="#ffc531" />
      <path d="M92 82C112 56 150 46 178 46" stroke="#fff" strokeWidth="11" strokeLinecap="round" fill="none" opacity="0.75" />
    </svg>
  );
}
