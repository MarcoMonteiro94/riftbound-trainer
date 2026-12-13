"use server";

import { createDb } from "@/lib/db";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  listDecksHandler,
  updateDeckHandler,
} from "./deck-handlers";

// Um cliente por processo: as actions reaproveitam a conexão.
let db: ReturnType<typeof createDb> | undefined;
const getDb = () => (db ??= createDb());

/** Cria um deck (ilegal vira rascunho com `is_legal = false`). */
export async function createDeckAction(input: unknown) {
  return createDeckHandler(getDb, input);
}

export async function updateDeckAction(input: unknown) {
  return updateDeckHandler(getDb, input);
}

export async function deleteDeckAction(id: unknown) {
  return deleteDeckHandler(getDb, id);
}

export async function getDeckAction(id: unknown) {
  return getDeckHandler(getDb, id);
}

export async function listDecksAction() {
  return listDecksHandler(getDb);
}
