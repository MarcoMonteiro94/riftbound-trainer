"use client";

/**
 * Mover unidades (#120): tocar unidades prontas monta o grupo, os destinos
 * legais do grupo (os de `legalIntents`, interseção por unidade) ganham um
 * botão por cima, e tocar o destino despacha `standardMove`. A mesa continua
 * só leitura: os componentes daqui só aparecem dentro de um `MoveContext`.
 */

import { createContext, useContext, type ReactNode } from "react";
import type { Location } from "@/lib/sim/engine";
import type { CardView } from "@/lib/sim/client";
import { CardControlContext } from "./card-control";
import styles from "./play.module.css";

export interface MoveInteraction {
  /** Units selected to move together, in selection order. */
  readonly selected: readonly string[];
  /** The unit has a legal Standard Move now (ready, Main Phase, Neutral Open State). */
  canMove(id: string): boolean;
  toggle(id: string): void;
  canMoveTo(location: Location): boolean;
  moveTo(location: Location): void;
}

export const MoveContext = createContext<MoveInteraction | null>(null);

/** A unit on the board: a toggle button when it can move, the bare card otherwise. */
export function UnitCard({ card, children }: { card: CardView; children: ReactNode }) {
  const move = useContext(MoveContext);
  if (!move || card.hidden || !move.canMove(card.id)) return children;
  return (
    <CardControlContext.Provider value={true}>
      <button
        type="button"
        aria-label={`Move ${card.label}`}
        aria-pressed={move.selected.includes(card.id)}
        className={styles.cardButton}
        onClick={() => move.toggle(card.id)}
      >
        {children}
      </button>
    </CardControlContext.Provider>
  );
}

/** Covers a legal Destination of the selected units with one tap target. */
export function MoveDestination({ location, label }: { location: Location; label: string }) {
  const move = useContext(MoveContext);
  if (!move?.canMoveTo(location)) return null;
  return (
    <button
      type="button"
      className={styles.destination}
      data-move
      aria-label={`Move here: ${label}`}
      onClick={() => move.moveTo(location)}
    >
      <span data-action-avoid>Move here</span>
    </button>
  );
}
