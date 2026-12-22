/**
 * Rules text of a catalog card as structured segments: the Riftcodex prints
 * symbols as `:rb_might:`, `:rb_energy_2:`, `:rb_rune_fury:` and keywords or game
 * terms between brackets. The UI renders each segment (icons, bold keywords).
 */

import { DOMAINS, type Domain } from "@/lib/sim/engine";

export type RulesSymbol =
  | { readonly type: "might" }
  | { readonly type: "exhaust" }
  | { readonly type: "arrow" }
  | { readonly type: "energy"; readonly amount: number }
  | { readonly type: "rune"; readonly domain: Domain | "rainbow" };

export type RulesSegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "keyword"; readonly text: string }
  | { readonly kind: "symbol"; readonly symbol: RulesSymbol };

const TOKEN = /:rb_([a-z0-9_]+):|\[([^\]]+)\]/g;

function parseSymbol(id: string): RulesSymbol | undefined {
  if (id === "might") return { type: "might" };
  if (id === "exhaust") return { type: "exhaust" };
  const energy = /^energy_(\d+)$/.exec(id);
  if (energy) return { type: "energy", amount: Number(energy[1]) };
  const rune = /^rune_([a-z]+)$/.exec(id);
  if (rune) {
    const domain = rune[1]!;
    if (domain === "rainbow") return { type: "rune", domain };
    if ((DOMAINS as readonly string[]).includes(domain)) {
      return { type: "rune", domain: domain as Domain };
    }
  }
  return undefined;
}

/** One printed line of rules text. */
export function parseRulesLine(line: string): RulesSegment[] {
  const out: RulesSegment[] = [];
  let last = 0;
  for (const match of line.matchAll(TOKEN)) {
    const [raw, symbolId, bracket] = match;
    if (match.index > last) out.push({ kind: "text", text: line.slice(last, match.index) });
    last = match.index + raw.length;
    if (symbolId !== undefined) {
      const symbol = parseSymbol(symbolId);
      out.push(symbol ? { kind: "symbol", symbol } : { kind: "text", text: raw });
    } else if (bracket === ">") {
      out.push({ kind: "symbol", symbol: { type: "arrow" } });
    } else {
      out.push({ kind: "keyword", text: bracket! });
    }
  }
  if (last < line.length) out.push({ kind: "text", text: line.slice(last) });
  return out;
}

/** The line as searchable plain text: no symbols, no brackets. */
export function rulesLineToPlain(line: string): string {
  return line
    .replace(/:rb_[a-z0-9_]+:/g, " ")
    .replace(/\[([^\]]+)\]/g, (_, inner: string) => (inner === ">" ? " " : inner))
    .replace(/\s+/g, " ")
    .trim();
}

const PLAIN_DOMAIN_NAMES: Readonly<Record<string, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
  rainbow: "any domain",
};

/** Rules text as one readable line, for compact labels: symbols become words and keywords lose brackets. */
export function rulesTextToPlain(lines: readonly string[]): string {
  const symbolText = (symbol: RulesSymbol): string => {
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
        return `${PLAIN_DOMAIN_NAMES[symbol.domain] ?? symbol.domain} Rune`;
    }
  };
  return lines
    .map((line) =>
      parseRulesLine(line)
        .map((seg) =>
          seg.kind === "symbol" ? symbolText(seg.symbol) : (seg as { text: string }).text,
        )
        .join(""),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
