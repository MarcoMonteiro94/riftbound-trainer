/**
 * Gerador de decks da auditoria 5 (#654): Signature (até 3), unit/gear/spell
 * misturados, 1-3 cópias por carta, qualquer Legend com script. Portado de
 * `tools/audit5-repro.ts` para que as seeds das issues de dead end (#650,
 * #651, #653) continuem reproduzindo as mesmas partidas. PRNG mulberry32 com
 * seed; nada de Math.random.
 */
import {
  deckListToConfig,
  hasRulesScript,
  legendChampionTags,
  validateDeck,
  type DeckList,
} from "@/lib/sim/cards";
import type { CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";
import { catalog } from "./generated-deck";

export function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(xs: readonly T[], r: () => number): T[] {
  const copy = [...xs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

const legends = catalog.filter((card) => card.type === "legend" && hasRulesScript(card.name));

function auditDeck(name: string, r: () => number): DeckList | undefined {
  const legend = catalog.find((card) => card.name === name && card.type === "legend")!;
  const identity = new Set(legend.domains);
  const tags = legendChampionTags(legend);
  const scripted = catalog.filter(
    (card) => hasRulesScript(card.name) && card.domains.every((d) => identity.has(d)),
  );
  const champions = scripted.filter(
    (card) =>
      card.type === "unit" &&
      card.supertype === "champion" &&
      card.tags.some((tag) => tags.includes(tag)),
  );
  if (champions.length === 0) return undefined;
  const champion = shuffled(champions, r)[0]!;
  const signatures = shuffled(
    scripted.filter(
      (card) => card.supertype === "signature" && card.tags.some((tag) => tags.includes(tag)),
    ),
    r,
  ).slice(0, 3);
  const pool = shuffled(
    scripted.filter(
      (card) =>
        ["unit", "gear", "spell"].includes(card.type) &&
        card.supertype !== "token" &&
        card.supertype !== "signature" &&
        card.name !== champion.name,
    ),
    r,
  );
  const counts = new Map<string, number>();
  let size = 1;
  for (const card of signatures) {
    counts.set(card.name, 1);
    size++;
  }
  const units = pool.filter((card) => card.type === "unit");
  const rest = pool.filter((card) => card.type !== "unit");
  let i = 0;
  let j = 0;
  while (size < 40 && (i < units.length || j < rest.length)) {
    const card = (r() < 0.5 && i < units.length) || j >= rest.length ? units[i++]! : rest[j++]!;
    const n = Math.min(1 + Math.floor(r() * 3), 40 - size);
    counts.set(card.name, (counts.get(card.name) ?? 0) + n);
    size += n;
  }
  const runes = catalog.filter(
    (card) => card.type === "rune" && card.domains.every((d) => identity.has(d)),
  );
  const list: DeckList = {
    legend: legend.name,
    champion: champion.name,
    mainDeck: [...counts].map(([deckName, count]) => ({ name: deckName, count })),
    runes: legend.domains.map((domain) => ({
      name: runes.find((rune) => rune.domains.includes(domain))!.name,
      count: 12 / legend.domains.length,
    })),
    battlefields: shuffled(
      scripted.filter((card) => card.type === "battlefield"),
      r,
    )
      .slice(0, 3)
      .map((card) => card.name),
  };
  return validateDeck(list, catalog).length === 0 ? list : undefined;
}

export interface AuditMatch {
  readonly seed: number;
  readonly legends: readonly [string, string];
  readonly signatureCount: number;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
}

/** A partida do `seed`: duas Legends sorteadas, um deck para cada. */
export function auditMatch(seed: number): AuditMatch | undefined {
  const r = mulberry32(seed);
  const la = legends[Math.floor(r() * legends.length)]!.name;
  const lb = legends[Math.floor(r() * legends.length)]!.name;
  const a = auditDeck(la, r);
  const b = auditDeck(lb, r);
  if (a === undefined || b === undefined) return undefined;
  const fa = deckListToConfig(a, catalog);
  const fb = deckListToConfig(b, catalog);
  const signatureCount = [a, b]
    .flatMap((deck) => deck.mainDeck)
    .filter((entry) => catalog.find((card) => card.name === entry.name)?.supertype === "signature")
    .reduce((n, entry) => n + entry.count, 0);
  return {
    seed,
    legends: [la, lb],
    signatureCount,
    config: { seed, mode: "duel", players: { p1: fa.config, p2: fb.config } },
    defs: { ...fb.defs, ...fa.defs },
  };
}
