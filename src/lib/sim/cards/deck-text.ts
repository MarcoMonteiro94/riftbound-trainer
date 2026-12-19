/**
 * Lista de deck em texto (F6, #136): `formatDeckText` escreve uma `DeckList` e
 * `parseDeckText` lê o que as pessoas colam, de forma tolerante. Puro: só lê o
 * catálogo que recebe; nunca lança por causa do texto (linhas que não se
 * reconhecem viram `warnings`). Não valida legalidade: é `validateDeck`.
 *
 * Formatos de saída (as linhas são `<count> <canonical name>`):
 *
 *     Legend:
 *     1 Annie - Dark Child
 *
 *     Champion:
 *     1 Annie - Fiery
 *
 *     Main Deck:
 *     1 Annie - Fiery
 *     3 Incinerate
 *
 *     Runes:
 *     6 Fury Rune
 *
 *     Battlefields:
 *     1 Aspirant's Climb
 *
 * `formatPiltoverArchiveText` escreve o mesmo conteúdo no formato do Piltover
 * Archive (`Legend:`, `Champion:`, `MainDeck:`, `Battlefields:`, `Runes:`), e
 * `parseDeckText` lê os dois formatos no mesmo campo, sem precisar escolher.
 *
 * O Chosen Champion fica fora de `mainDeck` (como em `DeckList`): "Champion:" é
 * a carta escolhida e "Main Deck:" são as demais cópias.
 *
 * Entrada aceita: com ou sem seções (`Legend`, `Champion`, `Main Deck`/`Deck`,
 * `Runes`/`Rune Deck`/`Rune Pool`, `Battlefields`, `Sideboard`, com `:` e, opcional, uma
 * contagem entre parênteses); sem seção, o tipo da carta decide o lugar e o
 * Chosen Champion é inferido (ver `inferChampion`). Linhas `3 Nome`, `3x Nome`,
 * `Nome x3`, `Nome`; códigos `OGN-202` ou `ogn-202-298` (`riftbound_id`) sozinhos
 * ou entre parênteses/colchetes; sufixos de impressão como "(Alternate Art)";
 * maiúsculas, espaços, travessões, vírgulas (o Piltover Archive escreve
 * `Evelynn, Agony's Embrace` onde o catálogo usa ` - `) e aspas tipográficas são
 * normalizados; linhas em branco e comentários (`#`, no início ou depois de espaço).
 */

import { legendChampionTags, type DeckList, type DeckListEntry } from "./deck-list";
import type { CatalogCard } from "./catalog-schema";
import { getCardCatalog } from "./catalog";

export interface DeckTextWarning {
  /** Linha (a partir de 1) do texto original; null quando é sobre a lista toda. */
  readonly line: number | null;
  /** O texto da linha, sem comentário, quando o aviso é sobre uma linha. */
  readonly text?: string;
  /** Por que a linha não virou carta: nome fora do catálogo ou código/nome que casa com várias (#734). */
  readonly reason?: "unknown" | "ambiguous";
  /** Inglês, mostrado ao jogador. */
  readonly message: string;
}

export interface ParsedDeckText {
  readonly list: DeckList;
  readonly warnings: readonly DeckTextWarning[];
}

/** Mais cópias numa linha que isso é lixo (o maior limite de uma lista são 12 runas). */
const MAX_LINE_COUNT = 99;

type Section = "legend" | "champion" | "mainDeck" | "runes" | "battlefields" | "sideboard";

const SECTION_ALIASES: Readonly<Record<string, Section>> = {
  legend: "legend",
  "champion legend": "legend",
  champion: "champion",
  "chosen champion": "champion",
  "main deck": "mainDeck",
  maindeck: "mainDeck",
  main: "mainDeck",
  deck: "mainDeck",
  runes: "runes",
  rune: "runes",
  "rune deck": "runes",
  runedeck: "runes",
  "rune pool": "runes",
  runepool: "runes",
  "side board": "sideboard",
  sideboard: "sideboard",
  battlefields: "battlefields",
  battlefield: "battlefields",
  side: "sideboard",
};

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

const entryLines = (entries: readonly DeckListEntry[]) =>
  entries.map(({ name, count }) => `${count} ${name}`);

/** A lista em texto, na ordem da lista; `parseDeckText` devolve a mesma lista. */
export function formatDeckText(list: DeckList): string {
  const blocks: string[][] = [
    ["Legend:", ...(list.legend === "" ? [] : [`1 ${list.legend}`])],
    ["Champion:", ...(list.champion === "" ? [] : [`1 ${list.champion}`])],
    ["Main Deck:", ...entryLines(list.mainDeck)],
    ["Runes:", ...entryLines(list.runes)],
    ["Battlefields:", ...list.battlefields.map((name) => `1 ${name}`)],
  ];
  if (list.sideboard !== undefined && list.sideboard.length > 0)
    blocks.push(["Sideboard:", ...entryLines(list.sideboard)]);
  return `${blocks.map((block) => block.join("\n")).join("\n\n")}\n`;
}

/** A mesma lista no formato do Piltover Archive; `parseDeckText` devolve a lista igual. */
export function formatPiltoverArchiveText(list: DeckList): string {
  const blocks: string[][] = [
    ["Legend:", ...(list.legend === "" ? [] : [`1 ${list.legend}`])],
    ["Champion:", ...(list.champion === "" ? [] : [`1 ${list.champion}`])],
    ["MainDeck:", ...entryLines(list.mainDeck)],
    ["Battlefields:", ...list.battlefields.map((name) => `1 ${name}`)],
    ["Runes:", ...entryLines(list.runes)],
  ];
  if (list.sideboard !== undefined && list.sideboard.length > 0)
    blocks.push(["Sideboard:", ...entryLines(list.sideboard)]);
  return `${blocks.map((block) => block.join("\n")).join("\n\n")}\n`;
}

// ---------------------------------------------------------------------------
// Índice do catálogo
// ---------------------------------------------------------------------------

/** Minúsculas, espaços colapsados, travessões e aspas tipográficas simples. */
const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");

/** Chave de nome: `Evelynn, Agony's Embrace` e `Evelynn - Agony's Embrace` são a mesma. */
const nameKey = (text: string) => normalize(text).replace(/\s*,\s*/g, " - ");

interface CatalogIndex {
  readonly byName: ReadonlyMap<string, CatalogCard>;
  /** Chaves normalizadas, para sugerir nomes parecidos em linhas desconhecidas. */
  readonly keys: readonly { readonly key: string; readonly card: CatalogCard }[];
  /** `ogn-202` e `ogn-202-298` → cartas; mais de uma = código ambíguo (promos). */
  readonly byCode: ReadonlyMap<string, readonly CatalogCard[]>;
}

const indexes = new WeakMap<readonly CatalogCard[], CatalogIndex>();

function indexOf(catalog: readonly CatalogCard[]): CatalogIndex {
  const cached = indexes.get(catalog);
  if (cached !== undefined) return cached;
  const byName = new Map<string, CatalogCard>();
  const keys: { key: string; card: CatalogCard }[] = [];
  const byCode = new Map<string, CatalogCard[]>();
  const addCode = (code: string, card: CatalogCard) => {
    const cards = byCode.get(code) ?? [];
    if (!cards.includes(card)) cards.push(card);
    byCode.set(code, cards);
  };
  for (const card of catalog) {
    const key = nameKey(card.name);
    if (!byName.has(key)) keys.push({ key, card });
    byName.set(key, card);
    for (const { riftbound_id: id } of card.prints) {
      const code = normalize(id);
      addCode(code, card);
      addCode(code.split("-").slice(0, 2).join("-"), card);
    }
  }
  const index = { byName, keys, byCode };
  indexes.set(catalog, index);
  return index;
}

// O número da coleção pode começar com letra em runas e tokens recentes (#886):
// `rad-r01`, `sfd-r05`, `unl-r05c`, `rad-t01`; o resto (`ogn-202-298`) segue igual.
const CODE_PATTERN = /^[a-z]{2,5}-(?:\d{1,4}|[a-z]{1,2}\d{1,4})[a-z*]?(?:-\d{1,4})?$/;

type Resolution =
  | { readonly kind: "card"; readonly card: CatalogCard }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "unknown" };

/** Nome canônico, código, ou nome/código com sufixos de impressão. */
function resolve(text: string, index: CatalogIndex): Resolution {
  const byCode = (code: string): Resolution | undefined => {
    const cards = index.byCode.get(code);
    if (cards === undefined) return undefined;
    return cards.length === 1 ? { kind: "card", card: cards[0]! } : { kind: "ambiguous" };
  };
  const attempt = (candidate: string): Resolution | undefined => {
    const name = nameKey(candidate);
    if (name === "") return undefined;
    const card = index.byName.get(name);
    if (card !== undefined) return { kind: "card", card };
    const code = normalize(candidate);
    return CODE_PATTERN.test(code) ? byCode(code) : undefined;
  };

  const direct = attempt(text);
  if (direct !== undefined) return direct;

  // Sufixos entre () ou []: "Incinerate (Alternate Art)", "Incinerate [OGN-202]".
  const groups = [...text.matchAll(/[([]([^)\]]*)[)\]]/g)].map((match) => match[1]!);
  const stripped = text
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const named = attempt(stripped);
  if (named !== undefined) return named;
  // Sem nome (ou nome desconhecido): um código no sufixo ou "OGN-202 Incinerate".
  for (const group of groups) {
    const found = attempt(group);
    if (found !== undefined && stripped === "") return found;
  }
  const [first, ...rest] = stripped.split(" ");
  if (first !== undefined && rest.length > 0 && CODE_PATTERN.test(normalize(first))) {
    const restCard = attempt(rest.join(" "));
    if (restCard?.kind === "card") return restCard;
  }
  return { kind: "unknown" };
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

/** Distância de Levenshtein, parando quando passa de `limit`. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length]!;
}

/** O nome sem contagem nem sufixo de impressão, para procurar um parecido. */
function cleanName(source: string): string {
  const candidates = countCandidates(source).filter(([, name]) => name !== source);
  const raw = candidates.length > 0 ? candidates[0]![1] : source;
  return raw
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** O nome do catálogo mais parecido com o texto, se houver um perto o bastante. */
function suggestName(source: string, index: CatalogIndex): string | undefined {
  const key = nameKey(cleanName(source));
  if (key === "") return undefined;
  const limit = Math.min(4, Math.max(2, Math.floor(key.length / 4)));
  let best: { card: CatalogCard; distance: number } | undefined;
  for (const { key: candidate, card } of index.keys) {
    if (Math.abs(candidate.length - key.length) > limit) continue;
    const distance = editDistance(key, candidate, limit);
    if (distance <= limit && (best === undefined || distance < best.distance))
      best = { card, distance };
  }
  return best?.card.name;
}

/** `[count, nome]` possíveis para uma linha, da leitura mais para a menos específica. */
function countCandidates(line: string): [number, string][] {
  const found: [number, string][] = [];
  const leading = /^(\d+)\s*[x×]?\s+(.+)$/i.exec(line);
  if (leading !== null) found.push([Number(leading[1]), leading[2]!]);
  const trailing = /^(.+?)\s+[x×]\s*(\d+)$/i.exec(line);
  if (trailing !== null) found.push([Number(trailing[2]), trailing[1]!]);
  found.push([1, line]);
  return found;
}

const stripComment = (line: string) => line.replace(/(^|\s)#.*$/, "").trim();

/** O cabeçalho de seção da linha (e o resto dela, se vier junto), se for um. */
function readHeader(line: string): { section: Section; rest: string } | undefined {
  // Sem ":" (alguns sites escrevem só "Rune Pool" ou "Rune Pool (12)"): só vale quando a linha
  // inteira é um cabeçalho conhecido, para não roubar nome de carta.
  const match = /^([^:]+):\s*(.*)$/.exec(line) ?? /^([^:]+)()$/.exec(line);
  if (match === null) return undefined;
  const name = normalize(match[1]!.replace(/\s*\(\s*\d+\s*\)\s*$/, "")).replace(/[_]+/g, " ");
  const section = SECTION_ALIASES[name];
  return section === undefined ? undefined : { section, rest: match[2]!.trim() };
}

function inferSection(card: CatalogCard): Section {
  switch (card.type) {
    case "legend":
      return "legend";
    case "rune":
      return "runes";
    case "battlefield":
      return "battlefields";
    default:
      return "mainDeck";
  }
}

/** Soma `count` à entrada de `name` (ou cria no fim): a ordem é a da primeira aparição. */
function addEntry(entries: DeckListEntry[], name: string, count: number) {
  const at = entries.findIndex((entry) => entry.name === name);
  if (at < 0) entries.push({ name, count });
  else entries[at] = { name, count: entries[at]!.count + count };
}

/**
 * O Chosen Champion de uma lista sem seção "Champion:": as cartas champion do
 * Main Deck com a tag do Legend (103.3.a.2); vale a primeira na ordem do texto.
 * Uma cópia dela sai do Main Deck, porque `DeckList.mainDeck` não conta o
 * Chosen Champion. Mais de uma candidata gera um aviso.
 */
function inferChampion(
  mainDeck: DeckListEntry[],
  legend: CatalogCard | undefined,
  index: CatalogIndex,
  warnings: DeckTextWarning[],
): string {
  const tags = legend === undefined ? undefined : legendChampionTags(legend);
  const candidates = mainDeck.filter(({ name }) => {
    const card = index.byName.get(nameKey(name));
    return (
      card !== undefined &&
      card.type === "unit" &&
      card.supertype === "champion" &&
      (tags === undefined || card.tags.some((tag) => tags.includes(tag)))
    );
  });
  const chosen = candidates[0];
  if (chosen === undefined) return "";
  if (candidates.length > 1)
    warnings.push({
      line: null,
      message: `No "Champion:" section: ${chosen.name} was taken as the Chosen Champion (first of ${candidates.map(({ name }) => name).join(", ")}).`,
    });
  const at = mainDeck.indexOf(chosen);
  if (chosen.count > 1) mainDeck[at] = { name: chosen.name, count: chosen.count - 1 };
  else mainDeck.splice(at, 1);
  return chosen.name;
}

/**
 * Lê uma lista em texto contra o catálogo. Nunca lança: o que não se reconhece
 * vira aviso com o número da linha, e o resto da lista é lido.
 */
export function parseDeckText(
  text: string,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): ParsedDeckText {
  const index = indexOf(catalog);
  const warnings: DeckTextWarning[] = [];
  const mainDeck: DeckListEntry[] = [];
  const runes: DeckListEntry[] = [];
  const sideboard: DeckListEntry[] = [];
  const battlefields: string[] = [];
  let legend = "";
  let champion = "";
  let sawChampionSection = false;
  let section: Section | undefined;

  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const warn = (line: number, source: string, message: string, reason?: "unknown" | "ambiguous") =>
    warnings.push({
      line,
      text: source,
      ...(reason === undefined ? {} : { reason }),
      message: `Line ${line}: ${message}`,
    });

  const isCardName = (source: string, idx: CatalogIndex) => resolve(source, idx).kind === "card";

  const readEntry = (lineNumber: number, source: string) => {
    let resolution: Resolution = { kind: "unknown" };
    let count = 1;
    for (const [candidateCount, name] of countCandidates(source)) {
      const found = resolve(name, index);
      if (found.kind === "card") {
        resolution = found;
        count = candidateCount;
        break;
      }
      if (found.kind === "ambiguous" && resolution.kind === "unknown") resolution = found;
    }
    if (resolution.kind === "ambiguous") {
      warn(
        lineNumber,
        source,
        `"${source}" matches more than one card; write the card name instead.`,
        "ambiguous",
      );
      return;
    }
    if (resolution.kind === "unknown") {
      const suggestion = suggestName(source, index);
      const hint = suggestion === undefined ? "" : ` Did you mean "${suggestion}"?`;
      warn(lineNumber, source, `"${source}" is not a card in the catalog.${hint}`, "unknown");
      return;
    }
    if (count < 1 || count > MAX_LINE_COUNT) {
      warn(
        lineNumber,
        source,
        `"${source}" has a count outside 1–${MAX_LINE_COUNT}; the line was skipped.`,
      );
      return;
    }
    const { card } = resolution;
    const slot = section ?? inferSection(card);
    switch (slot) {
      case "legend":
        if (legend === "") legend = card.name;
        else warn(lineNumber, source, `A second Legend (${card.name}) was ignored.`);
        break;
      case "champion":
        sawChampionSection = true;
        if (champion === "") {
          champion = card.name;
          // Cópias além da primeira são do Main Deck, não do Chosen Champion.
          if (count > 1) {
            addEntry(mainDeck, card.name, count - 1);
            warn(
              lineNumber,
              source,
              `Only 1 copy is the Chosen Champion; the other ${count - 1} went to the Main Deck.`,
            );
          }
        } else warn(lineNumber, source, `A second Chosen Champion (${card.name}) was ignored.`);
        break;
      case "mainDeck":
        addEntry(mainDeck, card.name, count);
        break;
      case "runes":
        addEntry(runes, card.name, count);
        break;
      case "sideboard":
        addEntry(sideboard, card.name, count);
        break;
      case "battlefields":
        for (let copy = 0; copy < count; copy += 1) battlefields.push(card.name);
        break;
    }
  };

  lines.forEach((raw, at) => {
    const lineNumber = at + 1;
    const line = stripComment(raw);
    if (line === "") return;
    const header = readHeader(line);
    if (header !== undefined && (header.rest !== "" || !isCardName(line, index))) {
      section = header.section;
      if (header.section === "champion") sawChampionSection = true;
      if (header.rest !== "") readEntry(lineNumber, header.rest);
      return;
    }
    readEntry(lineNumber, line);
  });

  if (legend === "")
    warnings.push({ line: null, message: "No Legend found: the list needs a Legend." });
  if (champion === "" && !sawChampionSection) {
    const legendCard = legend === "" ? undefined : index.byName.get(nameKey(legend));
    champion = inferChampion(mainDeck, legendCard, index, warnings);
  }
  if (champion === "")
    warnings.push({
      line: null,
      message: "No Chosen Champion found: the list needs a champion unit of the Legend.",
    });

  const list: DeckList = {
    legend,
    champion,
    mainDeck,
    runes,
    battlefields,
    ...(sideboard.length > 0 ? { sideboard } : {}),
  };
  return { list, warnings };
}
