"use client";

import { useState } from "react";
import {
  cardInstanceId,
  DEFAULT_RULES,
  prospectiveCost,
  type CardDefinitionMap,
  type GameState,
  type PlayLocation,
} from "@/lib/sim/engine";
import { autoPay, buildTableView } from "@/lib/sim/client";
import {
  playIntentFor,
  playableCards,
  useDispatch,
  useLegalIntents,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import { PlayContext } from "./play-interaction";
import { Table } from "./Table";
import styles from "./play.module.css";

/** Interaction layer over the read-only table; only the driver commits a play. */
export function PlayTable({ defs }: { defs: CardDefinitionMap }) {
  const controller = useMatchController();
  const view = useView();
  const intents = useLegalIntents();
  const dispatch = useDispatch();
  const [selection, setSelection] = useState<{ id: string; view: GameState } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = selection?.view === view ? selection.id : null;
  const playable = new Set<string>(playableCards(intents));
  const cancel = () => setSelection(null);
  const canPlayAt = (location: PlayLocation) =>
    selected !== null && playIntentFor(intents, cardInstanceId(selected), location) !== undefined;
  const payment = (state: GameState, id: string) => {
    const cardId = cardInstanceId(id);
    const card = state.cards[cardId];
    const def = card && defs[card.defId];
    if (!def) return null;
    const cost = prospectiveCost(state, controller.viewer, cardId, def, defs, DEFAULT_RULES);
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
    const payWith = payment(current, selected);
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
    if (!payment(view, id)) return "Insufficient runes";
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
          setSelection(selected === id ? null : { id, view });
        },
        cancel,
        canPlayAt,
        play,
      }}
    >
      <div
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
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
              <button type="button" onClick={() => play()}>
                Play {cardName}
              </button>
            ) : null}
            <button type="button" onClick={cancel}>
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
    </PlayContext.Provider>
  );
}
