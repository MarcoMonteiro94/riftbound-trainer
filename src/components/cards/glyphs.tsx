import type { CSSProperties } from "react";
import type { Domain } from "@/lib/sim/engine";
import styles from "./cards.module.css";

/** Each domain has its own silhouette, so the symbol reads without color. */
const RUNE_SHAPES: Record<Domain, string> = {
  fury: "M12 2.5 21 20.5H3Z", // triangle
  calm: "M12 3.5c4.6 4 7 7.2 7 10.2a7 7 0 0 1-14 0c0-3 2.4-6.2 7-10.2Z", // drop
  mind: "M12 2 21.5 12 12 22 2.5 12Z", // diamond
  body: "M5 4.5h14a.5.5 0 0 1 .5.5v14a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5Z", // square
  chaos: "M12 2 14.6 9.4 22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z", // four-point star
  order: "M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9Z", // hexagon
};

/** The Rune symbol of a domain, tinted by `--color-domain-*`. Decorative: callers label it. */
export function DomainGlyph({ domain, className }: { domain: Domain; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`${styles.glyph} ${className ?? ""}`}
      style={{ "--glyph-tone": `var(--color-domain-${domain})` } as CSSProperties}
    >
      <path d={RUNE_SHAPES[domain]} />
    </svg>
  );
}

/** Power of any domain: a ring split into the six domain colors. */
export function RainbowGlyph({ className }: { className?: string }) {
  const tones: Domain[] = ["fury", "body", "order", "calm", "mind", "chaos"];
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`${styles.glyph} ${className ?? ""}`}
    >
      {tones.map((tone, i) => {
        const a0 = (i * Math.PI) / 3 - Math.PI / 2;
        const a1 = ((i + 1) * Math.PI) / 3 - Math.PI / 2;
        const pt = (a: number) =>
          `${(12 + 10 * Math.cos(a)).toFixed(2)} ${(12 + 10 * Math.sin(a)).toFixed(2)}`;
        return (
          <path
            key={tone}
            d={`M12 12 L${pt(a0)} A10 10 0 0 1 ${pt(a1)}Z`}
            style={{ fill: `var(--color-domain-${tone})` }}
          />
        );
      })}
    </svg>
  );
}

/** Crossed swords: Might. */
export function MightGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`${styles.glyphLine} ${className ?? ""}`}
    >
      <path d="M5 4l9 9M19 4l-9 9M14 13l2.5 2.5M10 13l-2.5 2.5M5.5 18.5l2-2M18.5 18.5l-2-2" />
    </svg>
  );
}

/** The exhaust arrow. */
export function ExhaustGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`${styles.glyphLine} ${className ?? ""}`}
    >
      <path d="M19 12a7 7 0 1 1-2.1-5M17.5 3v4.5H13" />
    </svg>
  );
}

/** The "then" arrow between a cost and its effect. */
export function ArrowGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={`${styles.glyphLine} ${className ?? ""}`}
    >
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}
