"use server";

import { getOwnerId } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  listDecksHandler,
  updateDeckHandler,
} from "./deck-handlers";

/** Dono validado no servidor; qualquer falha de auth vira guest (owner null). */
async function ownerId(): Promise<string | null> {
  try {
    return await getOwnerId();
  } catch {
    return null;
  }
}

/** Cria um deck do usuário logado (ou guest/global); nunca aceita ownerId do cliente. */
export async function createDeckAction(input: unknown) {
  return createDeckHandler(getDb, input, await ownerId());
}

export async function updateDeckAction(input: unknown) {
  return updateDeckHandler(getDb, input, await ownerId());
}

export async function deleteDeckAction(id: unknown) {
  return deleteDeckHandler(getDb, id, await ownerId());
}

export async function getDeckAction(id: unknown) {
  return getDeckHandler(getDb, id, await ownerId());
}

export async function listDecksAction() {
  return listDecksHandler(getDb, await ownerId());
}
