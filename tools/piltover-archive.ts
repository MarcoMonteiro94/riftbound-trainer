/**
 * Piltover Archive → catalog: the pure part of the secondary RADIANCE (RAD)
 * importer (no network, no files), so tests run it on a recorded response.
 *
 * Source: `GET https://piltoverarchive.com/api/external/v1/cards?q=s:RAD&limit=100&page=N`
 * (public, no login). Riftcodex stays the primary source (`pnpm cards:import`);
 * this importer only fills the Radiance set until Riftcodex publishes it.
 *
 * Ids follow the Riftcodex pattern (`set + collector number + set total`), so a
 * future Riftcodex import replaces these printings cleanly:
 * - numbered cards: `RAD-001` → `rad-001-167`, `RAD-023a` → `rad-023a-167`,
 *   `RAD-169` → `rad-169-167`, `RAD-169*` → `rad-169*-167`;
 * - basic runes: `RAD-R01a` → `rad-r01a` (no set total, as `ven-r01`);
 * - signature printings: `RAD-SP1` → `rad-sp1-005` (total = SP printings);
 * - tokens: `RAD-T02` → `rad-t02` (as `sfd-t03`).
 * The set total is the highest standard numbered collector number (167).
 * Promo variants (`variantType: "Promo"`, event promos) are skipped, like
 * Riftcodex omits event promos from its catalog.
 *
 * Text: PA prints symbols as `[Might]`, `[Rune]`, `[Tap]`, `[7]`, `[Fury]` and
 * keywords with inconsistent casing; `normalizeRadianceText` maps them to the
 * Riftcodex notation (`:rb_might:`, `:rb_rune_rainbow:`, `:rb_exhaust:`,
 * `:rb_energy_7:`, `:rb_rune_fury:`, `[Shield 2]`, `[Quick-Draw]`, ...).
 * Cards with published errata carry a bold "Card Errata Text – From ... :"
 * header line; it is metadata, not printed rules, so it is dropped and the
 * errata text itself becomes the card's rules text.
 */

import { z } from "zod";
import {
  PRINTED_KEYWORDS,
  catalogCardSchema,
  type CardPrint,
  type CatalogCard,
} from "@/lib/sim/cards/catalog-schema";
import type { CardType, Domain } from "@/lib/sim/engine";
import { parsePrintedKeywords } from "./riftcodex";

/** The card types of the API and the engine `CardType` each maps to. */
export const PILTOVER_ARCHIVE_TYPES = {
  Unit: "unit",
  Spell: "spell",
  Gear: "gear",
  Battlefield: "battlefield",
  Legend: "legend",
  Rune: "rune",
} as const satisfies Record<string, CardType>;

const PILTOVER_ARCHIVE_SUPERTYPES = {
  Champion: "champion",
  Signature: "signature",
  Basic: "basic",
  Token: "token",
} as const;

const PILTOVER_ARCHIVE_DOMAINS = {
  Fury: "fury",
  Calm: "calm",
  Mind: "mind",
  Body: "body",
  Chaos: "chaos",
  Order: "order",
} as const satisfies Record<string, Domain>;

const keysOf = <T extends object>(record: T) =>
  Object.keys(record) as [keyof T & string, ...(keyof T & string)[]];

const nonNegative = z.number().int().nonnegative().nullable();

export const piltoverArchiveCardSchema = z.object({
  name: z.string().min(1),
  type: z.enum(keysOf(PILTOVER_ARCHIVE_TYPES)),
  super: z.enum(keysOf(PILTOVER_ARCHIVE_SUPERTYPES)).nullable(),
  description: z.string().nullable(),
  energy: nonNegative,
  might: nonNegative,
  power: nonNegative,
  tags: z.array(z.string()).nullable(),
  attachText: z.string().nullable().optional(),
  effect: z.string().nullable().optional(),
  colors: z.array(z.object({ name: z.enum(keysOf(PILTOVER_ARCHIVE_DOMAINS)) })).nullable(),
});
export type PiltoverArchiveCard = z.infer<typeof piltoverArchiveCardSchema>;

export const piltoverArchiveItemSchema = z.object({
  variantNumber: z.string().min(1),
  variantType: z.enum(["Standard", "Alt Art", "Overnumbered", "Promo"]),
  imageUrl: z.string().nullable(),
  showInLibrary: z.boolean(),
  isCollectible: z.boolean(),
  set: z.object({ prefix: z.string().min(1) }),
  card: piltoverArchiveCardSchema,
});
export type PiltoverArchiveItem = z.infer<typeof piltoverArchiveItemSchema>;

export const piltoverArchivePageSchema = z.object({
  data: z.array(piltoverArchiveItemSchema),
  pagination: z.object({
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    totalPages: z.number().int().nonnegative(),
    hasNext: z.boolean(),
  }),
});
export type PiltoverArchivePage = z.infer<typeof piltoverArchivePageSchema>;

/* ---------------------------------------------------------------- */
/*  Names, text, ids                                                */
/* ---------------------------------------------------------------- */

/** "Ziggs, Short-Fused" (Champion) / "Ziggs, Hexplosives Expert" (Legend) → "Ziggs - ...". */
export function canonicalRadianceName(
  name: string,
  type: PiltoverArchiveCard["type"],
  supertype: PiltoverArchiveCard["super"],
): string {
  const bare = name.replace(/\s+/g, " ").trim();
  if (type === "Legend" || supertype === "Champion") return bare.replace(", ", " - ");
  return bare;
}

const KEYWORD_NAMES = new Map(
  Object.keys(PRINTED_KEYWORDS).map((name) => [name.toLowerCase(), name]),
);

const GAME_TERMS = new Map([
  ["add", "Add"],
  ["buff", "Buff"],
  ["stun", "Stun"],
  ["predict", "Predict"],
  ["burn", "Burn"],
  ["mighty", "Mighty"],
]);

function canonicalBracket(inner: string): string {
  const trimmed = inner.trim();
  if (/^\d+$/.test(trimmed)) return `:rb_energy_${trimmed}:`;
  if (trimmed === ">") return "[>]";
  const normalized = trimmed.replace(/[–—]/g, "-");
  const lower = normalized.toLowerCase();
  if (lower === "might") return ":rb_might:";
  if (lower === "rune") return ":rb_rune_rainbow:";
  if (lower === "tap") return ":rb_exhaust:";
  const domainName = Object.keys(PILTOVER_ARCHIVE_DOMAINS).find(
    (domain) => domain.toLowerCase() === lower,
  );
  if (domainName !== undefined) {
    return `:rb_rune_${PILTOVER_ARCHIVE_DOMAINS[domainName as keyof typeof PILTOVER_ARCHIVE_DOMAINS]}:`;
  }
  const parsed = /^(.+?)(?:\s+(\d+))?$/.exec(normalized);
  const name = parsed?.[1] ?? "";
  const value = parsed?.[2];
  const keyword = KEYWORD_NAMES.get(name.toLowerCase());
  if (keyword !== undefined) {
    if (keyword === "Equip" && value !== undefined) return `[Equip] :rb_energy_${value}:`;
    return value === undefined ? `[${keyword}]` : `[${keyword} ${value}]`;
  }
  const term = GAME_TERMS.get(name.toLowerCase());
  if (term !== undefined) return value === undefined ? `[${term}]` : `[${term} ${value}]`;
  return `[${trimmed}]`;
}

function normalizeLine(line: string): string {
  return line
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .replace(/\[([^\]]+)\]/g, (_, inner: string) => canonicalBracket(inner))
    .trim();
}

/** The printed rules lines: description, attach text and effect, one line per line. */
export function normalizeRadianceText(
  card: Pick<PiltoverArchiveCard, "description" | "effect" | "attachText">,
): string[] {
  return [card.description, card.attachText, card.effect]
    .filter((text): text is string => text !== null && text !== undefined)
    .flatMap((text) => text.split(/\r?\n/))
    .map(normalizeLine)
    .filter((line) => line !== "" && line !== "[NO TEXT]" && line !== "•")
    .filter((line) => !(/errata/i.test(line) && line.endsWith(":")));
}

export interface RadianceIdTotals {
  /** Highest standard numbered collector number of the set (RAD: 167). */
  readonly setTotal: number;
  /** Number of SP (signature) printings of the set (RAD: 5). */
  readonly signatureTotal: number;
}

const normalizeVariantNumber = (variantNumber: string) => variantNumber.trim().toUpperCase();

export function radianceRiftboundId(
  item: Pick<PiltoverArchiveItem, "variantNumber" | "variantType">,
  totals: RadianceIdTotals,
): string {
  const id = normalizeVariantNumber(item.variantNumber);
  const prefix = id.slice(0, id.indexOf("-")).toLowerCase();
  const suffix = id.slice(id.indexOf("-") + 1);
  const signature = /^SP(\d+)$/i.exec(suffix);
  if (signature !== null) {
    return `${prefix}-sp${String(Number(signature[1])).padStart(1, "0")}-${String(totals.signatureTotal).padStart(3, "0")}`;
  }
  if (/^R(\d+)([A-Z]?)$/i.test(suffix) || /^T(\d+)([A-Z]?)$/i.test(suffix)) {
    return `${prefix}-${suffix.toLowerCase()}`;
  }
  return `${prefix}-${suffix.toLowerCase()}-${String(totals.setTotal).padStart(3, "0")}`;
}

function totalsOf(items: readonly PiltoverArchiveItem[]): RadianceIdTotals {
  let setTotal = 0;
  const signatures = new Set<string>();
  for (const item of items) {
    const id = normalizeVariantNumber(item.variantNumber);
    const standard = /^RAD-(\d+)$/.exec(id);
    if (standard !== null && item.variantType === "Standard") {
      setTotal = Math.max(setTotal, Number(standard[1]));
    }
    const sp = /^RAD-SP(\d+)$/.exec(id);
    if (sp !== null) signatures.add(sp[1]!);
  }
  return { setTotal, signatureTotal: signatures.size };
}

/* ---------------------------------------------------------------- */
/*  Build and merge                                                 */
/* ---------------------------------------------------------------- */

function domainsOf(card: PiltoverArchiveCard): Domain[] {
  return (card.colors ?? []).map((color) => PILTOVER_ARCHIVE_DOMAINS[color.name]);
}

function tagsOf(card: PiltoverArchiveCard): string[] {
  const banned = new Set(["Unit", "Spell", "Gear", "Battlefield", "Legend", "Rune", "Card"]);
  return [...new Set((card.tags ?? []).filter((tag) => !banned.has(tag)))];
}

function typeOf(card: PiltoverArchiveCard): CardType {
  return PILTOVER_ARCHIVE_TYPES[card.type];
}

function supertypeOf(card: PiltoverArchiveCard): CatalogCard["supertype"] {
  return card.super === null ? null : PILTOVER_ARCHIVE_SUPERTYPES[card.super];
}

function isPromo(item: PiltoverArchiveItem): boolean {
  return item.variantType === "Promo";
}

function isStandardPrint(item: PiltoverArchiveItem): boolean {
  return item.variantType === "Standard" && /^RAD-(?:\d+|R\d+|T\d+)$/i.test(item.variantNumber);
}

function primaryItem(items: readonly PiltoverArchiveItem[]): PiltoverArchiveItem {
  const sorted = [...items].sort(
    (a, b) =>
      Number(isStandardPrint(b)) - Number(isStandardPrint(a)) ||
      (b.card.description?.length ?? 0) - (a.card.description?.length ?? 0) ||
      a.variantNumber.localeCompare(b.variantNumber),
  );
  return sorted[0]!;
}

function imageOf(item: PiltoverArchiveItem): string | null {
  return item.imageUrl !== null && item.imageUrl.startsWith("https://") ? item.imageUrl : null;
}

function imageUrlOf(primary: PiltoverArchiveItem, items: readonly PiltoverArchiveItem[]) {
  const own = imageOf(primary);
  if (own !== null) return own;
  for (const item of [...items].sort((a, b) => a.variantNumber.localeCompare(b.variantNumber))) {
    const url = imageOf(item);
    if (url !== null) return url;
  }
  return null;
}

function printOf(item: PiltoverArchiveItem, totals: RadianceIdTotals): CardPrint {
  const id = normalizeVariantNumber(item.variantNumber);
  const signed = id.endsWith("*");
  const signatureVariant = /^RAD-SP\d+$/i.test(id);
  return {
    riftbound_id: radianceRiftboundId(item, totals),
    set: item.set.prefix,
    alternateArt: item.variantType === "Alt Art" && !signatureVariant,
    overnumbered: item.variantType === "Overnumbered" && !signed,
    signature: signed,
  };
}

function signatureOf(item: PiltoverArchiveItem): string {
  const card = item.card;
  return JSON.stringify([
    normalizeRadianceText(card).join("\n").toLowerCase(),
    card.energy,
    card.power,
    card.might,
    card.type,
    card.super,
    domainsOf(card).slice().sort(),
  ]);
}

function toCatalogCard(
  name: string,
  primary: PiltoverArchiveItem,
  items: readonly PiltoverArchiveItem[],
  totals: RadianceIdTotals,
): CatalogCard {
  const card = primary.card;
  const type = typeOf(card);
  const supertype = supertypeOf(card);
  const domains = domainsOf(card);
  const rulesText = normalizeRadianceText(card);
  const powerCount = card.power ?? 0;
  const prints = new Map<string, CardPrint>();
  for (const item of items) {
    const print = printOf(item, totals);
    const seen = prints.get(print.riftbound_id);
    prints.set(
      print.riftbound_id,
      seen === undefined
        ? print
        : {
            ...seen,
            alternateArt: seen.alternateArt || print.alternateArt,
            overnumbered: seen.overnumbered || print.overnumbered,
            signature: seen.signature || print.signature,
          },
    );
  }
  return catalogCardSchema.parse({
    name,
    type,
    supertype,
    domains,
    energyCost:
      supertype === "token" || type === "legend" || type === "battlefield" || type === "rune"
        ? null
        : card.energy,
    powerCount,
    powerCostVerified: powerCount === 0 || domains.length === 1,
    might: type === "unit" ? card.might : null,
    imageUrl: imageUrlOf(primary, items),
    tags: tagsOf(card),
    rulesText,
    printedKeywords: parsePrintedKeywords(rulesText),
    prints: [...prints.values()].sort((a, b) => a.riftbound_id.localeCompare(b.riftbound_id)),
  });
}

export interface RadianceBuild {
  readonly cards: CatalogCard[];
  readonly errors: string[];
  readonly skippedPromos: number;
}

/**
 * Groups the RAD variants by canonical name and builds one catalog entry per
 * name, sorted by name. Printings of one name must agree on text and cost.
 */
export function buildRadianceCatalog(items: readonly PiltoverArchiveItem[]): RadianceBuild {
  const radiance = items.filter((item) => item.set.prefix === "RAD");
  const main = radiance.filter((item) => !isPromo(item));
  const totals = totalsOf(main);
  const groups = new Map<string, PiltoverArchiveItem[]>();
  for (const item of main) {
    const name = canonicalRadianceName(item.card.name, item.card.type, item.card.super);
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [item]);
    else group.push(item);
  }
  const cards: CatalogCard[] = [];
  const errors: string[] = [];
  for (const [name, group] of groups) {
    if (new Set(group.map(signatureOf)).size > 1) {
      errors.push(`${name}: RAD printings disagree on text or cost`);
      continue;
    }
    cards.push(toCatalogCard(name, primaryItem(group), group, totals));
  }
  cards.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { cards, errors, skippedPromos: radiance.length - main.length };
}

/**
 * Merges the RAD entries into an existing catalog. A card that already exists
 * keeps all its fields and old printings; only RAD printings are added (or
 * refreshed on a re-run). New RAD cards are appended and the list stays sorted.
 */
export function mergeRadianceCatalog(
  existing: readonly CatalogCard[],
  radiance: readonly CatalogCard[],
): CatalogCard[] {
  const radianceByName = new Map(radiance.map((card) => [card.name, card]));
  const merged: CatalogCard[] = [];
  for (const card of existing) {
    const incoming = radianceByName.get(card.name);
    if (incoming === undefined) {
      merged.push(card);
      continue;
    }
    // A card that only exists because of RAD is refreshed from the secondary
    // source only while it came from it; a Riftcodex RAD entry (primary
    // source) and every card from the primary catalog keep their fields.
    const onlyRadiance = card.prints.every((print) => print.set === "RAD");
    const fromSecondary = card.imageUrl?.startsWith("https://cdn.piltoverarchive.com/") ?? false;
    if (onlyRadiance) {
      merged.push(fromSecondary ? incoming : card);
    } else {
      const prints = [
        ...card.prints.filter((print) => print.set !== "RAD"),
        ...incoming.prints,
      ].sort((a, b) => a.riftbound_id.localeCompare(b.riftbound_id));
      merged.push({ ...card, prints });
    }
    radianceByName.delete(card.name);
  }
  for (const card of radianceByName.values()) merged.push(card);
  return merged.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
