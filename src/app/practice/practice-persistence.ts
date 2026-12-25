/**
 * A partida da prática sobrevive ao reload (#600): o controller é salvo a cada
 * mudança (log de intents + posição do undo) e reaberto no mesmo `hash`; a
 * partida terminada vira um resultado local que o hub lista. Cenários não são
 * salvos (são fixtures). Falha de storage degrada em silêncio.
 */

import { hashState, type CardDefinitionMap, type GameConfigInput } from "@/lib/sim/engine";
import {
  DEFAULT_PRACTICE_DECKS,
  clearActiveMatch,
  readActiveMatch,
  recordMatchResult,
  deleteMatchResult,
  writeActiveMatch,
  practiceMatchSetup,
  type ActiveMatch,
  type MatchController,
  type ResumeHistory,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import { deckListsFromConfig } from "@/lib/sim/replay/definitions";
import type { MatchReplay } from "@/lib/sim/replay/format";
import { createMatchReplay } from "@/lib/sim/replay/record";
import {
  createPracticeController,
  effectiveSetup,
  isBotSeries,
  opponentOf,
  practiceDeckName,
  practiceSetupHref,
  practiceSourceLabel,
  practiceTitle,
  type PracticeSetup,
} from "./practice-params";

/** One match per setup; the bot level is not part of it (a new level keeps the match). */
export function practiceMatchKey(setup: PracticeSetup): string {
  if (setup.kind === "scenario") return `scenario:${setup.id}:${opponentOf(setup)}`;
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  const series = isBotSeries(setup) ? ":bo3" : "";
  return `seed:${setup.seed}:${opponentOf(setup)}:${decks.p1}:${decks.p2}:${setup.first ?? ""}${series}`;
}

/**
 * The controller for a setup: the saved match when it is this one and still
 * replays to the saved hash, a new one otherwise (the stale save is dropped).
 */
export function createPersistedController(
  setup: PracticeSetup,
  savedDecks: readonly SavedPracticeDeck[] = [],
  store?: Storage | null,
): MatchController {
  if (setup.kind === "scenario") return createPracticeController(setup, savedDecks);
  const saved = readActiveMatch(store);
  if (saved && saved.key === practiceMatchKey(setup)) {
    try {
      const controller = createPracticeController(setup, savedDecks, {
        intents: saved.intents as unknown as ResumeHistory["intents"],
        applied: saved.applied,
        ...(saved.auto === undefined ? {} : { auto: saved.auto }),
      });
      if (hashState(controller.getState()) === saved.hash) return controller;
    } catch {
      // The log no longer applies (engine or deck changed): start over.
    }
    clearActiveMatch(store);
  }
  return createPracticeController(setup, savedDecks);
}

export interface PersistOptions {
  readonly setup: PracticeSetup;
  readonly savedDecks?: readonly SavedPracticeDeck[];
  readonly store?: Storage | null;
  /** Clock for the result's date and id; the engine stays pure, the app passes the time. */
  readonly now?: () => Date;
  /**
   * Resultado do treino contra o bot com replay (#1425): avisa assim que a
   * partida termina (a gravação segue em fila) e avisa de novo quando o
   * resultado é desfeito (o replay é apagado).
   */
  readonly onTrainingReplay?: (record: TrainingReplaySaving | null) => void;
  /** Set in a best of 3: this controller plays one of its games (#1498). */
  readonly series?: SeriesPersist;
}

export interface SeriesPersist {
  /** This game's key in the match in progress. */
  readonly key: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  /** The history id of this game: the same after a reload. */
  readonly resultId: string;
  /** The game came back already finished, with its result recorded. */
  readonly recorded: boolean;
  /** Scores the finished game; true while the series goes on. */
  finished(): boolean;
  /** The finished game was undone. */
  reopened(): void;
}

export interface TrainingReplaySaving {
  readonly id: string;
  readonly saving: Promise<void>;
}

/** Monta o replay da partida terminada (#1364) com as jogadas que valeram. */
function trainingReplay(
  setup: Extract<PracticeSetup, { kind: "seed" }>,
  savedDecks: readonly SavedPracticeDeck[],
  controller: MatchController,
  series?: SeriesPersist,
): () => Promise<MatchReplay> {
  // A partida é copiada agora: o controller pode andar antes da gravação.
  const { intents, applied } = controller.exportHistory();
  const finalHash = hashState(controller.getState());
  return () => {
    const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
    let match: { config: GameConfigInput; defs: CardDefinitionMap };
    if (series) match = series;
    else {
      const single = practiceMatchSetup(setup.seed, decks, savedDecks, setup.first);
      match = { config: { ...single.config, setup: effectiveSetup(setup) }, defs: single.defs };
    }
    const { config } = match;
    return createMatchReplay({
      config,
      defs: match.defs,
      players: { p1: "You", p2: "Bot" },
      deckLists: deckListsFromConfig(config, match.defs),
      intents: intents.slice(0, applied),
      finalHash,
      engineVersion: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? "unknown",
      pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
    });
  };
}

/**
 * Writes the match to storage: the active match while it is live; when it
 * finishes the active match is cleared and one result is recorded. Returns the stop.
 */
export function persistMatch(
  controller: MatchController,
  {
    setup,
    savedDecks = [],
    store,
    now = () => new Date(),
    onTrainingReplay,
    series,
  }: PersistOptions,
): () => void {
  if (setup.kind === "scenario") return () => {};
  const key = series?.key ?? practiceMatchKey(setup);
  const vs = opponentOf(setup);
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  // Só na memória da sessão: o resultado já gravado de uma partida desfeita é retirado.
  let resultId: string | undefined = series?.recorded ? series.resultId : undefined;
  // A restored finished game is looked at, not played: it leaves another match alone.
  const restored = series?.recorded === true;

  let lastSignature = "";
  const sync = () => {
    const { intents, applied, auto = [] } = controller.exportHistory();
    // Notifications also come from "bot thinking": only a changed log is worth a write.
    const signature = `${intents.length}:${applied}`;
    if (signature === lastSignature) return;
    lastSignature = signature;
    const state = controller.getState();
    if (intents.length === 0) {
      // A fresh table does not erase another saved match until the first move.
      if (readActiveMatch(store)?.key === key) clearActiveMatch(store);
      resultId = undefined;
      return;
    }
    if (state.status.kind === "finished") {
      if (resultId === undefined) {
        const id = series?.resultId ?? `${now().getTime()}-${setup.seed}`;
        resultId = id;
        const saving = recordMatchResult(
          {
            id,
            endedAt: now().toISOString(),
            label: practiceSourceLabel(setup, savedDecks),
            deck: practiceTitle(setup, savedDecks),
            opponent: practiceDeckName(decks.p2, savedDecks),
            vs,
            ...(vs === "bot" && setup.level ? { level: setup.level } : {}),
            seed: setup.seed,
            winner: state.status.winner,
            reason: state.status.reason,
            turns: state.turn.number,
            href: practiceSetupHref(setup),
          },
          store,
          trainingReplay(setup, savedDecks, controller, series),
        );
        onTrainingReplay?.(saving === undefined ? null : { id, saving });
      }
      const open = series?.finished() ?? false;
      const mine = !restored || readActiveMatch(store)?.key === key;
      // Terminada: vira só o resultado; um Rematch ou um reload começa uma partida nova.
      // Entre os jogos de uma série ela segue em andamento (#1498).
      if (!open) {
        if (mine) clearActiveMatch(store);
        return;
      }
      if (mine) writeActive(state, intents, applied, auto);
      return;
    } else if (resultId !== undefined) {
      // Undid a finished match (a loss on points can be taken back): the result no longer stands.
      deleteMatchResult(resultId, store);
      resultId = undefined;
      onTrainingReplay?.(null);
      series?.reopened();
    }
    writeActive(state, intents, applied, auto);
  };

  const writeActive = (
    state: ReturnType<MatchController["getState"]>,
    intents: ReturnType<MatchController["exportHistory"]>["intents"],
    applied: number,
    auto: readonly number[],
  ) => {
    const active: ActiveMatch = {
      v: 1,
      key,
      href: practiceSetupHref(setup),
      label: practiceSourceLabel(setup, savedDecks),
      deck: practiceTitle(setup, savedDecks),
      vs,
      ...(vs === "bot" && setup.level ? { level: setup.level } : {}),
      turn: state.turn.number,
      intents: intents as unknown as ActiveMatch["intents"],
      applied,
      ...(auto.length > 0 ? { auto: [...auto] } : {}),
      hash: hashState(state),
    };
    writeActiveMatch(active, store);
  };

  sync();
  const unsubscribe = controller.subscribe(sync);
  return unsubscribe;
}
