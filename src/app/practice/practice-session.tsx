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
import type { BotLevel } from "@/lib/sim/ai";
import { MatchTable } from "./match-table";
import type { HotSeatPrefs } from "./practice-controls";
import {
  createPracticeController,
  levelOf,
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
  /** Change the bot's difficulty (before the match or on the rematch). */
  readonly onLevelChange?: (level: BotLevel) => void;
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
  onLevelChange,
  prefs,
  onPrefsChange,
}: PracticeSessionProps) {
  const vs = opponentOf(setup);
  const level = levelOf(setup);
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
          level={level}
          skip={prefs?.skipBotDelay ?? false}
        />
      )}
      <MatchTable
        sourceLabel={label}
        vs={vs}
        onVsChange={onVsChange}
        botLevel={vs === "bot" ? level : undefined}
        onLevelChange={onLevelChange}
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
 * Põe o bot do nível escolhido no assento oposto ao do jogador, com pausa entre
 * as ações (`createPacedRunner`); "Skip animation" tira a pausa na hora. A seed
 * do bot sai da seed da partida: a mesma partida repete as mesmas jogadas.
 */
function BotPlayer({
  controller,
  seed,
  level,
  skip,
}: {
  controller: MatchController;
  seed: number;
  level: BotLevel;
  skip: boolean;
}) {
  const skipRef = useRef(skip);
  const flush = useRef<(() => void) | null>(null);
  useEffect(() => {
    skipRef.current = skip;
    if (skip) flush.current?.();
  }, [skip]);
  useEffect(() => {
    const inner = createBotRunner(level, {
      defs: controller.defs,
      pool: controller.pool,
    });
    const runner = createPacedRunner(inner, { skip: () => skipRef.current });
    flush.current = () => runner.flush();
    const seat = controller.viewer === "p1" ? "p2" : "p1";
    const detach = controller.attachBot(seat, runner, { botSeed: seed });
    return () => {
      detach();
      flush.current = null;
      runner.dispose();
    };
  }, [controller, seed, level]);
  return null;
}
