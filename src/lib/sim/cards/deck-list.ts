/**
 * A decklist by canonical catalog name (103), and the deck construction rules
 * as a pure function over the catalog: `validateDeck` lists every rule the
 * list breaks, with an English message, for the deck builder, the import and the
 * start of a match.
 *
 * Rules: Core Rules rev. 2026-10-09, 103 (Deck Construction).
 *
 * The Chosen Champion is part of the Main Deck (103.3: "A Main Deck of at
 * least 40 cards: A Chosen Champion Unit, as well as Units, Gear, and Spells"),
 * so it counts toward the 40-card minimum and toward the 3-copy limit of its
 * name (103.3.b.1). `DeckList.mainDeck` keeps it out, as `DeckConfig` does,
 * so a legal list has at least 39 cards in `mainDeck`.
 *
 * Tournament Rules 403.3 and 403.4: the sideboard is optional, holds at most
 * 10 cards legal in the Main Deck, and copies of a name count across the Main
 * Deck, the sideboard and the Chosen Champion together.
 *
 * Banlists and formats (103.3.e) are out of scope.
 */

import { z } from "zod";
import { DUEL_BATTLEFIELDS_PER_PLAYER, RUNE_DECK_SIZE, type Domain } from "@/lib/sim/engine";
import type { CatalogSummary } from "./catalog-schema";
import { getCardCatalog } from "./catalog";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

export const deckListEntrySchema = z.strictObject({
  name: z.string().min(1),
  count: z.number().int().positive(),
});
export type DeckListEntry = z.infer<typeof deckListEntrySchema>;

export const deckListSchema = z.object({
  /** The Champion Legend (103.2). */
  legend: z.string().min(1),
  /** The Chosen Champion (103.3.a), not counted in `mainDeck`. */
  champion: z.string().min(1),
  mainDeck: z.array(deckListEntrySchema),
  runes: z.array(deckListEntrySchema),
  battlefields: z.array(z.string().min(1)),
  sideboard: z.array(deckListEntrySchema).optional(),
}) satisfies z.ZodType<DeckList>;

export interface DeckList {
  readonly legend: string;
  readonly champion: string;
  readonly mainDeck: readonly DeckListEntry[];
  readonly runes: readonly DeckListEntry[];
  readonly battlefields: readonly string[];
  readonly sideboard?: readonly DeckListEntry[];
}

/** A Main Deck has at least 40 cards, the Chosen Champion included (103.3). */
export const MIN_MAIN_DECK_SIZE = 40;
/** Copies of the same name in the Main Deck, the Chosen Champion included (103.3.b). */
export const MAX_COPIES = 3;
/** Cards in the sideboard, optional (Tournament Rules 403.3). */
export const MAX_SIDEBOARD_SIZE = 10;
/** Signature cards in a deck, regardless of name (103.3.d.1). */
export const MAX_SIGNATURES = 3;

export const DECK_ISSUE_CODES = [
  /** A name that is not in the catalog (a deck is made of cards, 102–103). */
  "unknown-card",
  /** The legend slot holds a card that is not a legend (103.2). */
  "legend-type",
  /** The Chosen Champion is not a champion unit (103.3.a.2, 103.3.d.3). */
  "champion-type",
  /** The Chosen Champion lacks the legend's champion tag (103.3.a.2). */
  "champion-tag",
  /** Fewer than 40 Main Deck cards, the Chosen Champion included (103.3). */
  "main-deck-size",
  /** A Main Deck card that is not a unit, gear or spell, or is a token (103.3). */
  "main-deck-type",
  /**
   * More than 3 copies of a name across the Main Deck, the sideboard and the
   * Chosen Champion (103.3.b, 103.3.b.1; Tournament Rules 403.4).
   */
  "copy-limit",
  /** A card outside the legend's domain identity (103.2.b.1, 103.2.b.3–5, 103.3.c, 103.5.b). */
  "domain-identity",
  /** More than 3 Signature cards (103.3.d, 103.3.d.1). */
  "signature-limit",
  /** A Signature card without the legend's champion tag (103.3.d, 103.3.d.2). */
  "signature-tag",
  /** More than 10 cards in the sideboard (Tournament Rules 403.3). */
  "sideboard-size",
  /** A Rune Deck that is not exactly 12 runes (103.4.a). */
  "rune-deck-size",
  /** A Rune Deck card that is not a rune (103.4.a). */
  "rune-type",
  /** A rune outside the legend's domain identity (103.4.a.1). */
  "rune-domain",
  /** Not the number of battlefields of the mode: 3 in a Duel (103.5.a, 487.4). */
  "battlefield-count",
  /** A battlefield slot holding a card that is not a battlefield (103.5). */
  "battlefield-type",
  /** Two battlefields with the same name (103.5.c). */
  "battlefield-duplicate",
] as const;
export type DeckIssueCode = (typeof DECK_ISSUE_CODES)[number];

export interface DeckIssue {
  readonly code: DeckIssueCode;
  /** English, shown to the player by the deck builder. */
  readonly message: string;
  /** The canonical names involved, when the issue is about specific cards. */
  readonly cards?: readonly string[];
}

export interface ValidateDeckOptions {
  /** Battlefields the mode of play requires (103.5.a); a Duel takes 3 (487.4). */
  readonly battlefields?: number;
}

const MAIN_DECK_TYPES: ReadonlySet<CatalogSummary["type"]> = new Set(["unit", "gear", "spell"]);

const DOMAIN_NAMES: Readonly<Record<Domain, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
};

const domainList = (domains: readonly Domain[]) =>
  domains.length === 0 ? "none" : domains.map((domain) => DOMAIN_NAMES[domain]).join("/");

const normalize = (text: string) => text.trim().toLocaleLowerCase("en-US");

/**
 * The champion tag(s) of a legend (103.3.a.2). A legend can carry other tags
 * (Kennen - Heart of the Tempest is also a Yordle), so the champion tag is the
 * one naming the champion: the legend's name before " - ". Falls back to every
 * tag when none matches.
 */
export function legendChampionTags(legend: Pick<CatalogSummary, "name" | "tags">): string[] {
  const champion = normalize(legend.name.split(" - ")[0] ?? legend.name);
  const named = legend.tags.filter((tag) => normalize(tag) === champion);
  return named.length > 0 ? named : [...legend.tags];
}

/** A card fits a domain identity when all its domains are in it; colorless fits any (103.2.b.3–5). */
const inIdentity = (card: CatalogSummary, identity: ReadonlySet<Domain>) =>
  card.domains.every((domain) => identity.has(domain));

const hasTag = (card: CatalogSummary, tags: readonly string[]) =>
  card.tags.some((tag) => tags.includes(tag));

const sum = (entries: readonly DeckListEntry[]) =>
  entries.reduce((total, entry) => total + entry.count, 0);

/** Distinct names, in first-seen order. */
const distinct = (names: readonly string[]) => [...new Set(names)];

/**
 * Every deck construction rule (103) the list breaks, in `DECK_ISSUE_CODES`
 * order. Each code appears at most once; `cards` lists the names involved.
 * Checks that need the legend (domain identity, champion and signature tags)
 * are skipped when the legend is unknown or is not a legend.
 *
 * The sideboard (Tournament Rules 403.3, 403.4) gets the per-card Main Deck
 * checks (catalog, type, identity, signature tag), holds at most 10 cards and
 * counts toward the copy limit with the Main Deck and the Chosen Champion.
 * Counts are trusted; parse untrusted input with `deckListSchema` first.
 */
export function validateDeck(
  list: DeckList,
  catalog: readonly CatalogSummary[] = getCardCatalog(),
  options: ValidateDeckOptions = {},
): DeckIssue[] {
  const byName = new Map(catalog.map((card) => [card.name, card]));
  const found: Partial<Record<DeckIssueCode, { message: string; cards: string[] }>> = {};
  const report = (code: DeckIssueCode, message: string, cards: readonly string[] = []) => {
    const issue = (found[code] ??= { message, cards: [] });
    for (const name of cards) if (!issue.cards.includes(name)) issue.cards.push(name);
  };

  const sideboard = list.sideboard ?? [];
  const allNames = distinct([
    list.legend,
    list.champion,
    ...list.mainDeck.map((entry) => entry.name),
    ...sideboard.map((entry) => entry.name),
    ...list.runes.map((entry) => entry.name),
    ...list.battlefields,
  ]);
  const unknown = allNames.filter((name) => !byName.has(name));
  // unknown-card: every name must be a card of the catalog (102–103).
  if (unknown.length > 0)
    report("unknown-card", `Cards missing from the catalog: ${unknown.join(", ")}.`, unknown);

  const legendCard = byName.get(list.legend);
  // legend-type: the legend slot takes 1 Champion Legend (103.2).
  if (legendCard !== undefined && legendCard.type !== "legend")
    report("legend-type", `${list.legend} is not a Legend.`, [list.legend]);
  const legend = legendCard?.type === "legend" ? legendCard : undefined;
  const identity = new Set<Domain>(legend?.domains ?? []);
  const championTags = legend === undefined ? [] : legendChampionTags(legend);

  const championCard = byName.get(list.champion);
  if (championCard !== undefined) {
    // champion-type: the Chosen Champion is a champion unit; a signature unit is not one (103.3.a.2, 103.3.d.3).
    if (championCard.type !== "unit" || championCard.supertype !== "champion") {
      report(
        "champion-type",
        `${list.champion} is not a champion unit, so it cannot be the Chosen Champion.`,
        [list.champion],
      );
    } else if (legend !== undefined && !hasTag(championCard, championTags)) {
      // champion-tag: the Chosen Champion has the legend's champion tag (103.3.a.2).
      report(
        "champion-tag",
        `${list.champion} lacks the Legend's champion tag (${championTags.join(", ")}).`,
        [list.champion],
      );
    }
  }

  // main-deck-size: at least 40 cards, the Chosen Champion included (103.3).
  // Mesma conta de `deckCounts().main` (#759): sem Champion escolhido, ele não conta.
  const mainDeckSize = sum(list.mainDeck) + (list.champion === "" ? 0 : 1);
  if (mainDeckSize < MIN_MAIN_DECK_SIZE)
    report(
      "main-deck-size",
      `The Main Deck has ${mainDeckSize} ${mainDeckSize === 1 ? "card" : "cards"} with the Chosen Champion; the minimum is ${MIN_MAIN_DECK_SIZE}.`,
    );

  // copy-limit: up to 3 copies of a name across the Main Deck, the sideboard and
  // the Chosen Champion (103.3.b, 103.3.b.1; Tournament Rules 403.4), except a
  // card whose own text allows any number of copies ("any number of cards named", Spiderling).
  const anyNumber = (name: string) =>
    Object.hasOwn(CARD_SCRIPTS, name) && CARD_SCRIPTS[name]!.anyNumberOfCopies === true;
  const copies = new Map<string, number>([[list.champion, 1]]);
  for (const { name, count } of list.mainDeck) copies.set(name, (copies.get(name) ?? 0) + count);
  for (const { name, count } of sideboard) copies.set(name, (copies.get(name) ?? 0) + count);
  const overLimit = [...copies]
    .filter(([name, count]) => count > MAX_COPIES && !anyNumber(name))
    .map(([name]) => name);
  if (overLimit.length > 0)
    report(
      "copy-limit",
      `More than ${MAX_COPIES} copies (Main Deck, Sideboard and the Chosen Champion count): ${overLimit.join(", ")}.`,
      overLimit,
    );

  const resolve = (entries: readonly DeckListEntry[]) =>
    entries.flatMap(({ name }) => byName.get(name) ?? []);
  // Main deck and sideboard cards: the sideboard swaps into the Main Deck, so
  // its cards follow the per-card rules; the size and count limits read only
  // the Main Deck.
  const deckCards = resolve([...list.mainDeck, ...sideboard]);
  const mainCards = [...(championCard === undefined ? [] : [championCard]), ...deckCards];

  for (const card of deckCards) {
    // main-deck-type: the Main Deck holds units, gear and spells; tokens are not deck cards (103.3).
    if (!MAIN_DECK_TYPES.has(card.type) || card.supertype === "token")
      report(
        "main-deck-type",
        `${card.name} cannot go in the Main Deck (only Units, Gear and Spells).`,
        [card.name],
      );
  }

  if (legend !== undefined) {
    const identityText = domainList(legend.domains);
    // domain-identity: main deck, champion and battlefield cards abide by the legend's domains
    // (103.2.b.1, 103.2.b.3–5, 103.3.c, 103.5.b).
    const battlefieldCards = list.battlefields.flatMap((name) => byName.get(name) ?? []);
    for (const card of [...mainCards, ...battlefieldCards]) {
      if (card.type === "rune" || inIdentity(card, identity)) continue;
      report("domain-identity", `Cards outside the Legend's domain identity (${identityText}).`, [
        card.name,
      ]);
    }

    // rune-domain: runes are of the legend's domain identity (103.4.a.1).
    for (const { name } of list.runes) {
      const card = byName.get(name);
      if (card?.type === "rune" && !inIdentity(card, identity))
        report("rune-domain", `Runes outside the Legend's domain identity (${identityText}).`, [
          name,
        ]);
    }

    // signature-tag: every Signature card has the legend's champion tag (103.3.d, 103.3.d.2).
    for (const card of mainCards) {
      if (card.supertype === "signature" && !hasTag(card, championTags))
        report(
          "signature-tag",
          `Signature cards of another champion (the Legend asks for ${championTags.join(", ")}).`,
          [card.name],
        );
    }
  }

  // signature-limit: at most 3 Signature cards in the deck, regardless of name (103.3.d.1).
  const signatures = list.mainDeck.flatMap(({ name, count }) => {
    const card = byName.get(name);
    return card?.supertype === "signature" ? [{ name, count }] : [];
  });
  const signatureCount = sum(signatures);
  if (signatureCount > MAX_SIGNATURES)
    report(
      "signature-limit",
      `The deck has ${signatureCount} Signature cards; the maximum is ${MAX_SIGNATURES}.`,
      distinct(signatures.map((entry) => entry.name)),
    );

  // sideboard-size: optional, at most 10 cards (Tournament Rules 403.3).
  const sideboardSize = sum(sideboard);
  if (sideboardSize > MAX_SIDEBOARD_SIZE)
    report(
      "sideboard-size",
      `The Sideboard has ${sideboardSize} cards; the maximum is ${MAX_SIDEBOARD_SIZE}.`,
    );

  // rune-deck-size: exactly 12 runes (103.4.a).
  const runeCount = sum(list.runes);
  if (runeCount !== RUNE_DECK_SIZE)
    report(
      "rune-deck-size",
      `The Rune Deck has ${runeCount} ${runeCount === 1 ? "rune" : "runes"}; it needs exactly ${RUNE_DECK_SIZE}.`,
    );
  // rune-type: the Rune Deck holds Rune cards (103.4.a).
  for (const { name } of list.runes) {
    const card = byName.get(name);
    if (card !== undefined && card.type !== "rune")
      report("rune-type", `${name} is not a Rune, so it cannot go in the Rune Deck.`, [name]);
  }

  // battlefield-count: the mode of play sets the number; a Duel takes 3 (103.5.a, 487.4).
  const battlefieldCount = options.battlefields ?? DUEL_BATTLEFIELDS_PER_PLAYER;
  if (list.battlefields.length !== battlefieldCount)
    report(
      "battlefield-count",
      `The deck has ${list.battlefields.length} ${list.battlefields.length === 1 ? "Battlefield" : "Battlefields"}; the mode asks for ${battlefieldCount}.`,
    );
  // battlefield-type: battlefield slots hold Battlefield cards (103.5).
  for (const name of list.battlefields) {
    const card = byName.get(name);
    if (card !== undefined && card.type !== "battlefield")
      report("battlefield-type", `${name} is not a Battlefield.`, [name]);
  }
  // battlefield-duplicate: no two battlefields with the same name (103.5.c).
  const repeated = distinct(list.battlefields.filter((name, i, all) => all.indexOf(name) !== i));
  if (repeated.length > 0)
    report("battlefield-duplicate", `Repeated Battlefields: ${repeated.join(", ")}.`, repeated);

  return DECK_ISSUE_CODES.flatMap((code) => {
    const issue = found[code];
    if (issue === undefined) return [];
    return [issue.cards.length > 0 ? { code, ...issue } : { code, message: issue.message }];
  });
}

/** Whether the list follows every deck construction rule (103) under the bundled catalog. */
export function isLegal(
  list: DeckList,
  catalog: readonly CatalogSummary[] = getCardCatalog(),
  options: ValidateDeckOptions = {},
): boolean {
  return validateDeck(list, catalog, options).length === 0;
}
