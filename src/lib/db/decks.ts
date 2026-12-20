/**
 * Repositório de decks: CRUD sobre `decks` + `deck_cards`, convertendo entre
 * linhas e `DeckList` (103). Recebe o `db` como argumento (não importa
 * `./index`), então roda em teste contra qualquer Postgres; só o servidor
 * chama com o `createDb()` real.
 *
 * Não valida regras de construção: quem salva calcula `isLegal` com
 * `validateDeck` e passa pronto (deck ilegal vale como rascunho).
 *
 * Ordem: o schema não guarda posição, então a leitura devolve as entradas
 * ordenadas por nome. Nomes repetidos na entrada somam as cópias.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { DeckList, DeckListEntry } from "@/lib/sim/cards/deck-list";
import type { CardArtMap } from "@/lib/sim/cards/printing-art";
import { deckCardArts, deckCards, decks, type DeckSlot } from "./schema";

/** `PostgresJsDatabase` com ou sem o schema tipado (o teste usa sem). */
export type DecksDb = PostgresJsDatabase<Record<string, unknown>>;

export interface DeckInput {
  readonly name: string;
  readonly list: DeckList;
  /** Resultado de `validateDeck(list).length === 0`, calculado por quem salva. */
  readonly isLegal: boolean;
  /** Alt art validada por `validateCardArts` (nome → riftbound_id). */
  readonly cardArts?: CardArtMap;
}

/**
 * Dono do deck (#1003): id do usuário validado no servidor, ou `null` para o
 * modo guest/global (decks com `owner_id is null`).
 */
export type DeckOwnerId = string | null;

const ownerScope = (ownerId: DeckOwnerId) =>
  ownerId === null ? isNull(decks.ownerId) : eq(decks.ownerId, ownerId);

export interface DeckSummary {
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly format: string;
  readonly isLegal: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SavedDeck extends DeckSummary {
  readonly list: DeckList;
  /** Alt art cosmética do deck; vazio/ausente quando todas as cartas usam a impressão principal. */
  readonly cardArts?: CardArtMap;
}

type CardRow = typeof deckCards.$inferInsert;

function addCount(
  rows: Map<string, CardRow>,
  deckId: string,
  slot: DeckSlot,
  name: string,
  n: number,
) {
  const key = `${slot}\u0000${name}`;
  const row = rows.get(key);
  if (row) row.count += n;
  else rows.set(key, { deckId, cardName: name, slot, count: n });
}

/** `DeckList` → linhas de `deck_cards` (o campeão e a legend ficam em `decks`). */
export function listToRows(deckId: string, list: DeckList): CardRow[] {
  const rows = new Map<string, CardRow>();
  const entries = (slot: DeckSlot, items: readonly DeckListEntry[] | undefined) => {
    for (const { name, count } of items ?? []) addCount(rows, deckId, slot, name, count);
  };
  entries("main", list.mainDeck);
  entries("rune", list.runes);
  entries("sideboard", list.sideboard);
  for (const name of list.battlefields) addCount(rows, deckId, "battlefield", name, 1);
  return [...rows.values()];
}

/** Linhas de `deck_cards` → `DeckList`, entradas ordenadas por nome. */
export function rowsToList(
  deck: Pick<typeof decks.$inferSelect, "legend" | "champion">,
  rows: readonly Pick<CardRow, "cardName" | "slot" | "count">[],
): DeckList {
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  const slot = (s: DeckSlot) =>
    rows
      .filter((row) => row.slot === s)
      .map((row) => ({ name: row.cardName, count: row.count }))
      .sort(byName);
  const sideboard = slot("sideboard");
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: slot("main"),
    runes: slot("rune"),
    battlefields: slot("battlefield").flatMap(({ name, count }) => Array<string>(count).fill(name)),
    ...(sideboard.length > 0 ? { sideboard } : {}),
  };
}

/** Linhas de `deck_card_arts` para o mapa de alt art do deck. */
export function listToArtRows(deckId: string, cardArts: CardArtMap | undefined) {
  return Object.entries(cardArts ?? {}).map(([cardName, printId]) => ({
    deckId,
    cardName,
    printId,
  }));
}

/** Agrupa as linhas de `deck_card_arts` por deck. */
async function readCardArts(
  db: DecksDb,
  deckIds: readonly string[],
): Promise<Map<string, Record<string, string>>> {
  const byDeck = new Map<string, Record<string, string>>();
  if (deckIds.length === 0) return byDeck;
  const rows = await db.select().from(deckCardArts).where(inArray(deckCardArts.deckId, deckIds));
  for (const row of rows) {
    const map = byDeck.get(row.deckId) ?? {};
    map[row.cardName] = row.printId;
    byDeck.set(row.deckId, map);
  }
  return byDeck;
}

const toSummary = (row: typeof decks.$inferSelect): DeckSummary => ({
  id: row.id,
  name: row.name,
  legend: row.legend,
  champion: row.champion,
  format: row.format,
  isLegal: row.isLegal,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/** Decks do dono (ou globais do guest), do mais recente para o mais antigo. */
export async function listDecks(db: DecksDb, ownerId: DeckOwnerId = null): Promise<DeckSummary[]> {
  const rows = await db
    .select()
    .from(decks)
    .where(ownerScope(ownerId))
    .orderBy(desc(decks.updatedAt), asc(decks.id));
  return rows.map(toSummary);
}

/** Lê as listas e seus metadados no mesmo snapshot do banco, só do dono. */
export async function listSavedDecks(
  db: DecksDb,
  ownerId: DeckOwnerId = null,
): Promise<SavedDeck[]> {
  const rows = await db
    .select({ deck: decks, card: deckCards })
    .from(decks)
    .leftJoin(deckCards, eq(deckCards.deckId, decks.id))
    .where(ownerScope(ownerId))
    .orderBy(desc(decks.updatedAt), asc(decks.id));
  const grouped = new Map<string, { deck: typeof decks.$inferSelect; cards: CardRow[] }>();
  for (const { deck, card } of rows) {
    const group = grouped.get(deck.id) ?? { deck, cards: [] };
    if (card) group.cards.push(card);
    grouped.set(deck.id, group);
  }
  const arts = await readCardArts(db, [...grouped.keys()]);
  return [...grouped.values()].map(({ deck, cards }) => ({
    ...toSummary(deck),
    list: rowsToList(deck, cards),
    cardArts: arts.get(deck.id) ?? {},
  }));
}

/** O deck do dono com a sua `DeckList`, ou `null` se não existe ou é de outro. */
export async function getDeck(
  db: DecksDb,
  id: string,
  ownerId: DeckOwnerId = null,
): Promise<SavedDeck | null> {
  const [deck] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, id), ownerScope(ownerId)));
  if (!deck) return null;
  const rows = await db.select().from(deckCards).where(eq(deckCards.deckId, deck.id));
  const arts = await readCardArts(db, [deck.id]);
  return { ...toSummary(deck), list: rowsToList(deck, rows), cardArts: arts.get(deck.id) ?? {} };
}

/** Grava o deck e as cartas numa transação; devolve o deck salvo. */
export async function createDeck(
  db: DecksDb,
  input: DeckInput,
  ownerId: DeckOwnerId = null,
): Promise<SavedDeck> {
  const id = await db.transaction(async (tx) => {
    const [deck] = await tx
      .insert(decks)
      .values({
        ownerId,
        name: input.name,
        legend: input.list.legend,
        champion: input.list.champion,
        isLegal: input.isLegal,
      })
      .returning({ id: decks.id });
    const rows = listToRows(deck!.id, input.list);
    if (rows.length > 0) await tx.insert(deckCards).values(rows);
    const artRows = listToArtRows(deck!.id, input.cardArts);
    if (artRows.length > 0) await tx.insert(deckCardArts).values(artRows);
    return deck!.id;
  });
  return (await getDeck(db, id, ownerId))!;
}

/**
 * Troca nome, legend, campeão e todas as cartas numa transação: se qualquer
 * passo falha, o deck fica como estava. `null` se o id não existe.
 */
export async function updateDeck(
  db: DecksDb,
  id: string,
  input: DeckInput,
  ownerId: DeckOwnerId = null,
): Promise<SavedDeck | null> {
  const found = await db.transaction(async (tx) => {
    const updated = await tx
      .update(decks)
      .set({
        name: input.name,
        legend: input.list.legend,
        champion: input.list.champion,
        isLegal: input.isLegal,
        updatedAt: sql`now()`,
      })
      .where(and(eq(decks.id, id), ownerScope(ownerId)))
      .returning({ id: decks.id });
    if (updated.length === 0) return false;
    await tx.delete(deckCards).where(eq(deckCards.deckId, id));
    const rows = listToRows(id, input.list);
    if (rows.length > 0) await tx.insert(deckCards).values(rows);
    await tx.delete(deckCardArts).where(eq(deckCardArts.deckId, id));
    const artRows = listToArtRows(id, input.cardArts);
    if (artRows.length > 0) await tx.insert(deckCardArts).values(artRows);
    return true;
  });
  return found ? getDeck(db, id, ownerId) : null;
}

/** Apaga o deck do dono (cartas por cascade); `false` se não existe ou é de outro. */
export async function deleteDeck(
  db: DecksDb,
  id: string,
  ownerId: DeckOwnerId = null,
): Promise<boolean> {
  const deleted = await db
    .delete(decks)
    .where(and(eq(decks.id, id), ownerScope(ownerId)))
    .returning({ id: decks.id });
  return deleted.length > 0;
}
