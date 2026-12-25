/**
 * A melhor de 3 contra o bot (#1498) numa sessão do `/practice`: o registro da
 * série e o controller do jogo corrente. Um controller por jogo, então o undo
 * não passa de um jogo para o outro.
 */

import { hashState } from "@/lib/sim/engine";
import {
  createMatchController,
  DEFAULT_PRACTICE_DECKS,
  readActiveMatch,
  type MatchController,
  type ResumeHistory,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import { practiceDeckList, practiceMatchSetup } from "@/lib/sim/client/practice-decks";
import {
  clearLocalSeries,
  finishLocalGame,
  localSeries,
  localSeriesMatch,
  newLocalSeries,
  readLocalSeries,
  reopenLocalGame,
  writeLocalSeries,
  type LocalGameLog,
  type LocalSeriesRecord,
} from "@/lib/sim/client/local-series";
import { practiceMatchKey, type SeriesPersist } from "../practice-persistence";
import type { PracticeSetup } from "../practice-params";

type SeededSetup = Extract<PracticeSetup, { kind: "seed" }>;

/** The series record, saved on every change. */
export interface BotSeriesStore {
  get(): LocalSeriesRecord;
  set(next: LocalSeriesRecord): void;
  subscribe(listener: () => void): () => void;
}

export interface BotGame {
  readonly store: BotSeriesStore;
  readonly controller: MatchController;
  readonly game: number;
  readonly seed: number;
  /** What `persistMatch` needs to know about this game. */
  persist(): SeriesPersist;
}

function createStore(initial: LocalSeriesRecord): BotSeriesStore {
  let record = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => record,
    set(next) {
      if (next === record) return;
      record = next;
      writeLocalSeries(next);
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The current game of the series; `resume` must replay to its hash. */
function openGame(
  setup: SeededSetup,
  savedDecks: readonly SavedPracticeDeck[],
  store: BotSeriesStore,
  resume: LocalGameLog | undefined,
): BotGame {
  const record = store.get();
  const game = record.running.games.length;
  const key = `${practiceMatchKey(setup)}:g${game}`;
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  const match = localSeriesMatch(practiceMatchSetup(setup.seed, decks, savedDecks), record, {
    seed: setup.seed,
    first: setup.first,
  });
  const saved: ResumeHistory | undefined = resume;
  const controller = createMatchController({ ...match, viewer: "p1", resume: saved });
  if (resume !== undefined && hashState(controller.getState()) !== resume.hash) {
    throw new Error("The saved game no longer replays.");
  }
  return {
    store,
    controller,
    game,
    seed: match.config.seed,
    persist: () => ({
      key,
      config: match.config,
      defs: match.defs,
      resultId: record.running.games.at(-1)!.matchId,
      recorded: store.get().ended !== null,
      finished() {
        const { intents, applied, auto } = controller.exportHistory();
        store.set(
          finishLocalGame(store.get(), match.config, controller.getState(), {
            intents,
            applied,
            ...(auto === undefined ? {} : { auto }),
            hash: hashState(controller.getState()),
          }),
        );
        return localSeries(store.get()).winner === null;
      },
      reopened() {
        store.set(reopenLocalGame(store.get()));
      },
    }),
  };
}

/** The log saved for the current game: the finished one, or the match in progress. */
function savedLog(setup: SeededSetup, record: LocalSeriesRecord): LocalGameLog | undefined {
  if (record.ended !== null) return record.ended.log;
  const active = readActiveMatch();
  if (active?.key !== `${practiceMatchKey(setup)}:g${record.running.games.length}`) {
    return undefined;
  }
  return {
    intents: active.intents as unknown as ResumeHistory["intents"],
    applied: active.applied,
    ...(active.auto === undefined ? {} : { auto: active.auto }),
    hash: active.hash,
  };
}

function freshRecord(
  setup: SeededSetup,
  savedDecks: readonly SavedPracticeDeck[],
): LocalSeriesRecord {
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  return newLocalSeries(practiceMatchKey(setup), `${Date.now()}-${setup.seed}`, {
    p1: practiceDeckList(decks.p1, savedDecks),
    p2: practiceDeckList(decks.p2, savedDecks),
  });
}

/**
 * The series of this link, where it was left. A new one is only written once
 * something happens to it, so opening it does not drop another saved series.
 */
export function openBotSeries(
  setup: SeededSetup,
  savedDecks: readonly SavedPracticeDeck[],
): BotGame {
  const record = readLocalSeries(practiceMatchKey(setup));
  if (record !== null) {
    try {
      return openGame(setup, savedDecks, createStore(record), savedLog(setup, record));
    } catch {
      // The log no longer applies (engine or deck changed): start the series over.
      clearLocalSeries();
    }
  }
  const store = createStore(freshRecord(setup, savedDecks));
  const active = savedLog(setup, store.get());
  try {
    return openGame(setup, savedDecks, store, active);
  } catch {
    return openGame(setup, savedDecks, store, undefined);
  }
}

/** "Restart": the same link from game 1. */
export function restartBotSeries(
  setup: SeededSetup,
  savedDecks: readonly SavedPracticeDeck[],
): BotGame {
  clearLocalSeries();
  return openGame(setup, savedDecks, createStore(freshRecord(setup, savedDecks)), undefined);
}

/** The game after the one just scored (`nextLocalGame` already in the store). */
export function openNextGame(
  setup: SeededSetup,
  savedDecks: readonly SavedPracticeDeck[],
  store: BotSeriesStore,
): BotGame {
  return openGame(setup, savedDecks, store, undefined);
}
