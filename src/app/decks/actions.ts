"use server";

import { getSessionUser } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  listDecksHandler,
  updateDeckHandler,
  type DeckActionResult,
  type DeckListItem,
  type SaveDeckResult,
} from "./deck-handlers";
import { DECKS_UNAUTHORIZED_MESSAGE } from "./messages";

/** Sessão validada no servidor (#1042): decks são sempre de uma conta. */
async function ownerId(): Promise<string | null> {
  try {
    return (await getSessionUser())?.id ?? null;
  } catch {
    return null;
  }
}

function unauthorized<T>(): DeckActionResult<T> {
  return { ok: false, code: "unauthorized", error: DECKS_UNAUTHORIZED_MESSAGE };
}

/** Cria um deck do usuário logado; nunca aceita ownerId do cliente. */
export async function createDeckAction(input: unknown): Promise<SaveDeckResult> {
  const owner = await ownerId();
  if (owner === null) return unauthorized();
  return createDeckHandler(getDb, input, owner);
}

export async function updateDeckAction(input: unknown): Promise<SaveDeckResult> {
  const owner = await ownerId();
  if (owner === null) return unauthorized();
  return updateDeckHandler(getDb, input, owner);
}

export async function deleteDeckAction(id: unknown): Promise<DeckActionResult<null>> {
  const owner = await ownerId();
  if (owner === null) return unauthorized();
  return deleteDeckHandler(getDb, id, owner);
}

export async function getDeckAction(
  id: unknown,
): Promise<Awaited<ReturnType<typeof getDeckHandler>>> {
  const owner = await ownerId();
  if (owner === null) return unauthorized();
  return getDeckHandler(getDb, id, owner);
}

export async function listDecksAction(): Promise<DeckActionResult<DeckListItem[]>> {
  const owner = await ownerId();
  if (owner === null) return unauthorized();
  return listDecksHandler(getDb, owner);
}
