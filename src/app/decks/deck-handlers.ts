/**
 * Lógica das server actions de decks, sem `"use server"` nem `server-only`:
 * entrada validada com Zod, `validateDeck` para `is_legal` e o repositório.
 * O `db` vem de uma função, então uma entrada malformada é rejeitada antes de
 * qualquer conexão (e o teste prova isso).
 */
import { z } from "zod";
import {
  createDeck,
  deleteDeck,
  getDeck,
  listDecks,
  updateDeck,
  type DecksDb,
  type DeckSummary,
  type SavedDeck,
} from "@/lib/db/decks";
import { DECK_CARD_COUNT_MAX } from "@/lib/db/schema";
import { deckListSchema, validateDeck, type DeckIssue, type DeckList } from "@/lib/sim/cards";

export const DECK_NAME_MAX = 80;

const deckNameSchema = z.string().trim().min(1, "Deck name is required").max(DECK_NAME_MAX);

/** Entrada da action de criar: nome + `DeckList`. */
export const createDeckInputSchema = z.object({
  name: deckNameSchema,
  list: deckListSchema,
});

export const updateDeckInputSchema = createDeckInputSchema.extend({ id: z.uuid() });

export const deckIdSchema = z.uuid();

export type DeckActionResult<T> =
  { ok: true; value: T } | { ok: false; error: string; fieldErrors?: readonly string[] };

export type SaveDeckResult = DeckActionResult<{ deck: SavedDeck; issues: DeckIssue[] }>;

export type GetDb = () => DecksDb;

const invalid = (error: z.ZodError): { ok: false; error: string; fieldErrors: string[] } => ({
  ok: false,
  error: "Invalid deck data.",
  fieldErrors: error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`),
});

/** Cartas de um slot acima do limite por linha do banco (soma de repetidos). */
function overCountLimit(list: DeckList): string[] {
  const totals = new Map<string, number>();
  const add = (slot: string, name: string, n: number) =>
    totals.set(`${slot}:${name}`, (totals.get(`${slot}:${name}`) ?? 0) + n);
  for (const { name, count } of list.mainDeck) add("main", name, count);
  for (const { name, count } of list.runes) add("rune", name, count);
  for (const { name, count } of list.sideboard ?? []) add("sideboard", name, count);
  for (const name of list.battlefields) add("battlefield", name, 1);
  return [...totals].filter(([, n]) => n > DECK_CARD_COUNT_MAX).map(([key]) => key.split(":")[1]!);
}

function checked(list: DeckList) {
  const tooMany = overCountLimit(list);
  if (tooMany.length > 0) {
    return {
      ok: false as const,
      error: `At most ${DECK_CARD_COUNT_MAX} copies of a card fit in one slot: ${tooMany.join(", ")}.`,
    };
  }
  const issues = validateDeck(list);
  return { ok: true as const, issues };
}

export async function createDeckHandler(getDb: GetDb, input: unknown): Promise<SaveDeckResult> {
  const parsed = createDeckInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { name, list } = parsed.data;
  const check = checked(list);
  if (!check.ok) return check;
  const deck = await createDeck(getDb(), { name, list, isLegal: check.issues.length === 0 });
  return { ok: true, value: { deck, issues: check.issues } };
}

export async function updateDeckHandler(getDb: GetDb, input: unknown): Promise<SaveDeckResult> {
  const parsed = updateDeckInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, name, list } = parsed.data;
  const check = checked(list);
  if (!check.ok) return check;
  const deck = await updateDeck(getDb(), id, { name, list, isLegal: check.issues.length === 0 });
  if (!deck) return { ok: false, error: "Deck not found." };
  return { ok: true, value: { deck, issues: check.issues } };
}

export async function deleteDeckHandler(
  getDb: GetDb,
  input: unknown,
): Promise<DeckActionResult<null>> {
  const parsed = deckIdSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const deleted = await deleteDeck(getDb(), parsed.data);
  return deleted ? { ok: true, value: null } : { ok: false, error: "Deck not found." };
}

export async function getDeckHandler(
  getDb: GetDb,
  input: unknown,
): Promise<DeckActionResult<SavedDeck>> {
  const parsed = deckIdSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const deck = await getDeck(getDb(), parsed.data);
  return deck ? { ok: true, value: deck } : { ok: false, error: "Deck not found." };
}

export async function listDecksHandler(getDb: GetDb): Promise<DeckSummary[]> {
  return listDecks(getDb());
}
