"use client";

/**
 * O tutorial guiado (#688): uma partida roteirizada (deck e mão fixos, seed
 * fixa) em que o jogador só pode fazer a ação do passo atual. O progresso fica
 * no localStorage depois de cada mudança, então sair e voltar retoma no mesmo
 * passo. Monta só no cliente: o progresso salvo não existe no servidor.
 */

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  createMatchController,
  createPacedRunner,
  createTutorialController,
  createTutorialOpponent,
  TUTORIAL_COMPLETE,
  TUTORIAL_OPPONENT,
  TUTORIAL_VIEWER,
  tutorialConfig,
  tutorialDefs,
  type TutorialController,
} from "@/lib/sim/client";
import {
  clearTutorialProgress,
  markTutorialDone,
  readTutorialProgress,
  saveTutorialProgress,
} from "@/lib/sim/client/tutorial-store";
import { PlayerNamesProvider, type SeatPlates } from "@/components/table/player-names";
import { MatchTable } from "@/app/practice/match-table";
import { TutorialCoach } from "./tutorial-coach";

const PLATES: SeatPlates = { p1: { name: "You" }, p2: { name: "Bot · Tutorial" } };

const subscribeNothing = () => () => {};

/** The tutorial's controller: resumed from the saved progress, or a fresh script. */
export function createTutorial(fresh = false): TutorialController {
  const base = (resume?: ReturnType<typeof readTutorialProgress>) =>
    createMatchController({
      config: tutorialConfig(),
      defs: tutorialDefs(),
      viewer: TUTORIAL_VIEWER,
      ...(resume ? { resume } : {}),
    });
  const saved = fresh ? null : readTutorialProgress();
  if (saved !== null) {
    try {
      return createTutorialController(base(saved));
    } catch {
      // Progresso que não reproduz mais (script mudou): recomeça do zero.
      clearTutorialProgress();
    }
  }
  return createTutorialController(base());
}

export function TutorialMatch({ fallback }: { readonly fallback?: ReactNode }) {
  const mounted = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  return mounted ? <TutorialSession /> : fallback;
}

function TutorialSession() {
  // State, not a memo: the controller holds the match; Replay swaps in a fresh one.
  const [match, setMatch] = useState(() => ({ round: 0, controller: createTutorial() }));
  const { controller } = match;
  const step = useSyncExternalStore(controller.subscribe, controller.getStep, controller.getStep);
  const complete = step >= TUTORIAL_COMPLETE;

  useEffect(() => {
    const save = () => {
      if (controller.getStep() >= TUTORIAL_COMPLETE) {
        markTutorialDone();
        clearTutorialProgress();
      } else saveTutorialProgress(controller.exportHistory());
    };
    save();
    return controller.subscribe(save);
  }, [controller]);

  // The scripted opponent plays until the script is over, then the table rests.
  useEffect(() => {
    if (complete) return;
    const runner = createPacedRunner(createTutorialOpponent());
    const detach = controller.attachBot(TUTORIAL_OPPONENT, runner, { botSeed: 1 });
    return () => {
      detach();
      runner.dispose();
    };
  }, [controller, complete]);

  const replay = () => {
    clearTutorialProgress();
    setMatch(({ round }) => ({ round: round + 1, controller: createTutorial(true) }));
  };

  return (
    <MatchProvider key={match.round} controller={controller}>
      <PlayerNamesProvider plates={PLATES}>
        <MatchTable
          title="Tutorial"
          sourceLabel="Tutorial"
          vs="bot"
          undoEnabled={false}
          coach={<TutorialCoach step={step} onReplay={replay} />}
        />
      </PlayerNamesProvider>
    </MatchProvider>
  );
}
