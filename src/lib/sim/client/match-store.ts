/**
 * Persistência local da prática (#600): a partida em andamento (config + log
 * de intents, retomada pelo `resume` do controller) e os resultados das
 * partidas terminadas. Só localStorage; qualquer falha (modo privado, cota,
 * JSON ruim) degrada em silêncio, como `equipped-deck.ts`.
 *
 * TypeScript puro: o storage entra por argumento (o padrão é o do navegador).
 */

import { z } from "zod";
import {
  clearTrainingReplays,
  deleteTrainingReplay,
  saveTrainingReplay,
} from "@/lib/offline/replays";
import { readHistorySnapshot, saveHistorySnapshot } from "@/lib/offline/store";
import type { MatchReplay } from "@/lib/sim/replay/format";

export const ACTIVE_MATCH_KEY = "riftbound.practice.activeMatch";
export const MATCH_RESULTS_KEY = "riftbound.practice.results";
export const MATCH_STORE_CHANGE_EVENT = "riftbound-match-store-change";
/** Quantos resultados ficam guardados; o hub mostra os mais recentes. */
export const MAX_MATCH_RESULTS = 20;

const seatSchema = z.enum(["p1", "p2"]);

const activeMatchSchema = z.object({
  v: z.literal(1),
  /** The setup the log belongs to (seed, opponent, decks, first player; not the level). */
  key: z.string(),
  /** The `/practice` link that reopens this match. */
  href: z.string(),
  label: z.string(),
  /** #666: the player's deck (or the scenario) alone, for the hub title; absent in older saves. */
  deck: z.string().optional(),
  vs: z.enum(["bot", "hotseat"]),
  level: z.string().optional(),
  turn: z.number().int().nonnegative(),
  intents: z.array(z.record(z.string(), z.unknown())),
  applied: z.number().int().nonnegative(),
  /** Indices of automatic trigger passes (#641, #1139); absent in older saves. */
  auto: z.array(z.number().int().nonnegative()).optional(),
  /** `hashState` of the state shown: a log that replays to another hash is discarded. */
  hash: z.string(),
});

export type ActiveMatch = z.infer<typeof activeMatchSchema>;

export const matchResultSchema = z.object({
  id: z.string(),
  endedAt: z.string(),
  label: z.string(),
  /** #666: the player's deck (or the scenario) alone, for the hub title; absent in older saves. */
  deck: z.string().optional(),
  opponent: z.string(),
  vs: z.enum(["bot", "hotseat"]),
  level: z.string().optional(),
  seed: z.number(),
  winner: seatSchema,
  reason: z.string(),
  turns: z.number().int().nonnegative(),
  /** The link of the same setup (same seed and decks): "Replay same shuffle". */
  href: z.string(),
});

export type MatchResult = z.infer<typeof matchResultSchema>;

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function notifyChange(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(MATCH_STORE_CHANGE_EVENT));
  } catch {
    // Sem DOM: só o storage importa.
  }
}

function readJson(key: string, store: Storage | null): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown, store: Storage | null): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // The match keeps running; only the memory across reloads is lost.
  }
  notifyChange();
}

function remove(key: string, store: Storage | null): void {
  try {
    store?.removeItem(key);
  } catch {
    // Nothing to do: see `writeJson`.
  }
  notifyChange();
}

export function readActiveMatch(store: Storage | null = browserStorage()): ActiveMatch | null {
  const parsed = activeMatchSchema.safeParse(readJson(ACTIVE_MATCH_KEY, store));
  return parsed.success ? parsed.data : null;
}

export function writeActiveMatch(
  match: ActiveMatch,
  store: Storage | null = browserStorage(),
): void {
  writeJson(ACTIVE_MATCH_KEY, match, store);
}

export function clearActiveMatch(store: Storage | null = browserStorage()): void {
  remove(ACTIVE_MATCH_KEY, store);
}

/** The recorded results, newest first; entries that do not parse are dropped. */
export function readMatchResults(store: Storage | null = browserStorage()): MatchResult[] {
  const raw = readJson(MATCH_RESULTS_KEY, store);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = matchResultSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

function mirrorHistory(results: readonly MatchResult[]): void {
  void saveHistorySnapshot(results).catch(() => {});
}

/**
 * `replay` monta o replay da partida (#1364); só partidas contra o bot o
 * guardam. Devolve a promessa da gravação em fila (ou `undefined` sem replay)
 * para a tela do resultado saber quando o botão pode aparecer (#1425).
 */
export function recordMatchResult(
  result: MatchResult,
  store: Storage | null = browserStorage(),
  replay?: () => Promise<MatchReplay>,
): Promise<void> | undefined {
  const saving =
    replay !== undefined && result.vs === "bot"
      ? saveTrainingReplay(result.id, replay).then(() => notifyChange())
      : undefined;
  const rest = readMatchResults(store).filter((item) => item.id !== result.id);
  const next = [result, ...rest].slice(0, MAX_MATCH_RESULTS);
  writeJson(MATCH_RESULTS_KEY, next, store);
  mirrorHistory(next);
  return saving;
}

export function deleteMatchResult(id: string, store: Storage | null = browserStorage()): void {
  const next = readMatchResults(store).filter((item) => item.id !== id);
  writeJson(MATCH_RESULTS_KEY, next, store);
  mirrorHistory(next);
  void deleteTrainingReplay(id).then(() => notifyChange());
}

export function clearMatchResults(store: Storage | null = browserStorage()): void {
  remove(MATCH_RESULTS_KEY, store);
  mirrorHistory([]);
  void clearTrainingReplays().then(() => notifyChange());
}

/**
 * Restores the recent-match history from IndexedDB when localStorage has no
 * entry (new browser profile, cleared site data): the offline snapshot keeps
 * the last results. Never overwrites a newer localStorage list.
 */
export async function hydrateHistoryFromIdb(
  store: Storage | null = browserStorage(),
): Promise<void> {
  if (!store) return;
  try {
    if (store.getItem(MATCH_RESULTS_KEY) !== null) return;
    const raw = await readHistorySnapshot();
    const results = raw.flatMap((item) => {
      const parsed = matchResultSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
    if (results.length === 0) return;
    store.setItem(MATCH_RESULTS_KEY, JSON.stringify(results.slice(0, MAX_MATCH_RESULTS)));
    notifyChange();
  } catch {
    // Storage blocked or corrupt: start with an empty history.
  }
}
