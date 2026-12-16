"use client";

/**
 * Escolher no board (#119): enquanto o assento da tela decide um
 * `chooseObjects`, os objetos elegíveis viram botões na própria mesa (e o
 * painel de decisão lista os mesmos, para teclado e leitor de tela). A
 * seleção vive aqui, acima da mesa e do painel, para os dois lados
 * enxergarem a mesma escolha. O engine segue sendo quem valida a resposta
 * (o painel pergunta a ele antes de habilitar o confirmar).
 */

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Seat } from "@/lib/sim/engine";
import { objectBounds, type CardView } from "@/lib/sim/client";
import { usePendingDecision } from "@/lib/sim/client/react";
import { useTargeting } from "./targeting";
import styles from "./play.module.css";

export interface PickInteraction {
  /** The decision these ids answer. */
  readonly decisionId: string;
  /** The objects the engine offers. */
  readonly eligible: ReadonlySet<string>;
  /** The chosen ones, in the order they were chosen. */
  readonly selected: readonly string[];
  /** The most that can be chosen. */
  readonly max: number;
  toggle(id: string): void;
  clear(): void;
}

const PickContext = createContext<PickInteraction | null>(null);

/** The board selection of the pending `chooseObjects` at `seat`; null with none (or no provider). */
export function usePick(): PickInteraction | null {
  return useContext(PickContext);
}

/** Holds the selection of the pending `chooseObjects` that `seat` answers. */
export function PickProvider({ seat, children }: { seat: Seat; children: ReactNode }) {
  const decision = usePendingDecision(seat);
  const [draft, setDraft] = useState<{ id: string; ids: readonly string[] }>({ id: "", ids: [] });
  const active = decision?.kind === "chooseObjects" && decision.seat === seat ? decision : null;
  // A new decision never inherits the choice of the last.
  const selected = active && draft.id === active.id ? draft.ids : [];
  const value: PickInteraction | null = active
    ? {
        decisionId: active.id,
        eligible: new Set(active.options.filter((o): o is string => typeof o === "string")),
        selected,
        max: objectBounds(active).max,
        toggle: (id) => {
          const { max } = objectBounds(active);
          if (selected.includes(id)) {
            setDraft({ id: active.id, ids: selected.filter((other) => other !== id) });
          } else if (selected.length < max) {
            setDraft({ id: active.id, ids: [...selected, id] });
          }
        },
        clear: () => setDraft({ id: active.id, ids: [] }),
      }
    : null;
  return <PickContext.Provider value={value}>{children}</PickContext.Provider>;
}

/**
 * A card on the table: a toggle button while it is one of the objects to choose
 * from, `children` (the card as it is otherwise) when not. A client component
 * so the read-only table (also rendered on the server) can hold it.
 */
export function PickCard({ card, children, otherwise }: PickCardProps) {
  const pick = usePick();
  const targeting = useTargeting();
  if (!pick || card.hidden || !pick.eligible.has(card.id)) return otherwise;
  const chosen = pick.selected.includes(card.id);
  const full = !chosen && pick.selected.length >= pick.max;
  return (
    <button
      type="button"
      aria-label={`Choose ${card.label}`}
      aria-pressed={chosen}
      disabled={full}
      className={styles.cardButton}
      data-pick={chosen ? "chosen" : "eligible"}
      data-target={targeting === null ? undefined : "target"}
      onClick={() => pick.toggle(card.id)}
    >
      {children}
    </button>
  );
}

interface PickCardProps {
  readonly card: CardView;
  /** The card, inside the toggle button. */
  readonly children: ReactNode;
  /** What to render when the card is not one of the objects to choose from. */
  readonly otherwise: ReactNode;
}
