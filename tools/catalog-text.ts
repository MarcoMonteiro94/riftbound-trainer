/**
 * Text, name and keyword normalization shared by the catalog importer and its
 * tests (no network, no files).
 *
 * The source (RiftHunt) gives plain rules text with `:rb_*:` symbol shortcodes
 * and `[Keyword]` tokens, one entry per printed line. The importer stores that
 * in the catalog's shape: one array entry per line, keywords printed at the
 * start of a line parsed into `PrintedKeyword`s.
 */

import { PRINTED_KEYWORDS, type PrintedKeyword } from "@/lib/sim/cards/catalog-schema";
import type { CardType, Domain } from "@/lib/sim/engine";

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
 * The rules text, one entry per printed line. Plain text from the source is
 * split on newlines; HTML breaks and list items are handled too, so a fixture
 * with rich text goes through the same parser.
 */
export function parseRulesText(text: string | null | undefined): string[] {
  if (text === null || text === undefined) return [];
  const plain = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(plain)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "" && line !== "[NO TEXT]" && line !== "•");
}

const BANISH_AND_REPLAY = /:\s*Banish me, then play me\b/;

const KEYWORD_NAMES = Object.keys(PRINTED_KEYWORDS).sort((a, b) => b.length - a.length);
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A keyword printed without brackets at the start of a line ("Equip :rb_...", "Hidden (...)"). */
const BARE_KEYWORD = new RegExp(
  `^(${KEYWORD_NAMES.map(escapeRegExp).join("|")})(?:\\s+(\\d+))?(?=\\s*(?:$|[(—:,]|\\[))`,
);
/**
 * "[Empower] costs of your units here cost ... less." is a modifier that names
 * the Empower cost, not the keyword printed on the card: a bracketed keyword
 * followed by a lowercase noun phrase (other than an article, as in "[Show Off]
 * a card") is a reference.
 */
const REFERRING_TO_KEYWORD = /^\s+(?!a\b|an\b|the\b)[a-z]/;

/**
 * The keywords printed at the start of a line: "[Assault 2] (+2 ...)" gives
 * Assault 2, "[Deathknell][>] Draw 1." gives Deathknell, "[Level 6][>] ..."
 * gives Level 6. Some older cards print the keyword without brackets
 * ("Equip :rb_...: (...)", "Hidden (...)", "Ganking (...)"); those count too.
 * Not printed keywords:
 * - bracketed words inside a sentence ("deal damage equal to my [Assault]",
 *   "Your Sand Soldiers have [Weaponmaster]");
 * - a bracketed keyword modifying a lowercase noun phrase ("[Empower] costs
 *   of your units here ...");
 * - list items (a choice of keywords to grant);
 * - "[Action][>]" / "[Reaction][>]", which give one ability its timing, not
 *   the card (only "[Reaction]" alone is the card's timing, 813). The one exception
 *   is Ekko - Revolutionary's "[Action][>] ...: Banish me, then play me ...", which
 *   keeps the Action keyword it had before the RiftHunt snapshot (#585).
 */
export function parsePrintedKeywords(rulesText: readonly string[]): PrintedKeyword[] {
  const found: PrintedKeyword[] = [];
  const seen = new Set<string>();
  const record = (keyword: PrintedKeyword) => {
    const key = JSON.stringify(keyword);
    if (!seen.has(key)) {
      seen.add(key);
      found.push(keyword);
    }
  };
  for (const line of rulesText) {
    let rest = line;
    for (;;) {
      const match = /^\[([^\]]+)\](\[>\])?(?:,\s*|\s+)?/.exec(rest);
      if (match === null) {
        const bare = BARE_KEYWORD.exec(rest);
        if (bare === null) break;
        const [, name = "", value] = bare;
        record(value === undefined ? { name } : { name, value: Number.parseInt(value, 10) });
        break;
      }
      const [whole, token = "", arrow] = match;
      const parsed = /^(.+?)(?:\s+(\d+))?$/.exec(token.trim());
      const [, name = "", value] = parsed ?? [];
      if (!Object.hasOwn(PRINTED_KEYWORDS, name)) break;
      if (REFERRING_TO_KEYWORD.test(rest.slice(rest.indexOf("]") + 1))) break;
      const timesAnAbility =
        (name === "Action" || name === "Reaction") &&
        arrow !== undefined &&
        !BANISH_AND_REPLAY.test(rest);
      if (!timesAnAbility) {
        record(value === undefined ? { name } : { name, value: Number.parseInt(value, 10) });
      }
      if (arrow !== undefined) break;
      rest = rest.slice(whole.length);
    }
  }
  return found;
}

/** Printing suffixes a source name may carry; a token's "(271)" collector number too. */
const PRINT_SUFFIX =
  /\s*\((?:Signature|Alternate Art|Overnumbered|Metal|Ultimate|Launch Exclusive|GG EZ|Starter|\d+)\)/g;

/**
 * The name shared by every printing of a card:
 * - "Jinx - Rebel (Alternate Art)" → "Jinx - Rebel";
 * - "Recruit (271) // Buff" → "Recruit // Buff";
 * - "Jinx, Demolitionist" (the VEN/RiftHunt style) → "Jinx - Demolitionist"
 *   also for Legends printed as "Name, Title", so reprints are one name;
 * - "Yordle, Kennen - Heart of the Tempest" (a tag glued to the name) → "Kennen - Heart of the Tempest".
 */
export function canonicalName(
  name: string,
  supertype: string | null = null,
  type: CardType | null = null,
): string {
  const bare = name
    .replace(PRINT_SUFFIX, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^,-]+, (?=[^,]+ - )/, "");
  const superKind = supertype?.toLowerCase();
  if ((superKind === "champion" || type === "legend") && !bare.includes(" - ")) {
    return bare.replace(", ", " - ");
  }
  return bare;
}

/** Domains of the source (`Fury`, `Colorless`…) in the catalog's lowercase shape. */
export function catalogDomains(domains: readonly string[]): Domain[] {
  const out: Domain[] = [];
  for (const domain of domains) {
    const lower = domain.toLowerCase();
    if (lower === "colorless") continue;
    if (["fury", "calm", "mind", "body", "chaos", "order"].includes(lower)) {
      out.push(lower as Domain);
    }
  }
  return out;
}
