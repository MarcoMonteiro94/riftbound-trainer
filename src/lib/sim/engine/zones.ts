/**
 * Zone helpers: where a card is, and moving it (124).
 *
 * The board is Base, Battlefield Zone, Facedown Zones and Legend Zone (107);
 * everything else is a non-board zone (108). A card that moves to or from a
 * non-board zone becomes a new object (124): it gets a fresh id and loses its
 * temporary modifications (124.1). The engine reads this conservatively and
 * renews the id on every such move, so stale references stop matching.
 */

import { castDraft, type Draft } from "immer";
import { markCleanup } from "./cleanup";
import { readable } from "./readable";
import { endAttachedEffects } from "./copies";
import { ConservationError } from "./errors";
import type {
  BattlefieldState,
  CardInstance,
  CardInstanceId,
  ChainItemId,
  ChainItemPayload,
  GameState,
  GameEvent,
  PlayOrigin,
  Seat,
} from "./types";
import { SEATS, cardInstanceId, chainItemId } from "./types";

export const BOARD_ZONES = ["base", "battlefield", "facedown", "legendZone"] as const;
export const NON_BOARD_ZONES = [
  "chain",
  "trash",
  "championZone",
  "mainDeck",
  "runeDeck",
  "banishment",
  "hand",
  "sideLegends",
  "collection",
] as const;

export type ZoneName = (typeof BOARD_ZONES)[number] | (typeof NON_BOARD_ZONES)[number];

/** Zones whose cards some player cannot see (108.4.e, 108.5.d, 108.7.c, 107.3.f). */
const HIDDEN_ZONES: ReadonlySet<string> = new Set(["mainDeck", "runeDeck", "hand", "facedown"]);

export function isBoardZone(zone: ZoneName): boolean {
  return (BOARD_ZONES as readonly string[]).includes(zone);
}

/** Per-player zones that hold a list of cards. */
export type PlayerCardZone =
  | "mainDeck"
  | "runeDeck"
  | "hand"
  | "trash"
  | "banishment"
  | "base"
  | "championZone"
  | "legendZone"
  | "sideLegends"
  | "collection";

/** A destination for `moveCard`. */
export type ZoneRef =
  | {
      readonly zone: "mainDeck" | "runeDeck";
      readonly seat: Seat;
      readonly position: "top" | "bottom";
    }
  | {
      readonly zone: Exclude<PlayerCardZone, "mainDeck" | "runeDeck">;
      readonly seat: Seat;
    }
  | {
      readonly zone: "battlefield";
      readonly battlefield: number;
      /** Which list of the battlefield: `units`, or `gear` for every other permanent. */
      readonly slot: BattlefieldSlot;
    }
  | { readonly zone: "facedown"; readonly battlefield: number }
  /**
   * The card becomes a Pending card item on the chain, controlled by the
   * player who plays it (`MoveOptions.controller`). Use `pushPending` in
   * `chain.ts`, which also marks the Cleanups of 319.
   */
  | { readonly zone: "chain"; readonly payload: ChainItemPayload };

/** The lists of permanents at a battlefield (`BattlefieldState.units` and `.gear`). */
export type BattlefieldSlot = "units" | "gear";

/** Where a card currently is. A battlefield card itself sits in the Battlefield Zone. */
export type CardLocation =
  | { readonly zone: PlayerCardZone; readonly seat: Seat }
  | { readonly zone: "battlefield"; readonly battlefield: number; readonly slot: BattlefieldSlot }
  | { readonly zone: "facedown"; readonly battlefield: number }
  | { readonly zone: "battlefieldCard"; readonly battlefield: number }
  | { readonly zone: "chain" };

const PLAYER_CARD_ZONES: readonly PlayerCardZone[] = [
  "mainDeck",
  "runeDeck",
  "hand",
  "trash",
  "banishment",
  "base",
  "championZone",
  "legendZone",
  "sideLegends",
  "collection",
];

/**
 * The zone a card on the chain was played from (`payload.playedFrom`), or null
 * when it is not on the chain or the payload does not say (a token, an older item).
 */
export function playOriginOf(state: GameState, id: CardInstanceId): PlayOrigin | null {
  const item = state.chain.items.find(
    (candidate) => candidate.kind === "card" && candidate.sourceId === id,
  );
  if (item === undefined) return null;
  const { payload } = item;
  const value = payload.playedFrom;
  if (
    value === "hand" ||
    value === "championZone" ||
    value === "facedown" ||
    value === "trash" ||
    value === "banishment" ||
    value === "mainDeck"
  ) {
    return value;
  }
  if (payload.from === "trash" || payload.from === "banishment") return payload.from;
  if (payload.ignoreBase === true) return "facedown";
  return null;
}

export function locateCard(state: GameState, id: CardInstanceId): CardLocation | null {
  for (const [seat, zones] of Object.entries(state.players) as [
    Seat,
    GameState["players"][Seat],
  ][]) {
    for (const zone of PLAYER_CARD_ZONES) {
      // #1453: num rascunho, `includes` passa por um trap do Immer a cada id.
      const list = zones[zone] && readable(zones[zone]);
      if (list !== undefined && list.includes(id)) return { zone, seat };
    }
  }
  for (const [battlefield, draft] of state.battlefields.entries()) {
    const bf = readable(draft);
    if (bf.card === id) return { zone: "battlefieldCard", battlefield };
    if (bf.units.includes(id)) return { zone: "battlefield", battlefield, slot: "units" };
    if (bf.gear.includes(id)) return { zone: "battlefield", battlefield, slot: "gear" };
    if (bf.facedown === id || bf.facedownExtra?.includes(id))
      return { zone: "facedown", battlefield };
  }
  if (state.chain.items.some((item) => item.kind === "card" && item.sourceId === id)) {
    return { zone: "chain" };
  }
  return null;
}

/** The cards in the Facedown Zone of `bf`, primary first (107.3.b, Bandle Tree). */
export function facedownCardsOf(
  bf: Pick<BattlefieldState, "facedown" | "facedownExtra">,
): CardInstanceId[] {
  const extra = bf.facedownExtra ?? [];
  return bf.facedown === null ? [...extra] : [bf.facedown, ...extra];
}

/** The turn `id` was put into its Facedown Zone, or undefined when it is not hidden. */
export function hiddenOnTurnOf(state: GameState, id: CardInstanceId): number | undefined {
  for (const bf of state.battlefields) {
    if (bf.facedown === id) return bf.hiddenOnTurn;
    if (bf.facedownExtra?.includes(id)) return state.cards[id]?.hiddenOnTurn;
  }
  return undefined;
}

/**
 * The same answer as `locateCard`, for a state that does not change while the
 * returned function is used (a read-only pass over the state, such as the
 * collection of triggers): the zones are walked once, on the first call,
 * instead of once per card. The index lives in the closure, so it dies with
 * the caller (no cache outside a call). A card in two places gets the first,
 * like `locateCard`.
 */
export function locatorOf(state: GameState): (id: CardInstanceId) => CardLocation | null {
  let index: Map<CardInstanceId, CardLocation> | undefined;
  const build = (): Map<CardInstanceId, CardLocation> => {
    const found = new Map<CardInstanceId, CardLocation>();
    const put = (id: CardInstanceId, where: CardLocation) => {
      if (!found.has(id)) found.set(id, where);
    };
    for (const [seat, zones] of Object.entries(state.players) as [
      Seat,
      GameState["players"][Seat],
    ][]) {
      for (const zone of PLAYER_CARD_ZONES) {
        const list = zones[zone];
        if (list === undefined) continue;
        for (const id of list) put(id, { zone, seat });
      }
    }
    for (const [battlefield, bf] of state.battlefields.entries()) {
      put(bf.card, { zone: "battlefieldCard", battlefield });
      for (const id of bf.units) put(id, { zone: "battlefield", battlefield, slot: "units" });
      for (const id of bf.gear) put(id, { zone: "battlefield", battlefield, slot: "gear" });
      if (bf.facedown !== null) put(bf.facedown, { zone: "facedown", battlefield });
      for (const id of bf.facedownExtra ?? []) put(id, { zone: "facedown", battlefield });
    }
    for (const item of state.chain.items) {
      if (item.kind === "card" && item.sourceId !== undefined)
        put(item.sourceId, { zone: "chain" });
    }
    return found;
  };
  return (id) => (index ??= build()).get(id) ?? null;
}

/** Remember a private observation until this object leaves its hidden zone (124). */
export function markSeen(
  draft: Draft<GameState>,
  ids: readonly CardInstanceId[],
  seat: Seat,
): void {
  for (const id of ids) {
    const location = locateCard(draft as GameState, id);
    if (!location || !HIDDEN_ZONES.has(location.zone)) continue;
    const seen = (draft.cards[id]!.seenBy ??= []);
    if (!seen.includes(seat)) seen.push(seat);
  }
}

function removeFrom(list: CardInstanceId[], id: CardInstanceId): void {
  const index = list.indexOf(id);
  if (index >= 0) list.splice(index, 1);
}

/** Mint the next deterministic instance id. */
export function mintInstanceId(draft: Draft<GameState>): CardInstanceId {
  const id = cardInstanceId(`c${draft.nextInstance}`);
  if (Object.hasOwn(draft.cards, id)) {
    throw new ConservationError(`mintInstanceId: ${id} already exists (nextInstance is behind)`);
  }
  draft.nextInstance += 1;
  return id;
}

/** Mint the next deterministic Chain Item id (shares the instance counter). */
export function mintChainItemId(draft: Draft<GameState>): ChainItemId {
  const id = chainItemId(`ch${draft.nextInstance}`);
  draft.nextInstance += 1;
  return id;
}

/** Zones that only ever hold cards their seat owns (108.2–108.7, 107.4). */
const OWNER_ONLY_ZONES: ReadonlySet<ZoneName> = new Set([
  "mainDeck",
  "runeDeck",
  "hand",
  "trash",
  "banishment",
  "championZone",
  "legendZone",
  "sideLegends",
  "collection",
]);

export interface MoveOptions {
  /**
   * Who controls the card after the move. Defaults to the current controller
   * on a board-to-board move and to the owner when the card becomes a new
   * object (124). The player who plays or hides a card controls it (191).
   */
  readonly controller?: Seat;
  readonly events?: GameEvent[];
  /** Observe arrival before a token ceases to exist (186.1). */
  readonly onArrival?: (id: CardInstanceId) => void;
  /** A battlefield with room for more than one Hidden card (Bandle Tree). */
  readonly allowExtraFacedown?: boolean;
}

/** Replace the Chain id `from` with `to` in the bound objects of a pending trigger. */
function remapBoundCard(
  bindings: Readonly<Record<string, unknown>> | undefined,
  from: CardInstanceId,
  to: CardInstanceId,
): void {
  if (bindings === undefined) return;
  const mutable = bindings as Record<string, unknown>;
  for (const [name, value] of Object.entries(mutable)) {
    if (Array.isArray(value) && value.some((id) => id === from)) {
      mutable[name] = value.map((id) => (id === from ? to : id));
    }
  }
}

/** 436: remove both references without changing either card's Location. */
export function detachCard(draft: Draft<GameState>, id: CardInstanceId): boolean {
  const card = draft.cards[id];
  if (card?.attachedTo === undefined) return false;
  const top = draft.cards[card.attachedTo];
  if (top?.attachments) {
    removeFrom(top.attachments, id);
    if (top.attachments.length === 0) delete top.attachments;
  }
  delete card.attachedTo;
  delete card.attachedTurn;
  endAttachedEffects(draft, id);
  return true;
}

/**
 * 718.5.c: the cards Attached to `top` cannot be moved on their own: they go
 * wherever `top` is now, to its Base or to the gear of its battlefield, keeping
 * their controller (718.5.f). Call it right after `top` changed Location on the
 * board; those already there stay.
 */
export function moveAttachmentsWith(draft: Draft<GameState>, top: CardInstanceId): void {
  const where = locateCard(draft as GameState, top);
  if (where === null || (where.zone !== "base" && where.zone !== "battlefield")) return;
  for (const id of [...(draft.cards[top]?.attachments ?? [])]) {
    const at = locateCard(draft as GameState, id);
    if (at === null) continue;
    if (where.zone === "battlefield") {
      if (at.zone === "battlefield" && at.battlefield === where.battlefield && at.slot === "gear") {
        continue;
      }
      moveCard(draft, id, { zone: "battlefield", battlefield: where.battlefield, slot: "gear" });
    } else {
      if (at.zone === "base" && at.seat === where.seat) continue;
      moveCard(draft, id, { zone: "base", seat: where.seat });
    }
  }
}

/**
 * Move a card to `to` inside a reducer's draft and return its id afterwards
 * (a new one when the move crosses a non-board zone, 124). Reducers validate
 * the move first; a bad call here is an engine bug and throws.
 *
 * A Facedown Zone takes one card (107.3.b), and only one whose controller
 * after the move controls the battlefield (107.3.c). Not checked here yet:
 * that a Champion Legend never leaves the Legend Zone (107.4.d); the reducers
 * that move legends enforce it.
 */
export function moveCard(
  draft: Draft<GameState>,
  id: CardInstanceId,
  to: ZoneRef,
  options: MoveOptions = {},
): CardInstanceId {
  const instance = draft.cards[id];
  const from = locateCard(draft as GameState, id);
  if (!instance || !from) throw new ConservationError(`moveCard: unknown card ${id}`);
  if (from.zone === "battlefieldCard") {
    throw new ConservationError(`moveCard: battlefield card ${id} cannot be moved`);
  }
  const renew = !isBoardZone(from.zone) || !isBoardZone(to.zone);
  const controller = options.controller ?? (renew ? instance.owner : instance.controller);
  if ("seat" in to && OWNER_ONLY_ZONES.has(to.zone) && to.seat !== instance.owner) {
    throw new ConservationError(`moveCard: ${id} belongs to ${instance.owner}, not ${to.seat}`);
  }
  if (to.zone === "base" && to.seat !== controller) {
    // 718.5.e and 719.3: an attachment shares its Top-Most Card's Location, not its controller.
    const top = instance.attachedTo;
    if (top === undefined || !draft.players[to.seat].base.includes(top)) {
      throw new ConservationError(`moveCard: ${id} is controlled by ${controller}, not ${to.seat}`);
    }
  }
  if (to.zone === "battlefield" || to.zone === "facedown") {
    const bf = draft.battlefields[to.battlefield];
    if (!bf) throw new ConservationError(`moveCard: no battlefield ${to.battlefield}`);
    if (
      to.zone === "facedown" &&
      bf.facedown !== null &&
      bf.facedown !== id &&
      options.allowExtraFacedown !== true
    ) {
      throw new ConservationError(
        `moveCard: facedown zone of battlefield ${to.battlefield} is occupied`,
      );
    }
    if (to.zone === "facedown" && bf.controller !== controller) {
      throw new ConservationError(
        `moveCard: ${controller} does not control battlefield ${to.battlefield} (107.3.c)`,
      );
    }
  }

  if (to.zone !== "base" && to.zone !== "battlefield") {
    detachCard(draft, id);
    for (const attachment of [...(instance.attachments ?? [])]) detachCard(draft, attachment);
  }

  let playedAs: ChainItemId | undefined;
  // Take the card out of where it is.
  if (from.zone === "chain") {
    // The card leaving the chain takes its item with it, which marks the
    // Cleanups of 319.5 and, when the chain empties, 319.1, also when an
    // effect takes it off outside its resolution (Counter, 426). Priority and
    // Focus (346) stay the chain's job (`chain.ts`).
    const items = draft.chain.items;
    const index = items.findIndex((item) => item.kind === "card" && item.sourceId === id);
    const [removed] = items.splice(index, 1);
    if (removed?.status === "finalized") {
      // A permanent's Play Effects follow it from the chain to the board (383.4.a).
      playedAs = removed.id;
    }
    markCleanup(draft, "chainItemRemoved");
    if (items.length === 0) markCleanup(draft, "openClosedTransition");
  } else if (from.zone === "battlefield") {
    removeFrom(draft.battlefields[from.battlefield]![from.slot], id);
    // 323.2.c, 466.2.c.3.a: a Combat designation names only units there. A unit
    // leaving the units slot (or moving away) loses it right away, even while an
    // effect resolves and the Cleanup is still deferred; Cleanup step 2 gives a
    // unit still there its controller's designation again.
    if (from.slot === "units") {
      const designations = draft.showdown?.combat?.designations as
        Record<CardInstanceId, unknown> | undefined;
      if (designations !== undefined) delete designations[id];
    }
  } else if (from.zone === "facedown") {
    const bf = draft.battlefields[from.battlefield]!;
    if (bf.facedown === id) {
      const extra = [...(bf.facedownExtra ?? [])];
      const next = extra.shift();
      if (next === undefined) {
        bf.facedown = null;
        delete bf.facedownExtra;
        delete bf.hiddenOnTurn;
      } else {
        bf.facedown = next;
        if (extra.length > 0) bf.facedownExtra = extra;
        else delete bf.facedownExtra;
        bf.hiddenOnTurn = draft.cards[next]?.hiddenOnTurn;
      }
    } else if (bf.facedownExtra !== undefined) {
      const extra = bf.facedownExtra.filter((candidate) => candidate !== id);
      if (extra.length > 0) bf.facedownExtra = extra;
      else delete bf.facedownExtra;
    }
  } else {
    removeFrom(draft.players[from.seat][from.zone] ?? [], id);
  }

  // 124: crossing a non-board zone makes a new object with no modifications.
  let movedId = id;
  if (renew) {
    movedId = mintInstanceId(draft);
    const grant =
      from.zone === "chain" && instance.grantedPlayFrom?.zone === to.zone
        ? instance.grantedPlayFrom
        : undefined;
    const enteringBoard =
      from.zone === "chain" && (to.zone === "base" || to.zone === "battlefield");
    const renewed: CardInstance = {
      id: movedId,
      defId: instance.defId,
      owner: instance.owner,
      controller,
      exhausted: false,
      ...(instance.token ? { token: true as const } : {}),
      ...(instance.chosenChampion || from.zone === "championZone"
        ? { chosenChampion: true as const }
        : {}),
      damage: 0,
      damageBy: {},
      lastDamage: null,
      // 482: the new object's timestamp (its board entry orders its passives).
      timestamp: draft.nextTimestamp,
      ...(grant === undefined ? {} : { grantedPlayFrom: castDraft(grant) }),
      // "As you play me" choices made on the Chain belong to the permanent it becomes.
      ...(enteringBoard && instance.addedTags !== undefined
        ? { addedTags: [...instance.addedTags] }
        : {}),
      ...(enteringBoard && instance.namedTag !== undefined ? { namedTag: instance.namedTag } : {}),
      ...(enteringBoard && instance.namedCard !== undefined
        ? { namedCard: instance.namedCard }
        : {}),
    };
    draft.nextTimestamp += 1;
    delete draft.cards[id];
    draft.cards[movedId] = castDraft(renewed);
    // Linked Abilities (394–398): the set belongs to the card, so its keys
    // follow the card to its new id ("Banish this: play the units banished
    // with this" still finds them after the source is banished as a cost).
    const linked = draft.linked as Record<string, readonly CardInstanceId[]>;
    const prefix = `${id}:`;
    for (const key of Object.keys(linked)) {
      if (!key.startsWith(prefix)) continue;
      linked[`${movedId}:${key.slice(prefix.length)}`] = linked[key]!;
      delete linked[key];
    }
    // A queued trigger follows its source and the cards it bound to the new object (124).
    for (const trigger of draft.pendingTriggers) {
      if (trigger.sourceId === id) trigger.sourceId = movedId;
      if (playedAs !== undefined && trigger.afterItem === playedAs) trigger.sourceId = movedId;
      remapBoundCard(trigger.bindings, id, movedId);
      remapBoundCard(trigger.delayed?.bindings, id, movedId);
      if (trigger.reflexive !== undefined) remapBoundCard(trigger.reflexive.bindings, id, movedId);
    }
    for (const watch of draft.pendingKillTriggers ?? []) {
      if (watch.sourceId === id) watch.sourceId = movedId;
      remapBoundCard(watch.reflexive.bindings, id, movedId);
    }
    if (playedAs !== undefined && (to.zone === "base" || to.zone === "battlefield")) {
      // A Reflexive Trigger or other item already on the Chain that bound the
      // card as it was on the Chain (e.g. "when they do, stun it") follows it
      // to the permanent that entered the board (124).
      for (const item of draft.chain.items) {
        if (item.frame === undefined) continue;
        remapBoundCard(item.frame.bindings, id, movedId);
        remapBoundCard(item.frame.targets, id, movedId);
      }
    }
    // The same card, as far as "played this turn" goes (812.1.c). Into a
    // hidden zone the record forgets which card it was, so it names no
    // hidden card (128.3–128.5); it still counts as a card played.
    const follow = HIDDEN_ZONES.has(to.zone) ? null : movedId;
    for (const seat of SEATS) {
      const finalized = draft.finalizedThisTurn[seat];
      finalized.forEach((entry, i) => {
        if (entry === id) {
          finalized[i] = follow;
          if (follow === null) {
            draft.hiddenFinalizedCards ??= { p1: {}, p2: {} };
            draft.hiddenFinalizedCards[seat][i] = movedId;
          }
        } else if (entry === null && draft.hiddenFinalizedCards?.[seat][i] === id) {
          draft.hiddenFinalizedCards[seat][i] = movedId;
        }
      });
      const activated = draft.activatedAbilitiesThisTurn[seat];
      activated.forEach((record, i) => {
        if (record.sourceId === id) activated[i] = { ...record, sourceId: follow };
      });
    }
    if (follow !== null) {
      const damage = draft.turnCounters.damageDealtBySource as Record<string, number>;
      if (Object.hasOwn(damage, id)) {
        damage[follow] = (damage[follow] ?? 0) + damage[id]!;
        delete damage[id];
      }
    }
  } else {
    instance.controller = controller;
  }

  // Put it where it goes.
  switch (to.zone) {
    case "chain":
      draft.chain.items.push({
        id: mintChainItemId(draft),
        kind: "card",
        controller,
        status: "pending",
        sourceId: movedId,
        payload: to.payload,
      });
      break;
    case "battlefield":
      draft.battlefields[to.battlefield]![to.slot].push(movedId);
      break;
    case "facedown": {
      const bf = draft.battlefields[to.battlefield]!;
      if (bf.facedown === null) {
        bf.facedown = movedId;
        // 811.1.b: it can be played from the next turn on.
        bf.hiddenOnTurn = draft.turn.number;
      } else {
        bf.facedownExtra = [...(bf.facedownExtra ?? []), movedId];
      }
      draft.cards[movedId]!.hiddenOnTurn = draft.turn.number;
      break;
    }
    case "mainDeck":
    case "runeDeck":
      if (to.position === "top") draft.players[to.seat][to.zone].unshift(movedId);
      else draft.players[to.seat][to.zone].push(movedId);
      break;
    case "sideLegends": {
      const player = draft.players[to.seat] as { sideLegends?: CardInstanceId[] };
      (player.sideLegends ??= []).push(movedId);
      break;
    }
    case "collection": {
      const player = draft.players[to.seat] as { collection?: CardInstanceId[] };
      (player.collection ??= []).push(movedId);
      break;
    }
    default:
      draft.players[to.seat][to.zone].push(movedId);
  }
  if (options.events && isBoardZone(from.zone) && !isBoardZone(to.zone)) {
    options.events.push({ kind: "leftBoard", card: id, owner: instance.owner });
  }
  options.onArrival?.(movedId);
  if (instance.token && !isBoardZone(to.zone) && to.zone !== "chain") {
    if ("seat" in to) removeFrom(draft.players[to.seat][to.zone] ?? [], movedId);
    delete draft.cards[movedId];
    options.events?.push({
      kind: "tokenCeasedToExist",
      card: movedId,
      defId: instance.defId,
      seat: instance.owner,
    });
  }
  return movedId;
}
