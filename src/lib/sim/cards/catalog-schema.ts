/**
 * The card catalog: the printed characteristics of every card (125–139), one
 * entry per canonical name, as imported from the Riftcodex by
 * `tools/import-riftcodex.ts` into `data/catalog.json`.
 *
 * The catalog keeps the printed values (206: effects that read a card's cost
 * read the printed cost). It is plain data; `toCardDefinition` turns an entry
 * into the engine's `CardDefinition`.
 */

import { z } from "zod";
import { CARD_TYPES, DOMAINS, POWER_SYMBOLS, type KeywordId } from "@/lib/sim/engine";

export const SUPERTYPES = ["champion", "signature", "basic", "token"] as const;
export type Supertype = (typeof SUPERTYPES)[number];

/**
 * The 28 keywords (805–832) by the name printed between brackets on the card.
 * Bracketed words that are not keywords ([Add], [Stun], [Buff], [Predict],
 * [Burn 2], [Mighty]) are game terms and are not printed keywords.
 */
export const PRINTED_KEYWORDS: Readonly<Record<string, KeywordId>> = Object.freeze({
  Accelerate: "accelerate",
  Action: "action",
  Assault: "assault",
  Deathknell: "deathknell",
  Deflect: "deflect",
  Ganking: "ganking",
  Hidden: "hidden",
  Legion: "legion",
  Reaction: "reaction",
  Shield: "shield",
  Tank: "tank",
  Temporary: "temporary",
  Vision: "vision",
  Equip: "equip",
  "Quick-Draw": "quickDraw",
  Repeat: "repeat",
  Weaponmaster: "weaponmaster",
  Ambush: "ambush",
  Hunt: "hunt",
  Level: "level",
  Unique: "unique",
  Backline: "backline",
  Empower: "empower",
  Empowered: "empowered",
  Flow: "flow",
  Deploy: "deploy",
  Disarm: "disarm",
  "Show Off": "showOff",
});

/** A keyword printed at the start of a line: "[Assault 2]" is `{ name: "Assault", value: 2 }`. */
export const printedKeywordSchema = z.strictObject({
  name: z.string().refine((name) => Object.hasOwn(PRINTED_KEYWORDS, name), {
    message: "not one of the 28 keywords (805–832)",
  }),
  value: z.number().int().nonnegative().optional(),
});
export type PrintedKeyword = z.infer<typeof printedKeywordSchema>;

/** One printing of the card (riftbound_id such as `ogn-202-298`). */
export const cardPrintSchema = z.strictObject({
  riftbound_id: z.string().min(1),
  set: z.string().min(1),
  alternateArt: z.boolean(),
  overnumbered: z.boolean(),
  signature: z.boolean(),
  /** Printed rarity ("Common", "Rare"…), when the source has it. */
  rarity: z.string().min(1).optional(),
  /** Illustrator credit, when the source has it. */
  artist: z.string().min(1).optional(),
  /** Official art for this exact printing (RiftHunt CDN), when the source has it. */
  artUrl: z.url({ protocol: /^https$/ }).optional(),
});
export type CardPrint = z.infer<typeof cardPrintSchema>;

export const catalogCardSchema = z.strictObject({
  /** Canonical name (132), without the printing suffix ("(Alternate Art)"). */
  name: z.string().min(1),
  type: z.enum(CARD_TYPES),
  /**
   * A printed Unit-Gear (#1176): both a Gear and a Unit (Patched Porobot).
   * Its `type` is gear and its printed `might` is the Unit's Might; on the
   * board the engine gives it the same `unitGear` effect as Orianna/Upgrade!!!.
   */
  unitGear: z.literal(true).optional(),
  supertype: z.enum(SUPERTYPES).nullable(),
  /** Domains (134). Colorless cards have none. */
  domains: z.array(z.enum(DOMAINS)),
  /** Energy part of the printed cost (131); null when the card has no cost. */
  energyCost: z.number().int().nonnegative().nullable(),
  /** How many Power symbols the printed cost has (131). */
  powerCount: z.number().int().nonnegative(),
  /**
   * Whether the domain of each Power symbol is known from the data: true when
   * the cost has no Power or the card has a single domain. Otherwise the
   * symbols are [C] (135.2.e.6.c) unless `data/overrides.json` says otherwise.
   */
  powerCostVerified: z.boolean(),
  /** Printed Might (137, 143.2); null when not printed. */
  might: z.number().int().nonnegative().nullable(),
  /** Official card art (https, Riftcodex CDN); null when the data has none. Never downloaded into the repo. */
  imageUrl: z.url({ protocol: /^https$/ }).nullable(),
  tags: z.array(z.string().min(1)),
  /** Rules text (135), one entry per printed line; list items start with "• ". */
  rulesText: z.array(z.string().min(1)),
  printedKeywords: z.array(printedKeywordSchema),
  prints: z.array(cardPrintSchema).min(1),
});
export type CatalogCard = z.infer<typeof catalogCardSchema>;

/**
 * The catalog fields that deck construction, filtering menus and the editor's
 * live legality need. Small enough to send to the client as a compact index;
 * rules text, art and printings stay on the server until a tile needs them.
 */
export interface CatalogSummary {
  readonly name: string;
  readonly type: CatalogCard["type"];
  readonly supertype: CatalogCard["supertype"];
  readonly domains: readonly CatalogCard["domains"][number][];
  readonly energyCost: number | null;
  readonly tags: readonly string[];
  /** Compact index only: the trainer has full rules support (script or vanilla). */
  readonly supported?: boolean;
}

export const catalogSchema = z.array(catalogCardSchema);

/**
 * Hand-edited data the API does not give:
 * - `powerCost`: the Power symbols of a card with several domains whose
 *   printed cost is not all [C] (131.3), one entry per symbol;
 * - `textSource`: for a card whose printings disagree on text or cost, the
 *   riftbound_id of the printing the catalog follows.
 * - `rulesText`: the printed rules lines of a card whose Riftcodex text is
 *   incomplete (the source data omits some printed lines).
 * - `errata`: the current text of a card Riot corrected, with the date and the
 *   official page. The one place for errata text: it wins over `rulesText` and
 *   over the source data, so a re-import keeps it.
 * - `mightBonus`: the printed "+N Might" of an Equipment (137, 479.4.d), which
 *   the source data does not carry; read from the card image. A card script's
 *   own `mightBonus` wins over it.
 * - `unitGear`: cards printed as Unit-Gear (RiftHunt lists them as Unit):
 *   the catalog stores them as a Gear with their printed Might and the
 *   `unitGear` flag, the same type as a Gear turned into a unit gear by
 *   Orianna or Upgrade!!!.
 */
export const cardOverridesSchema = z.strictObject({
  powerCost: z.record(z.string(), z.array(z.enum(POWER_SYMBOLS)).min(1)),
  textSource: z.record(z.string(), z.string().min(1)),
  rulesText: z.record(z.string(), z.array(z.string().min(1)).min(1)).optional(),
  errata: z
    .record(
      z.string(),
      z.strictObject({
        date: z.iso.date(),
        source: z.url({ protocol: /^https$/ }),
        rulesText: z.array(z.string().min(1)).min(1),
      }),
    )
    .optional(),
  mightBonus: z.record(z.string(), z.number().int().positive()).optional(),
  unitGear: z.record(z.string(), z.literal(true)).optional(),
});
export type CardOverrides = z.infer<typeof cardOverridesSchema>;
