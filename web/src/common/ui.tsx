// Small pieces shared by the TV and the phones.
import type { CSSProperties } from "react";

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
