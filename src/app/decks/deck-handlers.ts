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
  listSavedDecks,
  updateDeck,
  type DecksDb,
  type DeckOwnerId,
  type DeckSummary,
  type SavedDeck,
} from "@/lib/db/decks";
import { DECK_CARD_COUNT_MAX } from "@/lib/db/schema";
import {
  deckListSchema,
  getCardCatalog,
  unsupportedCardCount,
  validateCardArts,
  validateDeck,
  type DeckIssue,
  type DeckList,
} from "@/lib/sim/cards";
import { DECKS_UNAVAILABLE_MESSAGE } from "./messages";

export const DECK_NAME_MAX = 80;

const deckNameSchema = z.string().trim().min(1, "Deck name is required").max(DECK_NAME_MAX);

const cardArtsSchema = z.record(z.string().min(1).max(120), z.string().min(1).max(120));
const CARD_ARTS_MAX_ENTRIES = 200;

/** Entrada da action de criar: nome + `DeckList` (+ alt art opcional). */
export const createDeckInputSchema = z.strictObject({
  name: deckNameSchema,
  list: deckListSchema,
  cardArts: cardArtsSchema.optional(),
});

export const updateDeckInputSchema = createDeckInputSchema.extend({ id: z.uuid() });

export const deckIdSchema = z.uuid();

export type DeckErrorCode = "invalid" | "not_found" | "unauthorized" | "unavailable";

export type DeckActionResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code: DeckErrorCode;
      error: string;
      fieldErrors?: readonly string[];
    };

export type SaveDeckResult = DeckActionResult<{ deck: SavedDeck; issues: DeckIssue[] }>;

export type GetDb = () => DecksDb;

const invalid = (
  error: z.ZodError,
): { ok: false; code: "invalid"; error: string; fieldErrors: string[] } => ({
  ok: false,
  code: "invalid",
  error: "Invalid deck data.",
  fieldErrors: error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`),
});

const notFound = () => ({
  ok: false as const,
  code: "not_found" as const,
  error: "Deck not found.",
});

const unavailable = () => ({
  ok: false as const,
  code: "unavailable" as const,
  error: DECKS_UNAVAILABLE_MESSAGE,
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

function checked(list: DeckList, cardArts?: Record<string, string>) {
  const tooMany = overCountLimit(list);
  if (tooMany.length > 0) {
    return {
      ok: false as const,
      code: "invalid" as const,
      error: `At most ${DECK_CARD_COUNT_MAX} copies of a card fit in one slot: ${tooMany.join(", ")}.`,
    };
  }
  if (cardArts !== undefined && Object.keys(cardArts).length > CARD_ARTS_MAX_ENTRIES) {
    return {
      ok: false as const,
      code: "invalid" as const,
      error: "Too many alternate art selections.",
    };
  }
  const arts = validateCardArts(cardArts, list, getCardCatalog());
  if (!arts.ok) {
    return { ok: false as const, code: "invalid" as const, error: arts.error };
  }
  const issues = validateDeck(list);
  return { ok: true as const, issues, cardArts: arts.cardArts };
}

export async function createDeckHandler(
  getDb: GetDb,
  input: unknown,
  ownerId: DeckOwnerId = null,
): Promise<SaveDeckResult> {
  const parsed = createDeckInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { name, list, cardArts } = parsed.data;
  const check = checked(list, cardArts);
  if (!check.ok) return check;
  try {
    const deck = await createDeck(
      getDb(),
      { name, list, isLegal: check.issues.length === 0, cardArts: check.cardArts },
      ownerId,
    );
    return { ok: true, value: { deck, issues: check.issues } };
  } catch {
    return unavailable();
  }
}

export async function updateDeckHandler(
  getDb: GetDb,
  input: unknown,
  ownerId: DeckOwnerId = null,
): Promise<SaveDeckResult> {
  const parsed = updateDeckInputSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, name, list, cardArts } = parsed.data;
  const check = checked(list, cardArts);
  if (!check.ok) return check;
  try {
    const deck = await updateDeck(
      getDb(),
      id,
      { name, list, isLegal: check.issues.length === 0, cardArts: check.cardArts },
      ownerId,
    );
    if (!deck) return notFound();
    return { ok: true, value: { deck, issues: check.issues } };
  } catch {
    return unavailable();
  }
}

export async function deleteDeckHandler(
  getDb: GetDb,
  input: unknown,
  ownerId: DeckOwnerId = null,
): Promise<DeckActionResult<null>> {
  const parsed = deckIdSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const deleted = await deleteDeck(getDb(), parsed.data, ownerId);
    return deleted ? { ok: true, value: null } : notFound();
  } catch {
    return unavailable();
  }
}

export async function getDeckHandler(
  getDb: GetDb,
  input: unknown,
  ownerId: DeckOwnerId = null,
): Promise<DeckActionResult<SavedDeck>> {
  const parsed = deckIdSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const deck = await getDeck(getDb(), parsed.data, ownerId);
    return deck ? { ok: true, value: deck } : notFound();
  } catch {
    return unavailable();
  }
}

export interface DeckListItem extends DeckSummary {
  /** Main Deck copies without full rules support (#271). */
  readonly unsupportedCount: number;
}

export async function listDecksHandler(
  getDb: GetDb,
  ownerId: DeckOwnerId = null,
): Promise<DeckActionResult<DeckListItem[]>> {
  try {
    const catalog = getCardCatalog();
    const decks = await listSavedDecks(getDb(), ownerId);
    return {
      ok: true,
      value: decks.map(({ list, ...summary }) => ({
        ...summary,
        unsupportedCount: unsupportedCardCount(list, catalog, "main"),
      })),
    };
  } catch {
    return unavailable();
  }
}
