"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  cardInstanceId,
  coversPlayCost,
  prospectiveCost,
  timingOf,
  type GameState,
  type IntentInput,
  type Location,
  spendContext,
  type PlayLocation,
  type RuneActivation,
  type Seat,
} from "@/lib/sim/engine";
import {
  autoPay,
  buildTableView,
  decideIntentFor,
  equipIntentFor,
  equipableCards,
  ONLY_FRIENDLY_TARGETS_WARNING,
  autoPlayPreview,
  autoPlaySummary,
  executionLabel,
  objectBounds,
  targetSides,
  targetSidesLabel,
  type CardView,
  type DispatchResult,
  type TableView,
} from "@/lib/sim/client";
import {
  groupMoveDestinations,
  legalLocationsFor,
  moveIntentFor,
  movableUnits,
  playIntentFor,
  playableCards,
  useDispatch,
  useIntentRejection,
  useLegalIntents,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import { useCardPreview, type PreviewCard } from "@/components/cards";
import { previewOf } from "./Card";
import { CardAction } from "./card-action";
import { describeAbility } from "./ability-label";
import { AbilityContext, AbilityCost, type AbilityInteraction } from "./ability-interaction";
import abilityStyles from "./ability.module.css";
import { PlayContext } from "./play-interaction";
import { CardDetail } from "./help/CardDetail";
import { unplayableNextStep } from "./help/unplayable-help";
import { MoveContext, type MoveInteraction } from "./move-interaction";
import { TargetProvider } from "./targeting";
import { useMarkTargeting, usePick } from "./pick-interaction";
import { moveDestinationChoice, playLocationChoice } from "./decision-layout";
import { RuneContext, type RuneAbility, type RuneInteraction } from "./rune-interaction";
import { Table } from "./Table";
import { useOpponentName } from "./opponent-name";
import { MainActionBand } from "./MainActionBand";
import { ChainAction, useMainAction } from "./ChainPanel";
import { MainActionOverlay } from "./MainActionOverlays";
import { useMainButtonDesktop, useMainButtonPosition } from "./use-main-button-position";
import { useResponseWindow } from "./response-window-context";
import type { SeatCosmetics } from "@/lib/cosmetics";
import { deriveSpotlight, showdownBattlefieldName } from "@/lib/sim/client/online/focus-cues";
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
  /** How the other seat is named on the board: "Bot" in a match against the bot (#749). */
  readonly opponentName?: string;
  /** Cosméticos por assento (#1019). */
  readonly cosmetics?: Partial<Record<Seat, SeatCosmetics>>;
  /** Alt art por assento: nome da carta → URL oficial visível. */
  readonly cardArts?: Readonly<Partial<Record<Seat, Readonly<Record<string, string>>>>>;
}

type SelectionMode = "play" | "hide" | "equip";

interface Selection {
  readonly id: string;
  readonly mode: SelectionMode;
  readonly payWith?: readonly RuneActivation[];
  /** Choosing which battlefield to hide the card at (#605). */
  readonly hiding?: boolean;
}

type ToastIconKind = "target" | "error" | "runes" | "view" | "close" | "check";

/** The toast and card action glyphs: decorative, the buttons carry their own names. */
function ToastIcon({ kind }: { kind: ToastIconKind }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "target" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="1" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
        </>
      ) : kind === "error" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v6M12 16.5v.5" />
        </>
      ) : kind === "view" ? (
        <>
          <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      ) : kind === "check" ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : kind === "runes" ? (
        <path d="M12 2l8 10-8 10-8-10z M12 7v10" />
      ) : (
        <path d="M6 6l12 12M18 6L6 18" />
      )}
    </svg>
  );
}

/** A click inside one of these is a choice, not a tap away from the play. */
const KEEPS_SELECTION =
  'button, a, input, select, textarea, label, [role="button"], [role="dialog"], [role="menu"], [data-card-action], [data-preview-avoid]';

/** The cards with the gear attached to each (#618). */
const andAttached = (cards: readonly CardView[]): readonly CardView[] =>
  cards.flatMap((card) => [card, ...(card.equipped ?? [])]);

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
  return andAttached(groups).find((card) => card.id === id) ?? null;
}

/** Interaction layer over the read-only table; only the driver commits a play. */
export function PlayTable({
  seat,
  reveal = false,
  onSelectedPreview,
  turnAction,
  opponentName,
  cosmetics,
  cardArts,
}: PlayTableProps = {}) {
  const controller = useMatchController();
  const rootRef = useRef<HTMLDivElement>(null);
  const { defs, rules } = controller;
  const me = seat ?? controller.viewer;
  const mainButtonPosition = useMainButtonPosition();
  const mainButtonDesktop = useMainButtonDesktop();
  const bandMainAction = mainButtonPosition === "center" && mainButtonDesktop;
  const responseWindow = useResponseWindow();
  const mainAction = useMainAction(me);
  const view = useView(me);
  const intents = useLegalIntents(me);
  const dispatch = useDispatch();
  const contextOpponent = useOpponentName();
  const opponentLabel = opponentName ?? contextOpponent;
  const spotlight = deriveSpotlight({
    seat: me,
    view,
    legalIntents: intents,
    opponentName: opponentLabel,
    battlefieldName: showdownBattlefieldName(view, defs),
  });
  // `payWith` set: the player is choosing the runes ("Choose runes"); unset: auto-pay.
  const [selection, setSelection] = useState<Selection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rejection = useIntentRejection();
  const rejectionNonce = useRef(0);
  // The brief check where a play or a move was confirmed (#536); the last press says where.
  const [confirmFx, setConfirmFx] = useState<{ x: number; y: number; n: number } | null>(null);
  const lastPress = useRef<{ x: number; y: number; at: number } | null>(null);
  function confirmed() {
    const press = lastPress.current;
    let point: { x: number; y: number } | null = null;
    if (press !== null && performance.now() - press.at < 1500) point = press;
    else if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
    ) {
      const box = document.activeElement.getBoundingClientRect();
      point = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }
    if (point === null) return;
    setConfirmFx((current) => ({ x: point.x, y: point.y, n: (current?.n ?? 0) + 1 }));
  }
  // Card whose play opened the target choice (the projection hides the resume data).
  const [targetSource, setTargetSourceState] = useState<{
    decisionId: string;
    cardId: string;
    name: string;
    /** 820.2: the latest [Repeat] execution whose choice opened on the table. */
    execution?: number;
  } | null>(null);
  // #579: the pick learns, in the same update, that the choice is a play's
  // target, so one tap answers it and the phone opens no sheet over the hand.
  const markTargeting = useMarkTargeting();
  const pick = usePick();
  const setTargetSource = (source: typeof targetSource) => {
    setTargetSourceState(source);
  };
  // Online: a queued play only reveals its target decision in a later server `state`.
  const [pendingTarget, setPendingTarget] = useState<{
    readonly decisionIdBefore: string | null;
    readonly cardId: string;
    readonly name: string;
    readonly seq: number;
  } | null>(null);
  const noteQueuedTarget = (result: DispatchResult, cardId: string, name: string) => {
    if (!result.ok || result.queued !== true) return;
    const current = controller.getView(me);
    setPendingTarget({
      decisionIdBefore: current.pendingDecision?.id ?? null,
      cardId,
      name,
      seq: current.seq,
    });
  };
  // State adjusted during render (same commit): the queued play's decision arrived.
  if (pendingTarget !== null && view.seq > pendingTarget.seq) {
    const pending = view.pendingDecision;
    setPendingTarget(null);
    if (
      pending !== null &&
      pending.seat === me &&
      pending.kind === "chooseObjects" &&
      pending.id !== pendingTarget.decisionIdBefore
    ) {
      setTargetSourceState({
        decisionId: pending.id,
        cardId: pendingTarget.cardId,
        name: pendingTarget.name,
      });
    }
  }
  // #1390: "Deal 3 to a unit. Deal 3 to a unit." asks one target per line while the spell is
  // played; #1407: each [Repeat] execution starts on the table too. Keep the table target mode
  // for those choices of the same play; the others ("up to 1 other") open the decision sheet.
  if (targetSource !== null) {
    const pending = view.pendingDecision;
    if (pending === null) {
      setTargetSourceState(null);
    } else if (
      pending.seat === me &&
      pending.kind === "chooseObjects" &&
      pending.params.source === targetSource.cardId &&
      pending.id !== targetSource.decisionId
    ) {
      const { min, max } = objectBounds(pending);
      const execution = Number(pending.params.execution ?? 1);
      if ((min === 1 && max === 1) || execution > (targetSource.execution ?? 1)) {
        setTargetSourceState({ ...targetSource, decisionId: pending.id, execution });
      }
    }
  }
  if (rejection !== null && rejection.nonce !== rejectionNonce.current) {
    rejectionNonce.current = rejection.nonce;
    setError(rejection.message);
    setPendingTarget(null);
  }
  useEffect(() => {
    markTargeting(targetSource?.decisionId ?? null);
  }, [targetSource?.decisionId, markTargeting]);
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
        // On phones the header is a fixed icon column (#504), not a row: the
        // overlays start at the top of the viewport.
        const fixed = getComputedStyle(header).position === "fixed";
        const headerHeight = `${fixed ? 0 : Math.round(header.getBoundingClientRect().bottom)}px`;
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
  // #764: after playing an Equipment (its definition), its Equip prompt opens by itself once legal.
  const [equipOffer, setEquipOffer] = useState<{ defId: string; turn: number } | null>(null);
  // A card that cannot be played now: its detail surface shows the card, the
  // engine reason and the next step (#268).
  const [detail, setDetail] = useState<{ id: string; view: GameState } | null>(null);
  const detailId = detail?.view === view ? detail.id : null;
  const playable = new Set<string>(playableCards(intents));
  // #605: [Hidden] cards the player can hide now, and the battlefields each can go to.
  const hideTargets = (id: string | null): string[] =>
    id === null
      ? []
      : [
          ...new Set(
            intents.flatMap((intent) =>
              intent.type === "hide" && intent.cardId === id
                ? [intent.battlefieldId as string]
                : [],
            ),
          ),
        ];
  const hideable = new Set<string>(
    intents.flatMap((intent) => (intent.type === "hide" ? [intent.cardId as string] : [])),
  );
  const equipable = new Set<string>(equipableCards(intents));
  const movable = new Set<string>(movableUnits(intents));
  const abilityAvailable = (id: string) =>
    intents.some(
      (intent) =>
        intent.type === "activateAbility" &&
        intent.sourceId === id &&
        !intent.abilityId.startsWith("kw:equip:"),
    );
  const selectionModeFor = (id: string): SelectionMode =>
    playable.has(id) ? "play" : hideable.has(id) ? "hide" : "equip";
  const selectionLegal = (candidate: Selection): boolean => {
    if (candidate.hiding === true) return hideTargets(candidate.id).length > 0;
    if (candidate.mode === "play") return playable.has(candidate.id);
    if (candidate.mode === "hide") return hideable.has(candidate.id);
    return equipable.has(candidate.id);
  };
  const movingLegal = (ids: readonly string[]): boolean =>
    ids.length > 0 &&
    ids.every((id) => movable.has(id)) &&
    groupMoveDestinations(intents, ids.map(cardInstanceId)).length > 0;
  // Unidades selecionadas para mover; a seleção vale enquanto a mesma ação
  // seguir legal no estado novo (#1266).
  const [moving, setMoving] = useState<{ ids: readonly string[] } | null>(null);
  // #617: the card whose activated abilities are open in the action popover.
  const [abilitySel, setAbilitySel] = useState<{ id: string } | null>(null);
  // State adjusted during render (same commit): a selection survives a new
  // server state while its action is still legal, and is cleared when it is not (#1266).
  if (selection !== null && !selectionLegal(selection)) setSelection(null);
  if (moving !== null && !movingLegal(moving.ids)) setMoving(null);
  if (abilitySel !== null && !abilityAvailable(abilitySel.id)) setAbilitySel(null);
  const activeSelection = selection !== null && selectionLegal(selection) ? selection : null;
  const picked = activeSelection?.id ?? null;
  const offered =
    equipOffer === null || equipOffer.turn !== view.turn.number
      ? null
      : ([...equipable].find((id) => view.cards[cardInstanceId(id)]?.defId === equipOffer.defId) ??
        null);
  const selected = picked ?? offered;
  const group = moving !== null && movingLegal(moving.ids) ? moving.ids : [];
  const abilityOpen = abilitySel !== null && abilityAvailable(abilitySel.id) ? abilitySel.id : null;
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
      setEquipOffer(null);
      setAbilitySel(null);
      const ids = group.includes(id) ? group.filter((other) => other !== id) : [...group, id];
      setMoving(ids.length > 0 ? { ids } : null);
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
      if (result.ok) confirmed();
    },
  };
  const cancelMove = () => setMoving(null);
  const isGear = (defId: string | undefined) => defs[defId ?? ""]?.type === "gear";
  const cancel = () => {
    setEquipOffer(null);
    setSelection(null);
    setDetail(null);
    setAbilitySel(null);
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
  const targetTally =
    targetMode !== null && pendingDecision !== null
      ? targetSides(view, defs, pendingDecision)
      : null;
  const targetSidesText = targetTally !== null ? targetSidesLabel(targetTally) : null;
  function cancelTarget() {
    if (controller.online) return;
    const undone = controller.undo();
    setTargetSource(null);
    setSelection(null);
    if (!undone) {
      setError("Can't cancel the target choice.");
      return;
    }
    setError(null);
  }
  const hiding = activeSelection?.hiding === true;
  // #1389: a token's Location is asked for on the table, with the same "Play here" as a unit;
  // #1418: and a Move destination, with "Move here".
  const moveChoice = moveDestinationChoice(pendingDecision);
  const tokenPlay =
    pendingDecision !== null &&
    pendingDecision.seat === me &&
    (moveChoice || playLocationChoice(pendingDecision))
      ? pendingDecision
      : null;
  const tokenAnswer = (location: PlayLocation): string | undefined => {
    // "base" is the Base of who plays the token, or of the unit that moves.
    const moving = tokenPlay?.params.units;
    const baseSeat =
      moveChoice && Array.isArray(moving)
        ? view.cards[cardInstanceId(String(moving[0]))]?.controller
        : me;
    const answer =
      location.kind === "base" ? (location.seat === baseSeat ? "base" : undefined) : location.id;
    return tokenPlay?.options.includes(answer ?? null) ? answer : undefined;
  };
  const canPlayAt = (location: PlayLocation) =>
    tokenPlay !== null
      ? tokenAnswer(location) !== undefined
      : !hiding &&
        selected !== null &&
        playIntentFor(intents, cardInstanceId(selected), location) !== undefined;
  const canHideAt = (battlefieldId: string) =>
    hiding && selected !== null && hideTargets(selected).includes(battlefieldId);
  // #605: hide the selected card at a battlefield, paying Hide's cost with the engine's own payment.
  const hideAt = (battlefieldId: string) => {
    if (!selected) return;
    // Re-read at confirmation, as for a play: never send an intent from an older render.
    const current = controller.getView(me);
    const cardId = cardInstanceId(selected);
    const intent = controller
      .legalIntents(me)
      .find(
        (other) =>
          other.type === "hide" && other.cardId === cardId && other.battlefieldId === battlefieldId,
      );
    const name = defs[current.cards[cardId]?.defId ?? ""]?.name ?? "the card";
    if (!intent) {
      setError(`${name} can no longer be hidden there.`);
      cancel();
      return;
    }
    const result = dispatch(intent);
    setError(result.ok ? null : `Couldn't hide ${name}: ${result.error.message}`);
    if (result.ok) confirmed();
    cancel();
  };
  const startHiding = () => {
    if (!selected) return;
    const targets = hideTargets(selected);
    if (targets.length === 1) hideAt(targets[0]!);
    else setSelection({ id: selected, mode: "hide", hiding: true });
  };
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
  // "Choose runes" only when there is a real choice: some rune the auto payment leaves
  // could pay instead (a spare ready rune, or another rune to recycle).
  const hasRuneChoice = (id: string) => {
    const picks = payment(view, id);
    if (!picks || picks.length === 0) return false;
    const runes = view.players[me].base.filter((runeId) => {
      const card = view.cards[runeId];
      return card !== undefined && card.controller === me && defs[card.defId]?.type === "rune";
    });
    const ready = runes.filter((runeId) => !view.cards[runeId]!.exhausted).length;
    const exhausts = picks.filter((pick) => pick.ability === "exhaust").length;
    const recycles = picks.filter((pick) => pick.ability === "recycle").length;
    return ready > exhausts || (recycles > 0 && runes.length > recycles);
  };
  const chosen = activeSelection?.payWith ?? null;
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
    setSelection({ id: selected, mode: "play", payWith: payment(view, selected) ?? [] });
  };
  const toggleRune = (runeId: string, ability: RuneAbility) => {
    if (!activeSelection || !chosen) return;
    const has = chosen.some((pick) => pick.runeId === runeId && pick.ability === ability);
    const next = has
      ? chosen.filter((pick) => !(pick.runeId === runeId && pick.ability === ability))
      : [...chosen, { runeId, ability }];
    setSelection({ ...activeSelection, payWith: next });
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
  // #617: activated abilities (the Legend's, first of all). One option per legal intent.
  const abilityKey = (intent: Extract<IntentInput, { type: "activateAbility" }>) =>
    `${intent.abilityId}:${intent.costChoice ?? 0}`;
  const abilityIntents = (list: readonly IntentInput[], id: string) =>
    list.filter(
      (intent): intent is Extract<IntentInput, { type: "activateAbility" }> =>
        // Equip has its own button (Select → Equip).
        intent.type === "activateAbility" &&
        intent.sourceId === id &&
        !intent.abilityId.startsWith("kw:equip:"),
    );
  const abilityInteraction: AbilityInteraction = {
    optionsOf: (id) => {
      const found = abilityIntents(intents, id);
      if (found.length === 0) return [];
      const view = controller.getView(me);
      return found.map((intent) => {
        const described = describeAbility(
          view,
          defs,
          cardInstanceId(intent.sourceId),
          intent.abilityId,
          intent.costChoice ?? 0,
          rules.effectProviders,
        );
        return { key: abilityKey(intent), ...described };
      });
    },
    selected: abilityOpen,
    toggle: (id) => {
      setError(null);
      setDetail(null);
      setSelection(null);
      cancelMove();
      setEquipOffer(null);
      setAbilitySel(abilityOpen === id ? null : { id });
    },
    activate: (id, key) => {
      // Re-read at confirmation, as for a play: never send an intent from an older render.
      const current = controller.getView(me);
      const intent = abilityIntents(controller.legalIntents(me), id).find(
        (other) => abilityKey(other) === key,
      );
      const name = defs[current.cards[cardInstanceId(id)]?.defId ?? ""]?.name ?? "the card";
      if (!intent) {
        setError(`${name} can no longer be activated.`);
        return;
      }
      setSelection(null);
      setAbilitySel(null);
      cancelMove();
      const result = dispatch(intent);
      setError(result.ok ? null : `Couldn't activate ${name}: ${result.error.message}`);
      if (!result.ok) return;
      noteQueuedTarget(result, cardInstanceId(id), name);
      confirmed();
      const pending = controller.getView(me).pendingDecision;
      if (
        pending !== null &&
        pending.seat === me &&
        pending.kind === "chooseObjects" &&
        pending.id !== pendingDecision?.id
      ) {
        setTargetSource({ decisionId: pending.id, cardId: id, name });
      }
    },
  };
  const play = (location?: PlayLocation) => {
    if (tokenPlay !== null) {
      const answer = location === undefined ? undefined : tokenAnswer(location);
      if (answer === undefined) return;
      const result = dispatch(decideIntentFor(intents, me, tokenPlay.id, answer));
      setError(result.ok ? null : `Couldn't decide: ${result.error.message}`);
      return;
    }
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
      noteQueuedTarget(result, cardId, name);
      confirmed();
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
    if (result.ok && isGear(current.cards[cardId]?.defId)) {
      setEquipOffer({ defId: current.cards[cardId]!.defId, turn: view.turn.number });
    }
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
      setSelection({ id, mode: "play" });
      return;
    }
    const payWith = payment(current, id) ?? intent.payWith ?? [];
    // #741: the quick play never kills the player's own card unseen: the confirmation
    // panel shows what the engine picks (and warns when it is all friendly) first.
    const auto = autoPlayPreview(
      controller.getState(),
      defs,
      rules,
      { ...intent, payWith },
      findCard(table, id)?.rulesText ?? [],
    );
    if (auto?.onlyFriendly === true) {
      setSelection({ id, mode: "play" });
      return;
    }
    const result = dispatch({ ...intent, payWith });
    setError(result.ok ? null : `Couldn't play ${name}: ${result.error.message}`);
    if (result.ok) {
      noteQueuedTarget(result, cardId, name);
      confirmed();
      if (isGear(current.cards[cardId]?.defId))
        setEquipOffer({ defId: current.cards[cardId]!.defId, turn: view.turn.number });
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
  const equipCard = (id: string | null) => {
    if (!id) return;
    setMoving(null);
    const cardId = cardInstanceId(id);
    const current = controller.getView(me);
    const currentIntents = controller.legalIntents(me);
    const intent = equipIntentFor(currentIntents, cardId);
    const name = defs[current.cards[cardId]?.defId ?? ""]?.name ?? "the Equipment";
    if (!intent) {
      setError("This Equipment can no longer be equipped.");
      cancel();
      return;
    }
    const result = dispatch(intent);
    setError(result.ok ? null : `Couldn't equip ${name}: ${result.error.message}`);
    if (result.ok) {
      noteQueuedTarget(result, cardId, name);
      confirmed();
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
  const equip = () => equipCard(selected);
  const reason = (id: string): string | null => {
    if (playable.has(id) || hideable.has(id)) return null;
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
    // 811.1.b: a card hidden this turn waits for a later turn.
    const hiddenHere = view.battlefields.find((bf) => bf.facedown === id);
    if (hiddenHere?.hiddenOnTurn === view.turn.number)
      return "Hidden this turn: play it on a later turn";
    return "Cannot play now";
  };
  const config = controller.config;
  const runeDeckNames = config
    ? {
        p1: defs[config.players.p1.runeDeck[0] ?? ""]?.name,
        p2: defs[config.players.p2.runeDeck[0] ?? ""]?.name,
      }
    : undefined;
  const decorOptions = {
    ...(cosmetics === undefined ? {} : { cosmetics }),
    ...(cardArts === undefined ? {} : { cardArts }),
  };
  const table = reveal
    ? buildTableView(controller.getState(), defs, me, rules.effectProviders, {
        revealOpponentDeck: true,
        runeDeckNames,
        opponentName,
        ...decorOptions,
      })
    : buildTableView(view, defs, me, rules.effectProviders, {
        runeDeckNames,
        opponentName,
        ...decorOptions,
      });
  const detailCard = detailId
    ? ([
        ...table.you.hand,
        ...table.you.champion,
        ...table.you.base,
        ...table.you.trash,
        ...table.you.banishment,
        ...table.battlefields.flatMap((bf) => (bf.facedown ? [bf.facedown] : [])),
      ]
        .flatMap((card) => andAttached([card]))
        .find((card) => card.id === detailId) ?? null)
    : null;
  const detailReason = detailId ? reason(detailId) : null;
  const cardName = selected ? defs[view.cards[cardInstanceId(selected)]!.defId]?.name : null;
  const selectedCard = selected === null ? null : findCard(table, selected);
  // Touch and mouse see the card on the card itself (tap, hover); the keyboard keeps a
  // View card button in the action (#536).
  const abilityCard = abilityOpen === null ? null : findCard(table, abilityOpen);
  const moveCard = group.length === 1 ? findCard(table, group[0]!) : null;
  const viewed = selectedCard ?? abilityCard ?? moveCard;
  const viewCard = useCardPreview(viewed === null ? null : previewOf(viewed), {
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
  // Play straight from the card when it has one place to go; otherwise tap a destination.
  const canConfirm = noLocation || onlyLocation.length === 1;
  const canPlaySelected = selected !== null && playable.has(selected);
  // #741: what the engine picks on its own for the play about to be confirmed (the only
  // viable mode, the only legal target), shown before Play so a bad auto-pick can be cancelled.
  const autoPlay = (() => {
    if (selected === null || !canConfirm || !canPlaySelected || hiding || targetMode !== null) {
      return null;
    }
    if (chosen !== null && !covers) return null;
    const intent = playIntentFor(
      intents,
      cardInstanceId(selected),
      noLocation ? undefined : onlyLocation[0],
    );
    const payWith = intent ? (chosen ? exhaustsFirst(chosen) : payment(view, selected)) : null;
    if (!intent || !payWith) return null;
    return autoPlayPreview(
      controller.getState(),
      defs,
      rules,
      { ...intent, payWith },
      findCard(table, selected)?.rulesText ?? [],
    );
  })();
  const hideTargetIds = hideTargets(selected);
  const equipIntent =
    selected !== null ? equipIntentFor(intents, cardInstanceId(selected)) : undefined;
  const selectedEquip = equipIntent !== undefined && !canConfirm && onlyLocation.length === 0;
  const runeChoice =
    canPlaySelected && selected !== null && chosen === null && !hiding && hasRuneChoice(selected);
  const acting =
    targetMode === null && (selected !== null || group.length > 0 || abilityOpen !== null);
  const dismiss = useRef(() => {});
  dismiss.current = () => {
    setError(null);
    cancel();
    cancelMove();
  };
  // One button per legal ability of a card, in its action popover: "Empower" + the cost icons.
  const abilityButtons = (id: string | null, primary: boolean) => {
    if (id === null) return null;
    const name = findCard(table, id)?.name ?? "the card";
    return abilityInteraction.optionsOf(id).map((option) => (
      <button
        key={option.key}
        type="button"
        className={`${primary ? styles.actionPrimary : styles.actionSecondary} ${abilityStyles.abilityButton}`}
        aria-label={`${option.label} · ${name}`}
        title={option.label}
        onClick={() => abilityInteraction.activate(id, option.key)}
      >
        {option.short}
        <AbilityCost parts={option.parts} />
      </button>
    ));
  };
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      lastPress.current = { x: event.clientX, y: event.clientY, at: performance.now() };
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);
  useEffect(() => {
    if (!acting) return;
    // Cancel is a tap on the table away from any control, or Esc, as well as the ✕.
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.isConnected) return;
      if (target.closest(KEEPS_SELECTION) !== null) return;
      dismiss.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) dismiss.current();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [acting]);
  const endFx = useCallback(() => setConfirmFx(null), []);
  return (
    <PlayContext.Provider
      value={{
        selected,
        reason,
        select: (id) => {
          setError(null);
          setDetail(null);
          cancelMove();
          setAbilitySel(null);
          setEquipOffer(null);
          setSelection(selected === id ? null : { id, mode: selectionModeFor(id) });
        },
        explain: (id) => {
          setError(null);
          setDetail({ id, view });
        },
        choose: (id) => {
          setError(null);
          setDetail(null);
          cancelMove();
          setAbilitySel(null);
          setEquipOffer(null);
          setSelection({ id, mode: selectionModeFor(id) });
        },
        cancel,
        canPlayAt,
        ...(tokenPlay !== null && moveChoice ? { playLabel: "Move here" as const } : {}),
        play,
        autoPay: autoPayCard,
        hideOnly: (id) => hideable.has(id) && !playable.has(id),
        canHideAt,
        hideAt,
        canEquip: (id) => equipable.has(id),
      }}
    >
      <RuneContext.Provider value={runeInteraction}>
        <AbilityContext.Provider value={abilityInteraction}>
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
                <Table
                  table={table}
                  turnAction={turnAction}
                  mainButtonPosition={mainButtonPosition}
                  mainActionBand={
                    bandMainAction ? (
                      <MainActionBand seat={me} defs={defs} table={table} />
                    ) : undefined
                  }
                  mainActionOverlay={
                    mainButtonPosition === "hand" ||
                    (mainButtonPosition === "center" && !mainButtonDesktop) ? (
                      <MainActionOverlay seat={me} defs={defs} table={table} />
                    ) : undefined
                  }
                  battlefieldAction={
                    mainButtonPosition === "table" &&
                    view.status.kind !== "finished" &&
                    responseWindow?.window == null &&
                    mainAction.kind !== "endTurn" ? (
                      <ChainAction seat={me} place="table" />
                    ) : undefined
                  }
                  activeSeat={spotlight === null ? undefined : spotlight.actor}
                  taskYou={spotlight?.taskYou}
                  taskOpponent={spotlight?.taskOpponent}
                />
              </TargetProvider>
              {error ? (
                <div
                  className={`${styles.topToast} ${styles.toastError}`}
                  data-testid="play-action"
                  data-top-toast
                  data-preview-avoid
                  role="region"
                  aria-label="Play action"
                >
                  <ToastIcon kind="error" />
                  <p role="alert" title={error}>
                    {error}
                  </p>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    title="Dismiss"
                    onClick={() => setError(null)}
                  >
                    <ToastIcon kind="close" />
                  </button>
                </div>
              ) : autoPlay !== null ? (
                <div
                  className={styles.topToast}
                  role="status"
                  data-testid="auto-play-toast"
                  data-top-toast
                  data-preview-avoid
                  data-auto-play
                  data-only-friendly={autoPlay.onlyFriendly ? "true" : undefined}
                >
                  <ToastIcon kind="target" />
                  <p>
                    <span data-testid="auto-play-summary">{autoPlaySummary(autoPlay)}</span>
                    {autoPlay.onlyFriendly ? (
                      <>
                        {" "}
                        <strong data-testid="auto-play-warning">
                          {ONLY_FRIENDLY_TARGETS_WARNING}
                        </strong>
                      </>
                    ) : null}
                  </p>
                </div>
              ) : targetMode !== null ? (
                <div
                  className={styles.topToast}
                  role="status"
                  data-testid="target-toast"
                  data-top-toast
                  data-preview-avoid
                  data-only-friendly={targetTally?.onlyFriendly ? "true" : undefined}
                >
                  <ToastIcon kind="target" />
                  <p>
                    Choose target from {targetMode.sourceName}
                    {pendingDecision !== null && executionLabel(pendingDecision) !== null
                      ? ` (${executionLabel(pendingDecision)})`
                      : null}
                    {targetTally !== null ? (
                      <>
                        {" · "}
                        <span data-testid="target-toast-sides">{targetSidesText}</span>
                      </>
                    ) : null}
                    {targetTally?.onlyFriendly ? (
                      <>
                        {" "}
                        <strong data-testid="target-toast-warning">
                          {ONLY_FRIENDLY_TARGETS_WARNING}
                        </strong>
                      </>
                    ) : null}
                  </p>
                  {targetTally?.onlyFriendly === true &&
                  pick !== null &&
                  pick.decisionId === targetMode.decisionId ? (
                    <button
                      type="button"
                      className={styles.toastConfirm}
                      data-testid="target-confirm"
                      disabled={!pick.canConfirm}
                      onClick={() => {
                        if (pick.confirm()) setTargetSource(null);
                      }}
                    >
                      Confirm target
                    </button>
                  ) : null}
                  {controller.online ? null : (
                    <button
                      type="button"
                      aria-label="Cancel"
                      title="Cancel"
                      onClick={targetMode.cancel}
                    >
                      <ToastIcon kind="close" />
                    </button>
                  )}
                </div>
              ) : null}
              {targetMode === null && selected !== null ? (
                <CardAction
                  key={selected}
                  anchorId={selected}
                  scope={rootRef}
                  label="Play action"
                  testId="play-action"
                >
                  <p role="status" className={styles.srOnly}>
                    {hiding
                      ? `Choose where to hide ${cardName}`
                      : selectedEquip
                        ? `Equip ${cardName}?`
                        : chosen
                          ? covers
                            ? canConfirm
                              ? `Cost covered. Play ${cardName}?`
                              : `Cost covered. Choose where to play ${cardName}`
                            : `Choose runes to pay for ${cardName}`
                          : canConfirm
                            ? `Play ${cardName}?`
                            : `Choose where to play ${cardName}`}
                  </p>
                  <button
                    type="button"
                    className={`${styles.actionIcon} ${styles.actionView}`}
                    aria-haspopup="dialog"
                    aria-label="View card"
                    title="View card"
                    {...viewCard.bind}
                  >
                    <ToastIcon kind="view" />
                  </button>
                  {runeChoice && !selectedEquip ? (
                    <button
                      type="button"
                      className={styles.actionIcon}
                      aria-label="Choose runes"
                      title="Choose runes"
                      onClick={startChoosing}
                    >
                      <ToastIcon kind="runes" />
                    </button>
                  ) : null}
                  {hiding ? (
                    <span className={styles.actionHint} aria-hidden="true">
                      Tap where to hide
                    </span>
                  ) : null}
                  {!hiding && hideTargetIds.length > 0 ? (
                    <button
                      type="button"
                      className={canConfirm ? styles.actionSecondary : styles.actionPrimary}
                      aria-label="Hide card"
                      title="Hide this card at a battlefield you control"
                      onClick={startHiding}
                    >
                      Hide
                    </button>
                  ) : null}
                  {hiding ? null : selectedEquip ? (
                    <button
                      type="button"
                      className={styles.actionPrimary}
                      aria-label="Equip"
                      onClick={equip}
                    >
                      Equip
                    </button>
                  ) : canConfirm ? (
                    <button
                      type="button"
                      className={styles.actionPrimary}
                      aria-label="Confirm play"
                      disabled={chosen !== null && !covers}
                      onClick={() => play(noLocation ? undefined : onlyLocation[0])}
                    >
                      Play
                    </button>
                  ) : canPlaySelected ? (
                    <span className={styles.actionHint} aria-hidden="true">
                      {chosen !== null && !covers ? "Pick runes" : "Tap where to play"}
                    </span>
                  ) : null}
                  {selectedEquip ? abilityButtons(selected, false) : null}
                  <button
                    type="button"
                    className={styles.actionClose}
                    aria-label="Cancel"
                    title="Cancel"
                    onClick={cancel}
                  >
                    <ToastIcon kind="close" />
                  </button>
                </CardAction>
              ) : null}
              {targetMode === null && selected === null && group.length > 0 ? (
                <CardAction
                  anchorId={group[group.length - 1]!}
                  scope={rootRef}
                  label="Move action"
                  testId="play-action"
                >
                  <p role="status" className={styles.srOnly}>
                    {destinations.length === 0
                      ? "These units can't move together. Deselect one."
                      : `${group.length === 1 ? "1 unit" : `${group.length} units`} selected. Tap a destination.`}
                  </p>
                  <span className={styles.actionHint} aria-hidden="true">
                    {destinations.length === 0 ? "Can't move together" : "Tap where to move"}
                  </span>
                  {group.length === 1 ? (
                    <button
                      type="button"
                      className={`${styles.actionIcon} ${styles.actionView}`}
                      aria-haspopup="dialog"
                      aria-label="View card"
                      title="View card"
                      {...viewCard.bind}
                    >
                      <ToastIcon kind="view" />
                    </button>
                  ) : null}
                  {group.length === 1 ? abilityButtons(group[0]!, false) : null}
                  {group.length === 1 && equipable.has(group[0]!) ? (
                    <button
                      type="button"
                      className={styles.actionSecondary}
                      aria-label="Equip"
                      title="Equip this Gear"
                      onClick={() => equipCard(group[0]!)}
                    >
                      Equip
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={styles.actionClose}
                    aria-label="Cancel"
                    title="Cancel"
                    onClick={cancelMove}
                  >
                    <ToastIcon kind="close" />
                  </button>
                </CardAction>
              ) : null}
              {targetMode === null &&
              selected === null &&
              group.length === 0 &&
              abilityOpen !== null ? (
                <CardAction
                  key={abilityOpen}
                  anchorId={abilityOpen}
                  scope={rootRef}
                  label="Ability action"
                  testId="play-action"
                >
                  <p role="status" className={styles.srOnly}>
                    {`Abilities of ${findCard(table, abilityOpen)?.name ?? "the card"}`}
                  </p>
                  <button
                    type="button"
                    className={`${styles.actionIcon} ${styles.actionView}`}
                    aria-haspopup="dialog"
                    aria-label="View card"
                    title="View card"
                    {...viewCard.bind}
                  >
                    <ToastIcon kind="view" />
                  </button>
                  {abilityButtons(abilityOpen, true)}
                  <button
                    type="button"
                    className={styles.actionClose}
                    aria-label="Cancel"
                    title="Cancel"
                    onClick={cancel}
                  >
                    <ToastIcon kind="close" />
                  </button>
                </CardAction>
              ) : null}
              {confirmFx !== null ? (
                <span
                  key={confirmFx.n}
                  className={styles.confirmFx}
                  aria-hidden="true"
                  data-testid="confirm-fx"
                  style={{ left: confirmFx.x, top: confirmFx.y }}
                  onAnimationEnd={endFx}
                >
                  <ToastIcon kind="check" />
                </span>
              ) : null}
              {viewCard.portal}
              {detailCard && detailReason ? (
                <CardDetail
                  card={detailCard}
                  reason={detailReason}
                  nextStep={unplayableNextStep(detailReason)}
                  onClose={() => setDetail(null)}
                />
              ) : null}
            </div>
          </MoveContext.Provider>
        </AbilityContext.Provider>
      </RuneContext.Provider>
    </PlayContext.Provider>
  );
}
