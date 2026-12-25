"use client";

/**
 * Uma sessão de prática: guarda o controller da partida e o troca no "Replay same shuffle"
 * (mesmo setup, logo mesma seed e mesmas mãos iniciais). "New game" e o Rematch do
 * histórico (#666, #677) ficam com quem monta a sessão, que escolhe uma seed nova.
 */

import { useEffect, useRef, useState } from "react";
import { MatchProvider } from "@/lib/sim/client/react";
import { writeEquippedDeck } from "@/app/play/equipped-deck";
import {
  createBotRunner,
  createPacedRunner,
  DEFAULT_PRACTICE_DECKS,
  type MatchController,
  type PracticeDecks,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import { readTrainingReplay } from "@/lib/offline/replays";
import type { BotLevel } from "@/lib/sim/ai";
import { trainingReplayPath } from "@/app/you/you-data";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import { PlayerNamesProvider, type SeatPlates } from "@/components/table/player-names";
import { AutoResolver } from "./auto-resolver";
import { MatchTable } from "./match-table";
import type { HotSeatPrefs } from "./practice-controls";
import { createPersistedController, persistMatch } from "./practice-persistence";
import { openBotSeries, openNextGame, restartBotSeries, type BotGame } from "./series/bot-series";
import { useBotSeries } from "./series/use-bot-series";
import {
  botLevelLabel,
  createPracticeController,
  isBotSeries,
  levelOf,
  opponentOf,
  practiceSetupHref,
  practiceSourceLabel,
  type PracticeOpponent,
  type PracticeSetup,
} from "./practice-params";

export interface PracticeSessionProps {
  readonly setup: PracticeSetup;
  readonly savedDecks?: readonly SavedPracticeDeck[];
  readonly savedDecksUnavailable?: boolean;
  /** Cosméticos do assento p1 (perfil premium); o adversário usa Archive Gold. */
  readonly viewerCosmetics?: SeatCosmetics;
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
  viewerCosmetics = DEFAULT_SEAT_COSMETICS,
  onNewGame,
  onDecksChange,
  onVsChange,
  onLevelChange,
  prefs,
  onPrefsChange,
}: PracticeSessionProps) {
  const vs = opponentOf(setup);
  const level = levelOf(setup);
  const p1Deck = setup.kind === "seed" ? (setup.decks?.p1 ?? DEFAULT_PRACTICE_DECKS.p1) : null;
  // State, not a memo: the controller holds the match and must not be dropped.
  const [match, setMatch] = useState<{
    readonly round: number;
    readonly controller: MatchController;
    /** Set in a best of 3 against the bot (#1498): the game on the table. */
    readonly series: BotGame | null;
  }>(() => {
    const series =
      setup.kind === "seed" && isBotSeries(setup) ? openBotSeries(setup, savedDecks) : null;
    return {
      round: 0,
      controller: series?.controller ?? createPersistedController(setup, savedDecks),
      series,
    };
  });
  const showGame = (series: BotGame) =>
    setMatch(({ round }) => ({ round: round + 1, controller: series.controller, series }));
  /** Replays saved in this session: the series reads its links again. */
  const [replaysSaved, setReplaysSaved] = useState(0);
  // Replay do treino (#1425): link do resultado só depois que a gravação em
  // fila terminar; até lá o slot fica reservado para nada mudar de lugar. O
  // controller guardado junto descarta na hora o estado de um match antigo.
  const [trainingReplay, setTrainingReplay] = useState<{
    readonly controller: MatchController;
    readonly id: string;
    readonly ready: boolean;
  } | null>(null);
  // The match is saved after every change, so a reload or a closed tab resumes it (#600).
  const { controller } = match;
  // `setup` can be a new object on every render: the effect follows its link instead.
  const latest = useRef({ setup, savedDecks });
  useEffect(() => {
    latest.current = { setup, savedDecks };
  });
  const setupHref = practiceSetupHref(setup);
  useEffect(() => {
    let live = true;
    const stop = persistMatch(controller, {
      ...latest.current,
      series: match.series?.persist(),
      onTrainingReplay: (record) => {
        if (!live) return;
        if (record === null) {
          setTrainingReplay(null);
          return;
        }
        setTrainingReplay({ controller, id: record.id, ready: false });
        void record.saving.then(async () => {
          if (live) setReplaysSaved((count) => count + 1);
          const stored = await readTrainingReplay(record.id).catch(() => null);
          if (!live || stored === null) return;
          setTrainingReplay((current) =>
            current?.controller === controller && current.id === record.id
              ? { controller, id: record.id, ready: true }
              : current,
          );
        });
      },
    });
    return () => {
      live = false;
      stop();
    };
    // The saved level and deck names follow the link; `latest` holds the rest.
  }, [controller, setupHref, match.series]);
  useEffect(() => {
    // The deck played becomes the equipped one, so "Change deck" opens on it.
    if (p1Deck !== null) writeEquippedDeck(p1Deck);
  }, [p1Deck]);
  const label = practiceSourceLabel(setup, savedDecks);
  const deckIds = setup.kind === "seed" ? setup.decks : undefined;
  const cardArtsFor = (id: string | undefined) =>
    savedDecks.find((deck) => deck.id === id)?.cardArts ?? {};
  const tableCosmetics = { p1: viewerCosmetics, p2: DEFAULT_SEAT_COSMETICS };
  const tableCardArts = {
    p1: cardArtsFor(deckIds?.p1),
    p2: cardArtsFor(deckIds?.p2),
  };
  // The bot plays Player 2; in hot-seat each seat keeps its player number.
  const plates: SeatPlates =
    vs === "bot"
      ? { p1: { name: "You" }, p2: { name: `Bot · ${botLevelLabel(level)}` } }
      : { p1: { name: "Player 1" }, p2: { name: "Player 2" } };
  const restart = () => {
    if (match.series !== null && setup.kind === "seed") {
      showGame(restartBotSeries(setup, savedDecks));
      return;
    }
    setMatch(({ round }) => ({
      round: round + 1,
      controller: createPracticeController(setup, savedDecks),
      series: null,
    }));
  };
  const series = useBotSeries({
    game: match.series,
    replaysSaved,
    onNextGame: () => {
      if (match.series !== null && setup.kind === "seed") {
        showGame(openNextGame(setup, savedDecks, match.series.store));
      }
    },
    onRematch: onNewGame,
  });
  if (series !== null && series.sideboard !== null) {
    return (
      <>
        {series.sideboard}
        {series.confirm}
      </>
    );
  }
  return (
    <MatchProvider key={match.round} controller={match.controller}>
      <AutoResolver controller={match.controller} skip={prefs?.skipBotDelay ?? false} />
      {vs === "bot" && (
        <BotPlayer
          controller={match.controller}
          seed={match.series?.seed ?? (setup.kind === "seed" ? setup.seed : 0)}
          level={level}
          skip={prefs?.skipBotDelay ?? false}
        />
      )}
      <PlayerNamesProvider plates={plates}>
        <MatchTable
          sourceLabel={label}
          sourceKind={setup.kind === "seed" ? "deck" : "scenario"}
          vs={vs}
          onVsChange={onVsChange}
          botLevel={vs === "bot" ? level : undefined}
          onLevelChange={onLevelChange}
          // #666: the result card's "Replay same shuffle" keeps the seed; its "New game" draws a
          // new one (#677), so the link changes and a reload resumes it.
          onRematch={restart}
          onRestart={restart}
          onNewGame={onNewGame}
          seeded={
            setup.kind === "seed"
              ? {
                  seed: setup.seed,
                  decks: setup.decks ?? DEFAULT_PRACTICE_DECKS,
                  setup: setup.setup,
                  ...(setup.bestOf === undefined ? {} : { bestOf: setup.bestOf }),
                  savedDecks,
                  savedDecksUnavailable,
                  first: setup.first,
                }
              : undefined
          }
          onDecksChange={onDecksChange}
          prefs={prefs}
          onPrefsChange={onPrefsChange}
          tableCosmetics={tableCosmetics}
          tableCardArts={tableCardArts}
          series={series?.chrome}
          trainingReplay={
            trainingReplay === null || trainingReplay.controller !== controller
              ? null
              : { href: trainingReplayPath(trainingReplay.id), ready: trainingReplay.ready }
          }
        />
        {series?.confirm}
      </PlayerNamesProvider>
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
