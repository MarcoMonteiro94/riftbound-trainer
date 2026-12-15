/**
 * Riftcodex → catalog: the pure part of the importer (no network, no files),
 * so the tests run it on a recorded page.
 *
 * Source: `GET https://api.riftcodex.com/cards?size=100&page=N`.
 */

import { z } from "zod";
import {
  PRINTED_KEYWORDS,
  catalogCardSchema,
  type CardOverrides,
  type CardPrint,
  type CatalogCard,
  type PrintedKeyword,
} from "@/lib/sim/cards/catalog-schema";
import type { CardType, Domain } from "@/lib/sim/engine";

/* ---------------------------------------------------------------- */
/*  API shape                                                       */
/* ---------------------------------------------------------------- */

/** The 6 card types of the API and the engine `CardType` each maps to. */
export const RIFTCODEX_TYPES = {
  Unit: "unit",
  Spell: "spell",
  Gear: "gear",
  Battlefield: "battlefield",
  Legend: "legend",
  Rune: "rune",
} as const satisfies Record<string, CardType>;

const RIFTCODEX_SUPERTYPES = {
  Champion: "champion",
  Signature: "signature",
  Basic: "basic",
  Token: "token",
} as const;

const RIFTCODEX_DOMAINS = {
  Fury: "fury",
  Calm: "calm",
  Mind: "mind",
  Body: "body",
  Chaos: "chaos",
  Order: "order",
  Colorless: null,
} as const satisfies Record<string, Domain | null>;

const keysOf = <T extends object>(record: T) =>
  Object.keys(record) as [keyof T & string, ...(keyof T & string)[]];

const count = z.number().int().nonnegative().nullable();

export const riftcodexCardSchema = z.object({
  name: z.string().min(1),
  riftbound_id: z.string().min(1),
  attributes: z.object({ energy: count, might: count, power: count }),
  classification: z.object({
    type: z.enum(keysOf(RIFTCODEX_TYPES)),
    supertype: z.enum(keysOf(RIFTCODEX_SUPERTYPES)).nullable(),
    domain: z.array(z.enum(keysOf(RIFTCODEX_DOMAINS))),
  }),
  text: z.object({ rich: z.string().nullable() }),
  media: z.object({ image_url: z.string().nullable() }).nullable().optional(),
  tags: z.array(z.string()).nullable(),
  set: z.object({ set_id: z.string().min(1) }),
  metadata: z.object({
    alternate_art: z.boolean(),
    overnumbered: z.boolean(),
    signature: z.boolean(),
  }),
});
export type RiftcodexCard = z.infer<typeof riftcodexCardSchema>;

export const riftcodexPageSchema = z.object({
  items: z.array(riftcodexCardSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  size: z.number().int().positive(),
  pages: z.number().int().nonnegative(),
});
export type RiftcodexPage = z.infer<typeof riftcodexPageSchema>;

/* ---------------------------------------------------------------- */
/*  Text                                                            */
/* ---------------------------------------------------------------- */

/** Printing suffixes the API appends to the name; a token's "(271)" collector number too. */
const PRINT_SUFFIX =
  /\s*\((?:Signature|Alternate Art|Overnumbered|Metal|Ultimate|Launch Exclusive|GG EZ|Starter|\d+)\)/g;

/**
 * The name shared by every printing of a card:
 * - "Jinx - Rebel (Alternate Art)" → "Jinx - Rebel";
 * - "Recruit (271) // Buff" → "Recruit // Buff";
 * - a Champion printed as "Jinx, Demolitionist" (the VEN style) → "Jinx - Demolitionist",
 *   the style of the other sets, so a reprint is the same name (deck limits count by name);
 * - "Yordle, Kennen - Heart of the Tempest" (a tag glued to the name) → "Kennen - Heart of the Tempest".
 */
export function canonicalName(name: string, supertype: string | null = null): string {
  const bare = name
    .replace(PRINT_SUFFIX, "")
    .replace(/\s+/g, " ")
    .trim()
    // A tag the API glued in front: "Yordle, Kennen - Heart of the Tempest".
    .replace(/^[^,-]+, (?=[^,]+ - )/, "");
  if (supertype === "Champion" && !bare.includes(" - ")) return bare.replace(", ", " - ");
  return bare;
}

function nameOf(card: RiftcodexCard): string {
  return canonicalName(card.name, card.classification.supertype);
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * The rules text, one entry per printed line: `<br />` and paragraph breaks
 * split lines (`text.plain` joins them with no separator), list items become
 * "• " lines. "[NO TEXT]" (a Basic Rune) is no text.
 */
export function parseRulesText(rich: string | null): string[] {
  if (rich === null) return [];
  const text = rich
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "" && line !== "[NO TEXT]" && line !== "•");
}

/**
 * The keywords printed at the start of a line: "[Assault 2] (+2 ...)" gives
 * Assault 2, "[Deathknell][>] Draw 1." gives Deathknell, "[Level 6][>] ..."
 * gives Level 6. Not printed keywords:
 * - bracketed words inside a sentence ("deal damage equal to my [Assault]",
 *   "Your Sand Soldiers have [Weaponmaster]");
 * - list items (a choice of keywords to grant);
 * - "[Action][>]" / "[Reaction][>]", which give one ability its timing, not
 *   the card (only "[Reaction]" alone is the card's timing, 813).
 */
export function parsePrintedKeywords(rulesText: readonly string[]): PrintedKeyword[] {
  const found: PrintedKeyword[] = [];
  const seen = new Set<string>();
  for (const line of rulesText) {
    // A run of keywords at the start of the line ("[Assault 2], [Shield 2]"),
    // up to the first word that is not a keyword or the first "[>]".
    let rest = line;
    for (;;) {
      const match = /^\[([^\]]+)\](\[>\])?(?:,\s*|\s+)?/.exec(rest);
      if (match === null) break;
      const [whole, token = "", arrow] = match;
      const parsed = /^(.+?)(?:\s+(\d+))?$/.exec(token.trim());
      const [, name = "", value] = parsed ?? [];
      if (!Object.hasOwn(PRINTED_KEYWORDS, name)) break;
      const timesAnAbility = (name === "Action" || name === "Reaction") && arrow !== undefined;
      if (!timesAnAbility) {
        const keyword: PrintedKeyword =
          value === undefined ? { name } : { name, value: Number.parseInt(value, 10) };
        const key = JSON.stringify(keyword);
        if (!seen.has(key)) {
          seen.add(key);
          found.push(keyword);
        }
      }
      if (arrow !== undefined) break;
      rest = rest.slice(whole.length);
    }
  }
  return found;
}

/**
 * The text as rules see it, to compare printings: reminder text (the
 * parentheses) and typographic quotes vary between printings without
 * changing the card.
 */
function comparableText(rich: string | null): string {
  return parseRulesText(rich)
    .join("\n")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/* ---------------------------------------------------------------- */
/*  Grouping                                                        */
/* ---------------------------------------------------------------- */

function printOf(card: RiftcodexCard): CardPrint {
  return {
    riftbound_id: card.riftbound_id,
    set: card.set.set_id,
    alternateArt: card.metadata.alternate_art,
    overnumbered: card.metadata.overnumbered,
    signature: card.metadata.signature,
  };
}

/** A standard printing: no special flags and a plain collector number within the set. */
function isStandardPrint(card: RiftcodexCard): boolean {
  if (card.metadata.alternate_art || card.metadata.overnumbered || card.metadata.signature) {
    return false;
  }
  if (canonicalName(card.name) !== card.name) return false; // a suffixed printing
  const id = /^[a-z]+-(\d+)-(\d+)$/.exec(card.riftbound_id);
  if (id === null) return false;
  return Number(id[1]) <= Number(id[2]);
}

/**
 * The printing the entry follows: a standard one first, then the one with
 * the most text (reminder text included), then the lowest riftbound_id.
 */
function primaryPrint(cards: readonly RiftcodexCard[]): RiftcodexCard {
  const sorted = [...cards].sort(
    (a, b) =>
      Number(isStandardPrint(b)) - Number(isStandardPrint(a)) ||
      (b.text.rich ?? "").length - (a.text.rich ?? "").length ||
      a.riftbound_id.localeCompare(b.riftbound_id),
  );
  return sorted[0] as RiftcodexCard;
}

function domainsOf(card: RiftcodexCard): Domain[] {
  return card.classification.domain
    .map((domain) => RIFTCODEX_DOMAINS[domain])
    .filter((domain): domain is Domain => domain !== null);
}

/** What printings of one card must agree on: text, cost, Might, type and domains. */
function signatureOf(card: RiftcodexCard): string {
  return JSON.stringify([
    comparableText(card.text.rich),
    card.attributes.energy,
    card.attributes.power ?? 0,
    card.attributes.might,
    card.classification.type,
    [...card.classification.domain].sort(),
  ]);
}

function describe(card: RiftcodexCard): string {
  const { energy, power, might } = card.attributes;
  return `${card.riftbound_id} (energy ${energy}, power ${power}, might ${might}): ${comparableText(card.text.rich)}`;
}

/** A printing's image URL (https only), if the API gives one. */
function imageOf(card: RiftcodexCard): string | null {
  const url = card.media?.image_url ?? null;
  return url !== null && url.startsWith("https://") ? url : null;
}

/** The image of the primary printing; any other printing's when it has none. */
function imageUrlOf(primary: RiftcodexCard, cards: readonly RiftcodexCard[]): string | null {
  const own = imageOf(primary);
  if (own !== null) return own;
  const sorted = [...cards].sort((a, b) => a.riftbound_id.localeCompare(b.riftbound_id));
  for (const card of sorted) {
    const url = imageOf(card);
    if (url !== null) return url;
  }
  return null;
}

function toCatalogCard(
  name: string,
  primary: RiftcodexCard,
  cards: RiftcodexCard[],
  textOverride?: readonly string[],
): CatalogCard {
  const domains = domainsOf(primary);
  const powerCount = primary.attributes.power ?? 0;
  const rulesText =
    textOverride === undefined ? parseRulesText(primary.text.rich) : [...textOverride];
  const tags = [...new Set([primary, ...cards].flatMap((card) => card.tags ?? []))];
  // One print per riftbound_id: the API repeats some rows with different flags.
  const prints = new Map<string, CardPrint>();
  for (const card of cards) {
    const print = printOf(card);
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
  const supertype = primary.classification.supertype;
  return catalogCardSchema.parse({
    name,
    imageUrl: imageUrlOf(primary, cards),
    type: RIFTCODEX_TYPES[primary.classification.type],
    supertype: supertype === null ? null : RIFTCODEX_SUPERTYPES[supertype],
    domains,
    energyCost: primary.attributes.energy,
    powerCount,
    powerCostVerified: powerCount === 0 || domains.length === 1,
    might: primary.attributes.might,
    tags,
    rulesText,
    printedKeywords: parsePrintedKeywords(rulesText),
    prints: [...prints.values()].sort((a, b) => a.riftbound_id.localeCompare(b.riftbound_id)),
  });
}

/**
 * Groups the printings of each card. Printings with the same canonical name
 * are one card, and so are names that share a riftbound_id: the API lists
 * some VEN Legends both as "Akali - Rogue Assassin" and "Rogue Assassin".
 * The group takes the name with the champion ("X - Y"), else the longest.
 */
function groupPrintings(items: readonly RiftcodexCard[]): Map<string, RiftcodexCard[]> {
  const parent = new Map<string, string>();
  const find = (name: string): string => {
    let root = name;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    parent.set(name, root);
    return root;
  };
  const byId = new Map<string, string>();
  for (const item of items) {
    const name = nameOf(item);
    if (!parent.has(name)) parent.set(name, name);
    const other = byId.get(item.riftbound_id);
    if (other === undefined) byId.set(item.riftbound_id, name);
    else parent.set(find(name), find(other));
  }

  const members = new Map<string, Set<string>>();
  for (const name of parent.keys()) {
    const root = find(name);
    members.set(root, (members.get(root) ?? new Set()).add(name));
  }
  const groupName = new Map<string, string>();
  for (const names of members.values()) {
    const [best = ""] = [...names].sort(
      (a, b) =>
        Number(b.includes(" - ")) - Number(a.includes(" - ")) ||
        b.length - a.length ||
        a.localeCompare(b),
    );
    for (const name of names) groupName.set(name, best);
  }

  const groups = new Map<string, RiftcodexCard[]>();
  for (const item of items) {
    const name = groupName.get(nameOf(item)) ?? nameOf(item);
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [item]);
    else group.push(item);
  }
  return groups;
}

export interface CatalogBuild {
  readonly cards: CatalogCard[];
  /** Printings that disagree with no `textSource` override, and stale overrides. */
  readonly errors: string[];
}

/**
 * Groups the printings by canonical name and builds one entry per name,
 * sorted by name. Printings of one name must agree on text and cost; when
 * they do not, `overrides.textSource` names the printing to follow, or the
 * disagreement is an error.
 */
export function buildCatalog(
  items: readonly RiftcodexCard[],
  overrides: Pick<CardOverrides, "textSource"> & Partial<Pick<CardOverrides, "rulesText">>,
): CatalogBuild {
  const groups = groupPrintings(items);

  const cards: CatalogCard[] = [];
  const errors: string[] = [];
  for (const [name, group] of groups) {
    const conflicting = new Set(group.map(signatureOf)).size > 1;
    const source = overrides.textSource[name];
    let primary: RiftcodexCard;
    if (source !== undefined) {
      const chosen = group.find((card) => card.riftbound_id === source);
      if (chosen === undefined) {
        errors.push(`${name}: textSource ${source} is not one of its printings`);
        continue;
      }
      if (!conflicting) {
        errors.push(`${name}: textSource is set but the printings agree; remove it`);
      }
      primary = chosen;
    } else if (conflicting) {
      const lines = [...new Map(group.map((card) => [signatureOf(card), card])).values()];
      errors.push(
        `${name}: printings disagree on text or cost; set textSource in overrides.json\n` +
          lines.map((card) => `  - ${describe(card)}`).join("\n"),
      );
      continue;
    } else {
      primary = primaryPrint(group);
    }
    cards.push(
      toCatalogCard(
        name,
        primary,
        group,
        overrides.rulesText !== undefined && Object.hasOwn(overrides.rulesText, name)
          ? overrides.rulesText[name]
          : undefined,
      ),
    );
  }

  for (const name of Object.keys(overrides.textSource)) {
    if (!groups.has(name)) errors.push(`${name}: textSource names a card that is not in the data`);
  }
  for (const name of Object.keys(overrides.rulesText ?? {})) {
    if (!groups.has(name)) errors.push(`${name}: rulesText names a card that is not in the data`);
  }

  cards.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { cards, errors };
}
