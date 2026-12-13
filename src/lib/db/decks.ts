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
import { asc, desc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { DeckList, DeckListEntry } from "@/lib/sim/cards/deck-list";
import { deckCards, decks, type DeckSlot } from "./schema";

/** `PostgresJsDatabase` com ou sem o schema tipado (o teste usa sem). */
export type DecksDb = PostgresJsDatabase<Record<string, unknown>>;

export interface DeckInput {
  readonly name: string;
  readonly list: DeckList;
  /** Resultado de `validateDeck(list).length === 0`, calculado por quem salva. */
  readonly isLegal: boolean;
}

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

/** Decks do mais recente para o mais antigo (`updated_at`). */
export async function listDecks(db: DecksDb): Promise<DeckSummary[]> {
  const rows = await db.select().from(decks).orderBy(desc(decks.updatedAt), asc(decks.id));
  return rows.map(toSummary);
}

/** Lê as listas e seus metadados no mesmo snapshot do banco. */
export async function listSavedDecks(db: DecksDb): Promise<SavedDeck[]> {
  const rows = await db
    .select({ deck: decks, card: deckCards })
    .from(decks)
    .leftJoin(deckCards, eq(deckCards.deckId, decks.id))
    .orderBy(desc(decks.updatedAt), asc(decks.id));
  const grouped = new Map<string, { deck: typeof decks.$inferSelect; cards: CardRow[] }>();
  for (const { deck, card } of rows) {
    const group = grouped.get(deck.id) ?? { deck, cards: [] };
    if (card) group.cards.push(card);
    grouped.set(deck.id, group);
  }
  return [...grouped.values()].map(({ deck, cards }) => ({
    ...toSummary(deck),
    list: rowsToList(deck, cards),
  }));
}

/** O deck com a sua `DeckList`, ou `null` se o id não existe. */
export async function getDeck(db: DecksDb, id: string): Promise<SavedDeck | null> {
  const [deck] = await db.select().from(decks).where(eq(decks.id, id));
  if (!deck) return null;
  const rows = await db.select().from(deckCards).where(eq(deckCards.deckId, deck.id));
  return { ...toSummary(deck), list: rowsToList(deck, rows) };
}

/** Grava o deck e as cartas numa transação; devolve o deck salvo. */
export async function createDeck(db: DecksDb, input: DeckInput): Promise<SavedDeck> {
  const id = await db.transaction(async (tx) => {
    const [deck] = await tx
      .insert(decks)
      .values({
        name: input.name,
        legend: input.list.legend,
        champion: input.list.champion,
        isLegal: input.isLegal,
      })
      .returning({ id: decks.id });
    const rows = listToRows(deck!.id, input.list);
    if (rows.length > 0) await tx.insert(deckCards).values(rows);
    return deck!.id;
  });
  return (await getDeck(db, id))!;
}

/**
 * Troca nome, legend, campeão e todas as cartas numa transação: se qualquer
 * passo falha, o deck fica como estava. `null` se o id não existe.
 */
export async function updateDeck(
  db: DecksDb,
  id: string,
  input: DeckInput,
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
      .where(eq(decks.id, id))
      .returning({ id: decks.id });
    if (updated.length === 0) return false;
    await tx.delete(deckCards).where(eq(deckCards.deckId, id));
    const rows = listToRows(id, input.list);
    if (rows.length > 0) await tx.insert(deckCards).values(rows);
    return true;
  });
  return found ? getDeck(db, id) : null;
}

/** Apaga o deck (as cartas vão por cascade); `false` se o id não existe. */
export async function deleteDeck(db: DecksDb, id: string): Promise<boolean> {
  const deleted = await db.delete(decks).where(eq(decks.id, id)).returning({ id: decks.id });
  return deleted.length > 0;
}
