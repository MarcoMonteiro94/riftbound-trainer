"use client";

/**
 * Uma sessão de prática: guarda o controller da partida e o troca na revanche
 * (mesmo setup, logo mesma seed e mesmas mãos iniciais). "Play again" fica com
 * quem monta a sessão, que escolhe uma seed nova.
 */

import { useEffect, useRef, useState } from "react";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  createBotRunner,
  createPacedRunner,
  DEFAULT_PRACTICE_DECKS,
  type MatchController,
  type PracticeDecks,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import { MatchTable } from "./match-table";
import type { HotSeatPrefs } from "./practice-controls";
import {
  createPracticeController,
  opponentOf,
  type PracticeOpponent,
  type PracticeSetup,
} from "./practice-params";

export interface PracticeSessionProps {
  readonly setup: PracticeSetup;
  readonly savedDecks?: readonly SavedPracticeDeck[];
  readonly savedDecksUnavailable?: boolean;
  readonly onNewGame: () => void;
  /** A seeded match: pick another deck for a side (a new match). */
  readonly onDecksChange?: (decks: PracticeDecks) => void;
  /** Switch the opponent (bot or hot-seat): a new match with the same seed. */
  readonly onVsChange?: (vs: PracticeOpponent) => void;
  readonly prefs?: HotSeatPrefs;
  readonly onPrefsChange?: (prefs: HotSeatPrefs) => void;
}

export function PracticeSession({
  setup,
  savedDecks = [],
  savedDecksUnavailable,
  onNewGame,
  onDecksChange,
  onVsChange,
  prefs,
  onPrefsChange,
}: PracticeSessionProps) {
  const vs = opponentOf(setup);
  // State, not a memo: the controller holds the match and must not be dropped.
  const [match, setMatch] = useState(() => ({
    round: 0,
    controller: createPracticeController(setup, savedDecks),
  }));
  const label = setup.kind === "seed" ? `Seed ${setup.seed}` : `Scenario ${setup.id}`;
  const rematch = () =>
    setMatch(({ round }) => ({
      round: round + 1,
      controller: createPracticeController(setup, savedDecks),
    }));
  return (
    <MatchProvider key={match.round} controller={match.controller}>
      {vs === "bot" && (
        <BotPlayer
          controller={match.controller}
          seed={setup.kind === "seed" ? setup.seed : 0}
          skip={prefs?.skipBotDelay ?? false}
        />
      )}
      <MatchTable
        sourceLabel={label}
        vs={vs}
        onVsChange={onVsChange}
        onRematch={rematch}
        onNewGame={onNewGame}
        seeded={
          setup.kind === "seed"
            ? {
                seed: setup.seed,
                decks: setup.decks ?? DEFAULT_PRACTICE_DECKS,
                savedDecks,
                savedDecksUnavailable,
              }
            : undefined
        }
        onDecksChange={onDecksChange}
        prefs={prefs}
        onPrefsChange={onPrefsChange}
      />
    </MatchProvider>
  );
}

/**
 * Põe o bot heurístico (v1) no assento oposto ao do jogador, com pausa entre as
 * ações (`createPacedRunner`); "Skip animation" tira a pausa na hora. A seed
 * do bot sai da seed da partida: a mesma partida repete as mesmas jogadas.
 */
function BotPlayer({
  controller,
  seed,
  skip,
}: {
  controller: MatchController;
  seed: number;
  skip: boolean;
}) {
  const skipRef = useRef(skip);
  const flush = useRef<(() => void) | null>(null);
  useEffect(() => {
    skipRef.current = skip;
    if (skip) flush.current?.();
  }, [skip]);
  useEffect(() => {
    const inner = createBotRunner("heuristic", { defs: controller.defs });
    const runner = createPacedRunner(inner, { skip: () => skipRef.current });
    flush.current = () => runner.flush();
    const seat = controller.viewer === "p1" ? "p2" : "p1";
    const detach = controller.attachBot(seat, runner, { botSeed: seed });
    return () => {
      detach();
      flush.current = null;
      runner.dispose();
    };
  }, [controller, seed]);
  return null;
}
