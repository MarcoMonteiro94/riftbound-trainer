/**
 * RiftHunt → catalog: the pure part of the single-source catalog importer
 * (no network, no files), so tests run it on a recorded response.
 *
 * Source: https://api.rifthunt.com (documented at https://rifthunt.com/api):
 * - GET /bulk/cards — every printing, with capitalized tags and supertype;
 * - GET /cards/search?q=lang:en&unique=prints&limit=175 — the same printings
 *   with their sized image URLs (small/normal/large WebP).
 * Both endpoints are the same source (RiftHunt); we join them by `printing_id`.
 *
 * Compatibility: the RiftHunt name style is "Name, Title" for Champions and
 * Legends and its token names can differ from the catalog's existing names.
 * `canonicalName` maps those names to the catalog convention; the legacy maps
 * below keep every current card name and every current print `riftbound_id`
 * stable. The 24 Metal/Top 8/Champion promos that repeat a `riftbound_id` are
 * one print per id (the catalog print key is the Riftbound id).
 */

import { z } from "zod";
import {
  catalogCardSchema,
  type CardOverrides,
  type CardPrint,
  type CatalogCard,
} from "@/lib/sim/cards/catalog-schema";
import type { CardType, Domain } from "@/lib/sim/engine";
import {
  canonicalName,
  catalogDomains,
  parsePrintedKeywords,
  parseRulesText,
} from "./catalog-text";

export const RIFTHUNT_CARD_TYPES = {
  Unit: "unit",
  "Unit Gear": "gear",
  Spell: "spell",
  Gear: "gear",
  Battlefield: "battlefield",
  Legend: "legend",
  Rune: "rune",
} as const satisfies Record<string, CardType>;

const count = z.number().int().nonnegative().nullable();

export const rifthuntBulkCardSchema = z.object({
  printing_id: z.string().min(1),
  oracle_id: z.string().min(1),
  riftboundId: z.string().min(1),
  name: z.string().min(1),
  cleanName: z.string().min(1),
  type: z.enum(Object.keys(RIFTHUNT_CARD_TYPES) as [string, ...string[]]),
  supertype: z.string().nullable(),
  domains: z.array(z.string()),
  energy: count,
  might: count,
  power: count,
  text: z.string().nullable(),
  set: z.string().min(1),
  tags: z.array(z.string()),
  variant: z.string().nullable(),
  alt: z.boolean(),
  sig: z.boolean(),
  over: z.boolean(),
  rarity: z.string().nullish(),
  artist: z.string().nullish(),
});
export type RiftHuntBulkCard = z.infer<typeof rifthuntBulkCardSchema>;

export const rifthuntCardSchema = z.object({
  printing_id: z.string().min(1),
  oracle_id: z.string().min(1),
  name: z.string().min(1),
  oracle_name: z.string().min(1),
  type: z.string().min(1),
  domains: z.array(z.string()),
  energy: count,
  power: count,
  might: count,
  rules_text: z.string().nullable(),
  set: z.string().min(1),
  variant: z.string().nullable(),
  riftbound_id: z.string().min(1),
  images: z
    .object({
      small: z.string().optional(),
      normal: z.string().optional(),
      large: z.string().optional(),
    })
    .optional(),
});
export type RiftHuntCard = z.infer<typeof rifthuntCardSchema>;

export const rifthuntSearchPageSchema = z.object({
  data: z.array(rifthuntCardSchema),
  total_cards: z.number().int().nonnegative(),
  has_more: z.boolean(),
  next_page: z.string().nullable(),
});
export type RiftHuntSearchPage = z.infer<typeof rifthuntSearchPageSchema>;

export const rifthuntBulkSchema = z.object({
  cards: z.array(rifthuntBulkCardSchema),
});
export type RiftHuntBulk = z.infer<typeof rifthuntBulkSchema>;

/**
 * Existing token card names kept stable across the migration. The source
 * groups some double-faced tokens differently (`Recruit (DE)` etc.), so the
 * print ids map to the catalog's current canonical names.
 */
export const LEGACY_CARD_NAMES: Readonly<Record<string, string>> = {
  "ogn-271-298": "Recruit // Buff",
  "ogn-272-298": "Recruit // Buff",
  "ogn-273-298": "Recruit // Buff",
  "ven-t04": "Recruit // Buff",
  "ogn-274-298": "Sprite // Buff",
  "unl-t07": "Sprite // Buff",
  "sfd-t03": "Gold // Buff",
  "unl-t05": "Gold // Buff",
};

/**
 * Print ids from the previous catalog that RiftHunt does not carry under the
 * same id (set-taxonomy changes for promos/runes). Each alias is attached to
 * the card of its source printing; the source print id itself is kept too.
 */
export const LEGACY_PRINT_ALIASES: readonly {
  readonly sourcePrintId: string;
  readonly print: CardPrint;
}[] = [
  { sourcePrintId: "ogn-007b-298", print: legacyPrint("opp-007b-298", "OPP") },
  { sourcePrintId: "ogn-042b-298", print: legacyPrint("opp-042b-298", "OPP") },
  { sourcePrintId: "ogn-089b-298", print: legacyPrint("opp-089b-298", "OPP") },
  { sourcePrintId: "ogn-126b-298", print: legacyPrint("opp-126b-298", "OPP") },
  { sourcePrintId: "ogn-166b-298", print: legacyPrint("opp-166b-298", "OPP") },
  { sourcePrintId: "ogn-214b-298", print: legacyPrint("opp-214b-298", "OPP") },
  { sourcePrintId: "pr-202b-298", print: legacyPrint("pr-202-298", "PR") },
  { sourcePrintId: "pr-246b-298", print: legacyPrint("pr-246a-298", "PR") },
  {
    sourcePrintId: "rftb-263a-298",
    print: { ...legacyPrint("pr-263a-298", "PR"), alternateArt: true },
  },
  { sourcePrintId: "rftb-276a-298", print: legacyPrint("pr-276a-298", "PR") },
  { sourcePrintId: "rftb-278a-298", print: legacyPrint("pr-278a-298", "PR") },
  { sourcePrintId: "rftb-293a-298", print: legacyPrint("pr-293a-298", "PR") },
  { sourcePrintId: "rftb-263a-298", print: legacyPrint("rwb-263a-298", "RWB") },
  { sourcePrintId: "rftb-276a-298", print: legacyPrint("rwb-276a-298", "RWB") },
  { sourcePrintId: "rftb-278a-298", print: legacyPrint("rwb-278a-298", "RWB") },
  { sourcePrintId: "rftb-293a-298", print: legacyPrint("rwb-293a-298", "RWB") },
];

function legacyPrint(riftbound_id: string, set: string): CardPrint {
  return {
    riftbound_id,
    set,
    alternateArt: false,
    overnumbered: false,
    signature: false,
  };
}

export function rifthuntImageUrl(card: Pick<RiftHuntCard, "images">): string | null {
  const url = card.images?.large ?? card.images?.normal ?? card.images?.small ?? null;
  return url !== null && url.startsWith("https://") ? url : null;
}

export interface RiftHuntBuild {
  readonly cards: CatalogCard[];
  readonly errors: string[];
}

/** One source printing joined from both RiftHunt endpoints. */
interface JoinedPrinting {
  readonly bulk: RiftHuntBulkCard;
  readonly search: RiftHuntCard;
}

function printOf(printing: JoinedPrinting): CardPrint {
  const artUrl = rifthuntImageUrl(printing.search);
  return {
    riftbound_id: printing.bulk.riftboundId,
    set: printing.bulk.set.toUpperCase(),
    alternateArt: printing.bulk.alt,
    overnumbered: printing.bulk.over,
    signature: printing.bulk.sig,
    ...(printing.bulk.rarity ? { rarity: printing.bulk.rarity } : {}),
    ...(printing.bulk.artist ? { artist: printing.bulk.artist } : {}),
    ...(artUrl === null ? {} : { artUrl }),
  };
}

/** Core/base sets: their plain printing is the card's main print over promos/showcase. */
const BASE_SETS = new Set(["OGN", "OGS", "SFD", "UNL", "VEN", "RAD"]);

function plainWithoutVariant(name: string): boolean {
  return !/\s*\((?:Signature|Alternate Art|Overnumbered|Metal|Ultimate|Launch Exclusive|GG EZ|\d+)\)/.test(
    name,
  );
}

function finishCount(flags: {
  readonly alternateArt: boolean;
  readonly overnumbered: boolean;
  readonly signature: boolean;
}): number {
  return Number(flags.alternateArt) + Number(flags.overnumbered) + Number(flags.signature);
}

function baseSetRank(set: string): number {
  return BASE_SETS.has(set.toUpperCase()) ? 0 : 1;
}

function comparePrintings(a: JoinedPrinting, b: JoinedPrinting): number {
  return (
    finishCount({ alternateArt: a.bulk.alt, overnumbered: a.bulk.over, signature: a.bulk.sig }) -
      finishCount({ alternateArt: b.bulk.alt, overnumbered: b.bulk.over, signature: b.bulk.sig }) ||
    baseSetRank(a.bulk.set) - baseSetRank(b.bulk.set) ||
    Number(plainWithoutVariant(b.bulk.name)) - Number(plainWithoutVariant(a.bulk.name)) ||
    a.bulk.printing_id.localeCompare(b.bulk.printing_id)
  );
}

function representative(printings: readonly JoinedPrinting[]): JoinedPrinting {
  return [...printings].sort(comparePrintings)[0]!;
}

interface RankedPrint {
  readonly print: CardPrint;
  readonly plain: boolean;
}

function compareRankedPrints(a: RankedPrint, b: RankedPrint): number {
  return (
    finishCount(a.print) - finishCount(b.print) ||
    baseSetRank(a.print.set) - baseSetRank(b.print.set) ||
    Number(b.plain) - Number(a.plain) ||
    a.print.riftbound_id.localeCompare(b.print.riftbound_id)
  );
}

function nameOfGroup(printings: readonly JoinedPrinting[], rep: JoinedPrinting): string {
  for (const printing of printings) {
    const legacy = LEGACY_CARD_NAMES[printing.bulk.riftboundId];
    if (legacy !== undefined) return legacy;
  }
  const supertype = rep.bulk.supertype?.toLowerCase() ?? null;
  const type = RIFTHUNT_CARD_TYPES[rep.bulk.type as keyof typeof RIFTHUNT_CARD_TYPES];
  return canonicalName(rep.search.oracle_name, supertype, type);
}

function imageOf(printings: readonly JoinedPrinting[], rep: JoinedPrinting): string | null {
  return (
    rifthuntImageUrl(rep.search) ??
    printings.map((printing) => rifthuntImageUrl(printing.search)).find((url) => url !== null) ??
    null
  );
}

/**
 * Groups RiftHunt printings by oracle into catalog cards, sorted by name.
 * Printings sharing a `riftbound_id` (Metal/Champion/Top 8 promos) collapse
 * into one print, preferring the plain printing. Existing card names and
 * print ids are preserved through the legacy maps.
 */
export function buildRiftHuntCatalog(
  bulkCards: readonly RiftHuntBulkCard[],
  searchCards: readonly RiftHuntCard[],
  overrides: Pick<CardOverrides, "rulesText" | "errata"> &
    Partial<Pick<CardOverrides, "powerCost">> & {
      readonly unitGear?: Readonly<Record<string, boolean>>;
    } = {},
): RiftHuntBuild {
  const searchByPrinting = new Map(searchCards.map((card) => [card.printing_id, card]));
  const joined: JoinedPrinting[] = [];
  const errors: string[] = [];
  for (const bulk of bulkCards) {
    const search = searchByPrinting.get(bulk.printing_id);
    if (search === undefined) {
      errors.push(`${bulk.riftboundId}: no RiftHunt card object for ${bulk.printing_id}`);
      continue;
    }
    joined.push({ bulk, search });
  }

  // One print per Riftbound id (Metal/Top 8/Champion promos repeat it).
  const byPrintId = new Map<string, JoinedPrinting[]>();
  for (const printing of joined) {
    const id = printing.bulk.riftboundId;
    const group = byPrintId.get(id);
    if (group === undefined) byPrintId.set(id, [printing]);
    else group.push(printing);
  }
  const unique = [...byPrintId.values()].map((group) => representative(group));
  const sourcePrintIdToCard = new Map<string, string>();

  const byOracle = new Map<string, JoinedPrinting[]>();
  for (const printing of unique) {
    const group = byOracle.get(printing.bulk.oracle_id);
    if (group === undefined) byOracle.set(printing.bulk.oracle_id, [printing]);
    else group.push(printing);
  }

  type Entry = { name: string; printings: JoinedPrinting[]; rep: JoinedPrinting };
  const byName = new Map<string, Entry>();
  for (const printings of byOracle.values()) {
    const rep = representative(printings);
    const name = nameOfGroup(printings, rep);
    const existing = byName.get(name);
    if (existing === undefined) {
      byName.set(name, { name, printings: [...printings], rep });
    } else {
      existing.printings.push(...printings);
      if (
        nameOfGroup(printings, rep) === name &&
        rep.bulk.riftboundId < existing.rep.bulk.riftboundId
      ) {
        existing.rep = rep;
      }
    }
  }

  const cards: CatalogCard[] = [];
  for (const entry of byName.values()) {
    const { name } = entry;
    // A merged token entry (Gold + RAD Gold // Buff) uses the plainest print
    // for its card fields and image; all printings keep their own print ids.
    const rep = representative(entry.printings);
    for (const printing of entry.printings) {
      sourcePrintIdToCard.set(printing.bulk.riftboundId, name);
    }
    const bulk = rep.bulk;
    const unitGear = overrides.unitGear?.[name] === true || bulk.type === "Unit Gear";
    const type = unitGear
      ? "gear"
      : RIFTHUNT_CARD_TYPES[bulk.type as keyof typeof RIFTHUNT_CARD_TYPES];
    const supertype = bulk.supertype?.toLowerCase() ?? null;
    const domains: Domain[] = catalogDomains(bulk.domains);
    const powerCount = bulk.power ?? 0;
    const manual =
      overrides.errata !== undefined && Object.hasOwn(overrides.errata, name)
        ? overrides.errata[name]!.rulesText
        : overrides.rulesText !== undefined && Object.hasOwn(overrides.rulesText, name)
          ? overrides.rulesText[name]!
          : null;
    const rulesText =
      manual === null ? parseRulesText(bulk.text ?? rep.search.rules_text) : [...manual];
    const prints = new Map<string, RankedPrint>();
    for (const printing of entry.printings) {
      const print = printOf(printing);
      prints.set(print.riftbound_id, { print, plain: plainWithoutVariant(printing.bulk.name) });
    }
    for (const alias of LEGACY_PRINT_ALIASES) {
      if (sourcePrintIdToCard.get(alias.sourcePrintId) === name) {
        prints.set(alias.print.riftbound_id, { print: alias.print, plain: true });
      }
    }
    cards.push(
      catalogCardSchema.parse({
        name,
        type,
        ...(unitGear ? { unitGear: true as const } : {}),
        supertype:
          supertype === "champion" ||
          supertype === "signature" ||
          supertype === "basic" ||
          supertype === "token"
            ? supertype
            : null,
        domains,
        energyCost: bulk.energy,
        powerCount,
        powerCostVerified: powerCount === 0 || domains.length === 1,
        might: bulk.might,
        imageUrl: imageOf(entry.printings, rep),
        tags: [...new Set(bulk.tags)],
        rulesText,
        printedKeywords: parsePrintedKeywords(rulesText),
        prints: [...prints.values()].sort(compareRankedPrints).map(({ print }) => print),
      }),
    );
  }

  for (const alias of LEGACY_PRINT_ALIASES) {
    if (!sourcePrintIdToCard.has(alias.sourcePrintId)) {
      errors.push(
        `${alias.print.riftbound_id}: legacy alias source ${alias.sourcePrintId} not in data`,
      );
    }
  }
  cards.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { cards, errors };
}
