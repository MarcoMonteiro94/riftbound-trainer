"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  cardInstanceId,
  coversPlayCost,
  prospectiveCost,
  timingOf,
  type GameState,
  type Location,
  spendContext,
  type PlayLocation,
  type RuneActivation,
  type Seat,
} from "@/lib/sim/engine";
import { autoPay, buildTableView, type CardView, type TableView } from "@/lib/sim/client";
import {
  groupMoveDestinations,
  legalLocationsFor,
  moveIntentFor,
  movableUnits,
  playIntentFor,
  playableCards,
  useDispatch,
  useLegalIntents,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import { useCardPreview, type PreviewCard } from "@/components/cards";
import { previewOf } from "./Card";
import { PlayContext } from "./play-interaction";
import { CardDetail } from "./help/CardDetail";
import { unplayableNextStep } from "./help/unplayable-help";
import { MoveContext, type MoveInteraction } from "./move-interaction";
import { TargetProvider } from "./targeting";
import { RuneContext, type RuneAbility, type RuneInteraction } from "./rune-interaction";
import { Table } from "./Table";
import styles from "./play.module.css";

export interface PlayTableProps {
  /** The seat playing at this screen (hot-seat, #123); the controller's viewer by default. */
  readonly seat?: Seat;
  /**
   * Practice mode: draw the table from the full state, so the opponent's hand
   * and Main Deck show. Plays still use `seat`'s projection.
   */
  readonly reveal?: boolean;
  /** The selected card for the desktop rail preview, or null. */
  readonly onSelectedPreview?: (card: PreviewCard | null) => void;
  /** The primary turn action, rendered on the board (rule 22). */
  readonly turnAction?: ReactNode;
}

function findCard(table: TableView, id: string): CardView | null {
  const groups: readonly CardView[] = [
    ...table.you.hand,
    ...table.you.champion,
    ...table.you.base,
    ...table.you.trash,
    ...table.you.banishment,
    ...(table.you.legend ? [table.you.legend] : []),
    ...table.opponent.hand,
    ...table.opponent.champion,
    ...table.opponent.base,
    ...table.opponent.trash,
    ...table.opponent.banishment,
    ...(table.opponent.legend ? [table.opponent.legend] : []),
    ...table.battlefields.flatMap((b) => [
      ...b.yourUnits,
      ...b.opponentUnits,
      ...b.gear,
      ...(b.facedown ? [b.facedown] : []),
    ]),
  ];
  return groups.find((card) => card.id === id) ?? null;
}

/** Interaction layer over the read-only table; only the driver commits a play. */
export function PlayTable({
  seat,
  reveal = false,
  onSelectedPreview,
  turnAction,
}: PlayTableProps = {}) {
  const controller = useMatchController();
  const rootRef = useRef<HTMLDivElement>(null);
  const { defs, rules } = controller;
  const me = seat ?? controller.viewer;
  const view = useView(me);
  const intents = useLegalIntents(me);
  const dispatch = useDispatch();
  // `payWith` set: the player is choosing the runes ("Choose runes"); unset: auto-pay.
  const [selection, setSelection] = useState<{
    id: string;
    view: GameState;
    payWith?: readonly RuneActivation[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Card whose play opened the target choice (the projection hides the resume data).
  const [targetSource, setTargetSource] = useState<{
    decisionId: string;
    cardId: string;
    name: string;
  } | null>(null);
  // Altura da mão fixa no celular: a barra de ação senta-se por cima dela (#272).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scope = root.closest('[data-testid="match-table"]') ?? root.ownerDocument;
    const hand = scope.querySelector<HTMLElement>('[data-area="hand"]');
    if (!hand) return;
    const header = scope.querySelector<HTMLElement>('[data-testid="match-header"]');
    const holder = root.closest<HTMLElement>('[data-testid="match-table"]');
    const chainSlot = scope.querySelector<HTMLElement>("[data-chain-slot]");
    const tableEl = scope.querySelector<HTMLElement>('[data-testid="table"]');
    const update = () => {
      const value = `${Math.round(hand.getBoundingClientRect().height)}px`;
      root.style.setProperty("--hand-dock-height", value);
      holder?.style.setProperty("--hand-dock-height", value);
      if (header) {
        const headerHeight = `${Math.round(header.getBoundingClientRect().bottom)}px`;
        root.style.setProperty("--header-height", headerHeight);
        holder?.style.setProperty("--header-height", headerHeight);
      }
      if (chainSlot) {
        const box = chainSlot.getBoundingClientRect();
        for (const target of [root, holder]) {
          if (!target) continue;
          target.style.setProperty("--chain-slot-top", `${box.top}px`);
          target.style.setProperty("--chain-slot-left", `${box.left}px`);
          target.style.setProperty("--chain-slot-width", `${box.width}px`);
          target.style.setProperty("--chain-slot-height", `${box.height}px`);
        }
      }
    };
    update();
    window.addEventListener("resize", update);
    const cleanup = () => window.removeEventListener("resize", update);
    if (typeof ResizeObserver === "undefined") return cleanup;
    const observer = new ResizeObserver(update);
    observer.observe(hand);
    if (header) observer.observe(header);
    if (chainSlot) observer.observe(chainSlot);
    if (tableEl) observer.observe(tableEl);
    return () => {
      observer.disconnect();
      cleanup();
    };
  }, []);
  const selected = selection?.view === view ? selection.id : null;
  // A card that cannot be played now: its detail surface shows the card, the
  // engine reason and the next step (#268). State-change bounded like selection.
  const [detail, setDetail] = useState<{ id: string; view: GameState } | null>(null);
  const detailId = detail?.view === view ? detail.id : null;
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
        controller.legalIntents(me),
        me,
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
  const cancel = () => {
    setSelection(null);
    setDetail(null);
  };
  const pendingDecision = view.pendingDecision;
  const targetMode =
    targetSource !== null &&
    pendingDecision !== null &&
    pendingDecision.id === targetSource.decisionId &&
    pendingDecision.seat === me &&
    pendingDecision.kind === "chooseObjects"
      ? {
          decisionId: pendingDecision.id,
          sourceName: targetSource.name,
          eligible: new Set(
            pendingDecision.options.filter(
              (option): option is string => typeof option === "string",
            ),
          ),
          cancel: () => cancelTarget(),
        }
      : null;
  function cancelTarget() {
    const undone = controller.undo();
    setTargetSource(null);
    setSelection(null);
    if (!undone) {
      setError("Can't cancel the target choice.");
      return;
    }
    setError(null);
  }
  const canPlayAt = (location: PlayLocation) =>
    selected !== null && playIntentFor(intents, cardInstanceId(selected), location) !== undefined;
  const payment = (state: GameState, id: string) => {
    const cardId = cardInstanceId(id);
    const card = state.cards[cardId];
    const def = card && defs[card.defId];
    if (!def) return null;
    const cost = prospectiveCost(state, me, cardId, def, defs, rules);
    return (
      cost &&
      autoPay(state, me, cost, defs, {
        cardDomains: def.domains,
        keepFor: state.players[me].hand.filter((other) => other !== id),
        context: spendContext(state, { kind: "playCard", cardType: def.type }),
      })
    );
  };
  const chosen = selection?.view === view ? (selection.payWith ?? null) : null;
  const covers =
    selected !== null &&
    chosen !== null &&
    coversPlayCost(view, me, cardInstanceId(selected), chosen, defs, rules);
  const exhaustsFirst = (picks: readonly RuneActivation[]) => [
    ...picks.filter((pick) => pick.ability === "exhaust"),
    ...picks.filter((pick) => pick.ability === "recycle"),
  ];
  const startChoosing = () => {
    if (!selected) return;
    setSelection({ id: selected, view, payWith: payment(view, selected) ?? [] });
  };
  const toggleRune = (runeId: string, ability: RuneAbility) => {
    if (!selection || !chosen) return;
    const has = chosen.some((pick) => pick.runeId === runeId && pick.ability === ability);
    const next = has
      ? chosen.filter((pick) => !(pick.runeId === runeId && pick.ability === ability))
      : [...chosen, { runeId, ability }];
    setSelection({ ...selection, payWith: next });
  };
  const runeInteraction: RuneInteraction = {
    canActivate: (runeId, ability) =>
      intents.some(
        (intent) =>
          intent.type === "activateRune" && intent.runeId === runeId && intent.ability === ability,
      ),
    activate: (runeId, ability) => {
      const intent = controller
        .legalIntents(me)
        .find(
          (other) =>
            other.type === "activateRune" && other.runeId === runeId && other.ability === ability,
        );
      if (!intent) {
        setError("This rune can no longer be used.");
        return;
      }
      const result = dispatch(intent);
      setError(result.ok ? null : `Couldn't use the rune: ${result.error.message}`);
    },
    picked: chosen,
    toggle: toggleRune,
  };
  const play = (location?: PlayLocation) => {
    if (!selected) return;
    // Re-read at confirmation: never send the intent/payment from an older render.
    const current = controller.getView(me);
    if (chosen && !coversPlayCost(current, me, cardInstanceId(selected), chosen, defs, rules)) {
      setError("The chosen runes don't cover the cost.");
      return;
    }
    const cardId = cardInstanceId(selected);
    const intent = playIntentFor(controller.legalIntents(me), cardId, location);
    // The engine's own payment when auto-pay finds none (it should not happen).
    const payWith = intent
      ? chosen
        ? exhaustsFirst(chosen)
        : (payment(current, selected) ?? intent.payWith ?? [])
      : null;
    if (!intent || !payWith) {
      setError("This card can no longer be played here.");
      cancel();
      return;
    }
    const result = dispatch({ ...intent, payWith });
    const name = defs[current.cards[cardId]?.defId ?? ""]?.name ?? "the card";
    setError(result.ok ? null : `Couldn't play ${name}: ${result.error.message}`);
    if (result.ok) {
      const pending = controller.getView(me).pendingDecision;
      if (
        pending !== null &&
        pending.seat === me &&
        pending.kind === "chooseObjects" &&
        pending.id !== pendingDecision?.id
      ) {
        setTargetSource({ decisionId: pending.id, cardId, name });
      }
    }
    cancel();
  };
  const autoPayCard = (id: string) => {
    setError(null);
    setDetail(null);
    cancelMove();
    const cardId = cardInstanceId(id);
    const current = controller.getView(me);
    const intents = controller.legalIntents(me);
    const name = defs[current.cards[cardId]?.defId ?? ""]?.name ?? "the card";
    let intent = playIntentFor(intents, cardId);
    if (!intent) {
      const locations = legalLocationsFor(intents, cardId);
      if (locations.length === 1) intent = playIntentFor(intents, cardId, locations[0]);
    }
    if (!intent) {
      // More than one destination (or no play): let the player pick on the board.
      setSelection({ id, view });
      return;
    }
    const payWith = payment(current, id) ?? intent.payWith ?? [];
    const result = dispatch({ ...intent, payWith });
    setError(result.ok ? null : `Couldn't play ${name}: ${result.error.message}`);
    if (result.ok) {
      const pending = controller.getView(me).pendingDecision;
      if (
        pending !== null &&
        pending.seat === me &&
        pending.kind === "chooseObjects" &&
        pending.id !== pendingDecision?.id
      ) {
        setTargetSource({ decisionId: pending.id, cardId, name });
      }
    }
    setSelection(null);
  };
  const reason = (id: string): string | null => {
    if (playable.has(id)) return null;
    if (view.status.kind === "finished") return "Game over";
    if (view.chain.priority !== me) return "No Priority";
    // Same order as the engine's legal intents: timing first, then the cost.
    const timing = timingOf(view, defs, cardInstanceId(id), rules.effectProviders);
    if (view.chain.items.length > 0 && timing !== "reaction") return "Only Reactions now";
    if (view.showdown !== null && timing === "normal") return "Not during a Showdown";
    const card = view.cards[cardInstanceId(id)];
    const def = card && defs[card.defId];
    const cost = def && prospectiveCost(view, me, cardInstanceId(id), def, defs, rules);
    if (cost && !payment(view, id)) return "Insufficient runes";
    return "Cannot play now";
  };
  const config = controller.config;
  const runeDeckNames = config
    ? {
        p1: defs[config.players.p1.runeDeck[0] ?? ""]?.name,
        p2: defs[config.players.p2.runeDeck[0] ?? ""]?.name,
      }
    : undefined;
  const table = reveal
    ? buildTableView(controller.getState(), defs, me, rules.effectProviders, {
        revealOpponentDeck: true,
        runeDeckNames,
      })
    : buildTableView(view, defs, me, rules.effectProviders, { runeDeckNames });
  const detailCard = detailId
    ? ([
        ...table.you.hand,
        ...table.you.champion,
        ...table.you.base,
        ...table.you.trash,
        ...table.you.banishment,
      ].find((card) => card.id === detailId) ?? null)
    : null;
  const detailReason = detailId ? reason(detailId) : null;
  const locationName = (location: PlayLocation | Location): string => {
    if (location.kind === "base") return location.seat === me ? "Your Base" : "Opponent's Base";
    return (
      table.battlefields.find((battlefield) => battlefield.id === String(location.id))?.name ??
      "Battlefield"
    );
  };
  const cardName = selected ? defs[view.cards[cardInstanceId(selected)]!.defId]?.name : null;
  const selectedCard = selected === null ? null : findCard(table, selected);
  const viewCard = useCardPreview(selectedCard === null ? null : previewOf(selectedCard), {
    clickToOpen: true,
    hover: false,
  });
  const selectedCardRef = useRef(selectedCard);
  const selectedId = selectedCard?.id ?? null;
  useEffect(() => {
    selectedCardRef.current = selectedCard;
  });
  useEffect(() => {
    if (!onSelectedPreview) return;
    const card = selectedCardRef.current;
    onSelectedPreview(card === null ? null : previewOf(card));
  }, [selectedId, onSelectedPreview]);
  const noLocation =
    selected !== null && playIntentFor(intents, cardInstanceId(selected)) !== undefined;
  const onlyLocation = selected ? legalLocationsFor(intents, cardInstanceId(selected)) : [];
  // Choosing runes: Confirm plays where it can only be played; otherwise tap a destination.
  const canConfirm = noLocation || onlyLocation.length === 1;
  const showDestinations = selected !== null && !noLocation && !canConfirm;
  return (
    <PlayContext.Provider
      value={{
        selected,
        reason,
        select: (id) => {
          setError(null);
          setDetail(null);
          cancelMove();
          setSelection(selected === id ? null : { id, view });
        },
        explain: (id) => {
          setError(null);
          setDetail({ id, view });
        },
        choose: (id) => {
          setError(null);
          setDetail(null);
          cancelMove();
          setSelection({ id, view });
        },
        cancel,
        canPlayAt,
        play,
        autoPay: autoPayCard,
      }}
    >
      <RuneContext.Provider value={runeInteraction}>
        <MoveContext.Provider value={moveInteraction}>
          <div
            ref={rootRef}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                if (targetMode !== null) {
                  cancelTarget();
                  return;
                }
                setError(null);
                cancel();
                cancelMove();
              }
            }}
          >
            <TargetProvider value={targetMode}>
              <Table table={table} turnAction={turnAction} />
            </TargetProvider>
            {targetMode !== null ? (
              <div
                className={styles.targetToast}
                role="status"
                data-testid="target-toast"
                data-preview-avoid
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="1" />
                  <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                </svg>
                <p>Choose target from {targetMode.sourceName}</p>
                <button type="button" onClick={targetMode.cancel}>
                  Cancel
                </button>
              </div>
            ) : null}
            {selected || group.length > 0 || error ? (
              <div
                className={styles.actionBar}
                data-testid="play-action"
                data-preview-avoid
                role="region"
                aria-label="Play action"
              >
                {selected ? (
                  <div className={styles.prompt}>
                    <p role="status">
                      {chosen
                        ? covers
                          ? `${cardName}: the chosen runes cover the cost.${canConfirm ? "" : " Choose a highlighted location to play."}`
                          : `${cardName}: choose runes to cover the cost.`
                        : noLocation
                          ? `Play ${cardName}?`
                          : `${cardName}: choose a highlighted location to play.`}
                    </p>
                    {showDestinations ? (
                      <div className={styles.destinationRow}>
                        {onlyLocation.map((location) => (
                          <button
                            key={
                              location.kind === "base"
                                ? `base-${location.seat}`
                                : `battlefield-${location.id}`
                            }
                            type="button"
                            onClick={() => play(location)}
                          >
                            Play at {locationName(location)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className={styles.promptActions}>
                      {selectedCard !== null && previewOf(selectedCard) !== null ? (
                        <button type="button" aria-haspopup="dialog" {...viewCard.bind}>
                          View card
                        </button>
                      ) : null}
                      {(chosen ? canConfirm : noLocation) ? (
                        <button
                          type="button"
                          className={styles.confirm}
                          disabled={chosen !== null && !covers}
                          onClick={() => play(noLocation ? undefined : onlyLocation[0])}
                        >
                          Confirm play
                        </button>
                      ) : null}
                      {chosen ? null : (
                        <button type="button" onClick={startChoosing}>
                          Choose runes
                        </button>
                      )}
                      <button type="button" onClick={cancel}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
                {group.length > 0 ? (
                  <div className={styles.prompt}>
                    <p role="status">
                      {destinations.length === 0
                        ? "These units can't move to the same place. Deselect one."
                        : `${group.length === 1 ? "1 unit" : `${group.length} units`} selected. Tap a highlighted destination or another ready unit.`}
                    </p>
                    {destinations.length > 0 ? (
                      <div className={styles.destinationRow}>
                        {destinations.map((destination) => (
                          <button
                            key={
                              destination.kind === "base"
                                ? `base-${destination.seat}`
                                : `battlefield-${destination.id}`
                            }
                            type="button"
                            onClick={() => moveInteraction.moveTo(destination)}
                          >
                            Move to {locationName(destination)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className={styles.promptActions}>
                      <button type="button" onClick={cancelMove}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
                {error ? (
                  <div className={styles.notice} role="alert">
                    <p>{error}</p>
                    <div className={styles.promptActions}>
                      <button type="button" onClick={() => setError(null)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            {detailCard && detailReason ? (
              <CardDetail
                card={detailCard}
                reason={detailReason}
                nextStep={unplayableNextStep(detailReason)}
                onClose={() => setDetail(null)}
              />
            ) : null}
            {viewCard.portal}
          </div>
        </MoveContext.Provider>
      </RuneContext.Provider>
    </PlayContext.Provider>
  );
}
