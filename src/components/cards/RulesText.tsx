import { parseRulesLine, type RulesSymbol } from "@/lib/sim/cards";
import { ArrowGlyph, DomainGlyph, ExhaustGlyph, MightGlyph, RainbowGlyph } from "./glyphs";
import styles from "./cards.module.css";

const DOMAIN_NAMES: Record<string, string> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
  rainbow: "Power of any domain",
};

function symbolLabel(symbol: RulesSymbol): string {
  switch (symbol.type) {
    case "might":
      return "Might";
    case "exhaust":
      return "Exhaust";
    case "arrow":
      return "then";
    case "energy":
      return `${symbol.amount} Energy`;
    case "rune":
      return `${DOMAIN_NAMES[symbol.domain]} Rune`;
  }
}

/** A rules-text symbol as an icon with a text alternative. */
export function SymbolIcon({ symbol }: { symbol: RulesSymbol }) {
  const label = symbolLabel(symbol);
  const common = { role: "img", "aria-label": label, title: label } as const;
  switch (symbol.type) {
    case "energy":
      return (
        <span {...common} className={`${styles.sym} ${styles.symEnergy}`}>
          {symbol.amount}
        </span>
      );
    case "rune":
      return (
        <span {...common} className={`${styles.sym} ${styles.symRune}`}>
          {symbol.domain === "rainbow" ? <RainbowGlyph /> : <DomainGlyph domain={symbol.domain} />}
        </span>
      );
    case "might":
      return (
        <span {...common} className={`${styles.sym} ${styles.symMight}`}>
          <MightGlyph />
        </span>
      );
    case "exhaust":
      return (
        <span {...common} className={`${styles.sym} ${styles.symExhaust}`}>
          <ExhaustGlyph />
        </span>
      );
    case "arrow":
      return (
        <span {...common} className={`${styles.sym} ${styles.symArrow}`}>
          <ArrowGlyph />
        </span>
      );
  }
}

function segments(line: string) {
  return parseRulesLine(line).map((seg, j) => {
    if (seg.kind === "text") return seg.text;
    if (seg.kind === "keyword") {
      return (
        <strong key={j} className={styles.term}>
          {seg.text}
        </strong>
      );
    }
    return <SymbolIcon key={j} symbol={seg.symbol} />;
  });
}

/** The same text run into a single inline flow, for a one-line label that truncates. */
export function RulesInline({ lines }: { lines: readonly string[] }) {
  return lines.map((line, i) => (
    <span key={i}>
      {i === 0 ? null : " "}
      {segments(line)}
    </span>
  ));
}

/** The rules text of a card, one paragraph per printed line. */
export function RulesText({ lines }: { lines: readonly string[] }) {
  return (
    <div className={styles.rules} data-testid="card-text">
      {lines.map((line, i) => (
        <p key={i} className={line.startsWith("• ") ? styles.rulesItem : undefined}>
          {segments(line)}
        </p>
      ))}
    </div>
  );
}
