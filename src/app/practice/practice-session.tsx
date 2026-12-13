"use client";

/**
 * Uma sessão de prática: guarda o controller da partida e o troca na revanche
 * (mesmo setup, logo mesma seed e mesmas mãos iniciais). "Play again" fica com
 * quem monta a sessão, que escolhe uma seed nova.
 */

import { useState } from "react";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "./match-table";
import { createPracticeController, type PracticeSetup } from "./practice-params";

export interface PracticeSessionProps {
  readonly setup: PracticeSetup;
  readonly onNewGame: () => void;
}

export function PracticeSession({ setup, onNewGame }: PracticeSessionProps) {
  // State, not a memo: the controller holds the match and must not be dropped.
  const [match, setMatch] = useState(() => ({
    round: 0,
    controller: createPracticeController(setup),
  }));
  const label = setup.kind === "seed" ? `Seed ${setup.seed}` : `Scenario ${setup.id}`;
  const rematch = () =>
    setMatch(({ round }) => ({ round: round + 1, controller: createPracticeController(setup) }));
  return (
    <MatchProvider key={match.round} controller={match.controller}>
      <MatchTable sourceLabel={label} onRematch={rematch} onNewGame={onNewGame} />
    </MatchProvider>
  );
}
