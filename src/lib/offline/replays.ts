/**
 * Os replays das últimas partidas de treino contra o bot (#1364), no IndexedDB
 * (store `history`, uma chave por partida e um índice). Toda falha (cota, modo
 * privado, registro ruim) degrada em silêncio: a partida nunca depende disto.
 * As operações correm em fila, para um Undo logo no fim não perder para a
 * gravação que ainda está sendo calculada.
 */

import { z } from "zod";
import { matchReplaySchema, type MatchReplay } from "@/lib/sim/replay/format";
import { defaultOfflineBackend, type OfflineBackend } from "./idb";

export const MAX_TRAINING_REPLAYS = 20;
const INDEX_KEY = "trainingReplays.v1";
const keyOf = (id: string) => `trainingReplay.${id}`;

const indexSchema = z.array(z.string());

let queue: Promise<unknown> = Promise.resolve();

function enqueue(task: () => Promise<void>): Promise<void> {
  const next = queue.then(task).catch(() => {});
  queue = next;
  return next;
}

/** Os ids guardados, do mais novo ao mais antigo. */
export async function listTrainingReplays(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<string[]> {
  try {
    const parsed = indexSchema.safeParse(await backend.get("history", INDEX_KEY));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export async function readTrainingReplay(
  id: string,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<MatchReplay | null> {
  try {
    const parsed = matchReplaySchema.safeParse(await backend.get("history", keyOf(id)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveTrainingReplay(
  id: string,
  build: () => Promise<MatchReplay>,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  return enqueue(async () => {
    await backend.put("history", keyOf(id), await build());
    const ids = [id, ...(await listTrainingReplays(backend)).filter((other) => other !== id)];
    await backend.put("history", INDEX_KEY, ids.slice(0, MAX_TRAINING_REPLAYS));
    for (const old of ids.slice(MAX_TRAINING_REPLAYS)) await backend.delete("history", keyOf(old));
  });
}

export function deleteTrainingReplay(
  id: string,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  return enqueue(async () => {
    const ids = await listTrainingReplays(backend);
    await backend.put(
      "history",
      INDEX_KEY,
      ids.filter((other) => other !== id),
    );
    await backend.delete("history", keyOf(id));
  });
}

export function clearTrainingReplays(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  return enqueue(async () => {
    for (const id of await listTrainingReplays(backend)) {
      await backend.delete("history", keyOf(id));
    }
    await backend.delete("history", INDEX_KEY);
  });
}
