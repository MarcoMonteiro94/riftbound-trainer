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
import {
  decideIntentFor,
  objectBounds,
  objectsProblem,
  targetSides,
  type CardView,
} from "@/lib/sim/client";
import {
  useDispatch,
  useLegalIntents,
  useMatchController,
  usePendingDecision,
  useView,
} from "@/lib/sim/client/react";
import { confirmsOnTap, offBoardOptions } from "./decision-layout";
import { CardControlContext } from "./card-control";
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
  /**
   * The objects are on the table (#533): the candidates get the cyan outline
   * and everything else dims, as in target mode. False when they are cards
   * looked at from a deck, which the top sheet shows instead.
   */
  readonly onTable: boolean;
  /** The choice is the targets of a play: the table shows the target toast (#579). */
  readonly targeting: boolean;
  /** One tap on a target answers the choice (a play's single target, #579). */
  readonly confirmsOnTap: boolean;
  /** The chosen answer is legal and can be confirmed now (#735). */
  readonly canConfirm: boolean;
  toggle(id: string): void;
  /** A tap on the table: answers at once when `confirmsOnTap`, else toggles. */
  tap(id: string): void;
  /** Confirms the current selection with the engine's own legal intent (#735). */
  confirm(): boolean;
  clear(): void;
}

export const PickContext = createContext<PickInteraction | null>(null);
const noMark = () => {};
const MarkTargetingContext = createContext<(decisionId: string | null) => void>(noMark);

/**
 * The table marks (or clears) the decision that is a play's target choice
 * (#579); stable, and a no-op without a provider.
 */
export function useMarkTargeting(): (decisionId: string | null) => void {
  return useContext(MarkTargetingContext);
}

/** The board selection of the pending `chooseObjects` at `seat`; null with none (or no provider). */
export function usePick(): PickInteraction | null {
  return useContext(PickContext);
}

/** Holds the selection of the pending `chooseObjects` that `seat` answers. */
export function PickProvider({ seat, children }: { seat: Seat; children: ReactNode }) {
  const decision = usePendingDecision(seat);
  const view = useView(seat);
  const controller = useMatchController();
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const [draft, setDraft] = useState<{ id: string; ids: readonly string[] }>({ id: "", ids: [] });
  const [targetingId, setTargetingId] = useState<string | null>(null);
  const active = decision?.kind === "chooseObjects" && decision.seat === seat ? decision : null;
  // A new decision never inherits the choice of the last.
  const selected = active && draft.id === active.id ? draft.ids : [];
  const bounds = active ? objectBounds(active) : null;
  const onTable = active ? !offBoardOptions(view, active) : false;
  const targeting = active !== null && targetingId === active.id;
  const onlyFriendly =
    active !== null && targetSides(view, controller.defs, active)?.onlyFriendly === true;
  const oneTap = bounds !== null && confirmsOnTap({ targeting, onTable, bounds, onlyFriendly });
  const canConfirm =
    active !== null &&
    bounds !== null &&
    objectsProblem(selected.length, bounds) === null &&
    controller.check(decideIntentFor(intents, seat, active.id, [...selected])).ok;
  const toggle = (id: string) => {
    if (!active || !bounds) return;
    const { max } = bounds;
    // Functional, so two taps in one tick both count.
    setDraft((prev) => {
      const ids = prev.id === active.id ? prev.ids : [];
      if (ids.includes(id)) return { id: active.id, ids: ids.filter((other) => other !== id) };
      return ids.length < max ? { id: active.id, ids: [...ids, id] } : prev;
    });
  };
  const value: PickInteraction | null =
    active && bounds
      ? {
          decisionId: active.id,
          eligible: new Set(active.options.filter((o): o is string => typeof o === "string")),
          selected,
          max: bounds.max,
          onTable,
          targeting,
          confirmsOnTap: oneTap,
          canConfirm,
          toggle,
          tap: (id) => {
            if (oneTap) {
              const intent = decideIntentFor(intents, seat, active.id, [id]);
              // The engine still validates; a refused tap falls back to the
              // selection, and the sheet opens with Confirm and its reason.
              if (controller.check(intent).ok && dispatch(intent).ok) return;
            }
            toggle(id);
          },
          confirm: () => {
            if (!active || !bounds) return false;
            if (objectsProblem(selected.length, bounds) !== null) return false;
            const intent = decideIntentFor(controller.legalIntents(seat), seat, active.id, [
              ...selected,
            ]);
            if (!controller.check(intent).ok) return false;
            return dispatch(intent).ok;
          },
          clear: () => setDraft({ id: active.id, ids: [] }),
        }
      : null;
  return (
    <MarkTargetingContext.Provider value={setTargetingId}>
      <PickContext.Provider value={value}>{children}</PickContext.Provider>
    </MarkTargetingContext.Provider>
  );
}

/**
 * Whether `id` shows as a legal target (cyan), an illegal one (dimmed), or
 * neither: in target mode, or while a choice of objects on the table is open.
 */
export function useTargetMark(id: string): "target" | "illegal" | undefined {
  const targeting = useTargeting();
  const pick = usePick();
  const eligible = targeting?.eligible ?? (pick?.onTable ? pick.eligible : null);
  if (eligible === null) return undefined;
  return eligible.has(id) ? "target" : "illegal";
}

/**
 * An object on the table (a card, a rune, a battlefield): a toggle button
 * while it is one of the objects to choose from, `otherwise` when not. A
 * client component so the read-only table (also rendered on the server) can
 * hold it.
 */
export function PickTarget({ id, label, className, children, otherwise }: PickTargetProps) {
  const pick = usePick();
  const mark = useTargetMark(id);
  if (!pick || !pick.eligible.has(id)) return otherwise;
  const chosen = pick.selected.includes(id);
  const full = !chosen && pick.selected.length >= pick.max;
  return (
    <CardControlContext.Provider value={true}>
      <button
        type="button"
        aria-label={`Choose ${label}`}
        aria-pressed={chosen}
        disabled={full}
        className={className ?? styles.cardButton}
        data-pick={chosen ? "chosen" : "eligible"}
        data-target={mark}
        data-pick-id={id}
        onClick={() => pick.tap(id)}
      >
        {children}
      </button>
    </CardControlContext.Provider>
  );
}

interface PickTargetProps {
  readonly id: string;
  readonly label: string;
  readonly className?: string;
  /** The object, inside the toggle button. */
  readonly children: ReactNode;
  /** What to render when the object is not one of those to choose from. */
  readonly otherwise: ReactNode;
}

/** A card on the table as a `PickTarget`; a hidden card is never one. */
export function PickCard({ card, children, otherwise }: PickCardProps) {
  if (card.hidden) return otherwise;
  return (
    <PickTarget id={card.id} label={card.label} otherwise={otherwise}>
      {children}
    </PickTarget>
  );
}

interface PickCardProps {
  readonly card: CardView;
  /** The card, inside the toggle button. */
  readonly children: ReactNode;
  /** What to render when the card is not one of the objects to choose from. */
  readonly otherwise: ReactNode;
}
