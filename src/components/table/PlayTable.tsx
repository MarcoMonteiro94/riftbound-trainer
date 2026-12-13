"use client";

import { useState } from "react";
import {
  cardInstanceId,
  prospectiveCost,
  timingOf,
  type GameState,
  type Location,
  type PlayLocation,
} from "@/lib/sim/engine";
import { autoPay, buildTableView } from "@/lib/sim/client";
import {
  groupMoveDestinations,
  moveIntentFor,
  movableUnits,
  playIntentFor,
  playableCards,
  useDispatch,
  useLegalIntents,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import { PlayContext } from "./play-interaction";
import { MoveContext, type MoveInteraction } from "./move-interaction";
import { Table } from "./Table";
import styles from "./play.module.css";

/** Interaction layer over the read-only table; only the driver commits a play. */
export function PlayTable() {
  const controller = useMatchController();
  const { defs, rules } = controller;
  const view = useView();
  const intents = useLegalIntents();
  const dispatch = useDispatch();
  const [selection, setSelection] = useState<{ id: string; view: GameState } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = selection?.view === view ? selection.id : null;
  const playable = new Set<string>(playableCards(intents));
  // Unidades selecionadas para mover; como a carta da mão, valem só para o
  // estado em que foram escolhidas.
  const [moving, setMoving] = useState<{ ids: readonly string[]; view: GameState } | null>(null);
  const group = moving?.view === view ? moving.ids : [];
  const movable = new Set<string>(movableUnits(intents));
  const destinations = groupMoveDestinations(intents, group.map(cardInstanceId));
  const sameLocation = (a: Location, b: Location) =>
    a.kind === "base"
      ? b.kind === "base" && a.seat === b.seat
      : b.kind === "battlefield" && a.id === b.id;
  const moveInteraction: MoveInteraction = {
    selected: group,
    canMove: (id) => movable.has(id),
    toggle: (id) => {
      setError(null);
      setSelection(null);
      const ids = group.includes(id) ? group.filter((other) => other !== id) : [...group, id];
      setMoving(ids.length > 0 ? { ids, view } : null);
    },
    canMoveTo: (location) => destinations.some((legal) => sameLocation(legal, location)),
    moveTo: (location) => {
      // Relê na confirmação, como no jogar carta.
      const intent = moveIntentFor(
        controller.legalIntents(controller.viewer),
        controller.viewer,
        group.map(cardInstanceId),
        location,
      );
      setMoving(null);
      if (!intent) {
        setError("These units can no longer move there.");
        return;
      }
      const result = dispatch(intent);
      setError(result.ok ? null : `Couldn't move: ${result.error.message}`);
    },
  };
  const cancelMove = () => setMoving(null);
  const cancel = () => setSelection(null);
  const canPlayAt = (location: PlayLocation) =>
    selected !== null && playIntentFor(intents, cardInstanceId(selected), location) !== undefined;
  const payment = (state: GameState, id: string) => {
    const cardId = cardInstanceId(id);
    const card = state.cards[cardId];
    const def = card && defs[card.defId];
    if (!def) return null;
    const cost = prospectiveCost(state, controller.viewer, cardId, def, defs, rules);
    return (
      cost &&
      autoPay(state, controller.viewer, cost, defs, {
        cardDomains: def.domains,
        keepFor: state.players[controller.viewer].hand.filter((other) => other !== id),
      })
    );
  };
  const play = (location?: PlayLocation) => {
    if (!selected) return;
    // Re-read at confirmation: never send the intent/payment from an older render.
    const current = controller.getView(controller.viewer);
    const intent = playIntentFor(
      controller.legalIntents(controller.viewer),
      cardInstanceId(selected),
      location,
    );
    // The engine's own payment when auto-pay finds none (it should not happen).
    const payWith = intent ? (payment(current, selected) ?? intent.payWith ?? []) : null;
    if (!intent || !payWith) {
      setError("This card can no longer be played here.");
      cancel();
      return;
    }
    const result = dispatch({ ...intent, payWith });
    const name = defs[current.cards[cardInstanceId(selected)]?.defId ?? ""]?.name ?? "the card";
    setError(result.ok ? null : `Couldn't play ${name}: ${result.error.message}`);
    cancel();
  };
  const reason = (id: string): string | null => {
    if (playable.has(id)) return null;
    if (view.status.kind === "finished") return "Game over";
    if (view.chain.priority !== controller.viewer) return "No Priority";
    // Same order as the engine's legal intents: timing first, then the cost.
    const timing = timingOf(view, defs, cardInstanceId(id), rules.effectProviders);
    if (view.chain.items.length > 0 && timing !== "reaction") return "Only Reactions now";
    if (view.showdown !== null && timing === "normal") return "Not during a Showdown";
    const card = view.cards[cardInstanceId(id)];
    const def = card && defs[card.defId];
    const cost =
      def && prospectiveCost(view, controller.viewer, cardInstanceId(id), def, defs, rules);
    if (cost && !payment(view, id)) return "Insufficient runes";
    return "Cannot play now";
  };
  const cardName = selected ? defs[view.cards[cardInstanceId(selected)]!.defId]?.name : null;
  const noLocation =
    selected !== null && playIntentFor(intents, cardInstanceId(selected)) !== undefined;
  return (
    <PlayContext.Provider
      value={{
        selected,
        reason,
        select: (id) => {
          setError(null);
          cancelMove();
          setSelection(selected === id ? null : { id, view });
        },
        choose: (id) => {
          setError(null);
          cancelMove();
          setSelection({ id, view });
        },
        cancel,
        canPlayAt,
        play,
      }}
    >
      <MoveContext.Provider value={moveInteraction}>
        <div
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              cancel();
              cancelMove();
            }
          }}
        >
          <Table table={buildTableView(view, defs, controller.viewer)} />
          {selected ? (
            <div className={styles.prompt}>
              <p role="status">
                {noLocation
                  ? `Play ${cardName}?`
                  : `${cardName}: choose a highlighted location to play.`}
              </p>
              {noLocation ? (
                <button type="button" className={styles.confirm} onClick={() => play()}>
                  Confirm play
                </button>
              ) : null}
              <button type="button" onClick={cancel}>
                Cancel
              </button>
            </div>
          ) : null}
          {group.length > 0 ? (
            <div className={styles.prompt}>
              <p role="status">
                {destinations.length === 0
                  ? "These units can't move to the same place. Deselect one."
                  : `${group.length === 1 ? "1 unit" : `${group.length} units`} selected. Tap a highlighted destination or another ready unit.`}
              </p>
              <button type="button" onClick={cancelMove}>
                Cancel
              </button>
            </div>
          ) : null}
          {error ? (
            <div className={styles.notice} role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => setError(null)}>
                Dismiss
              </button>
            </div>
          ) : null}
        </div>
      </MoveContext.Provider>
    </PlayContext.Provider>
  );
}
