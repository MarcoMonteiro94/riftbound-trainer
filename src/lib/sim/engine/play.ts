/**
 * Playing a card (353–359) on top of the Chain.
 *
 * The `playCard` reducer walks the steps of 353 one function each: put the
 * card on the chain as Pending (354), make the choices (355), work out the
 * total cost (356), pay it (357) and check that the play is legal (358).
 * Step 6, finalizing (359), belongs to the chain: FEPR finalizes the Pending
 * item through the handler registered here for its `payload.type`. A unit or
 * gear then resolves at once onto the board (337.2, 359.2); a spell stays on
 * the chain, Finalized, until every player passes (359.3, 340).
 *
 * Any rejection throws inside `applyIntent`'s `produce`, so everything the
 * steps did, rune activations from `payWith` included, is undone as if it
 * never happened (358.5).
 *
 * Phase 1 covers the base cost only: no cost modifiers (356.1–356.5), targets
 * (355.6–355.14), "when you play me" effects, tokens, Hide or playing to a
 * battlefield by an effect's permission (355.2.b).
 */

import type { Draft } from "immer";
import { placeUnit } from "./battlefields";
import {
  assertPriority,
  pushPending,
  registerChainItemType,
  turnState,
  type ChainContext,
  type ChainItemHandler,
} from "./chain";
import { markCleanup } from "./cleanup";
import { InternalEngineError, isIllegalIntentError, type Reject } from "./errors";
import type { IntentOf, PlayLocation } from "./intents";
import type { Reducer } from "./reducers";
import { activateRuneAbility } from "./rune-abilities";
import { payCost } from "./runes";
import {
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type CardTiming,
  type ChainItem,
  type ChainItemId,
  type Cost,
  type GameEvent,
  type GameState,
  type Location,
  type Seat,
} from "./types";
import { locateCard, moveCard } from "./zones";

/* ---------------------------------------------------------------- */
/*  Timing (152–155, 159.2, 310.1.a)                                */
/* ---------------------------------------------------------------- */

/** What the timing of a play depends on, read before the card moves to the chain. */
export interface PlayTiming {
  /** A Showdown (308) is ongoing. */
  readonly showdown: boolean;
  /** Open: no chain (309). */
  readonly open: boolean;
  /** The player is the Turn Player. */
  readonly ownTurn: boolean;
  /** It is the Main Phase. */
  readonly main: boolean;
}

/**
 * Whether a card with `timing` may be played now (Priority aside). By default
 * only by the Turn Player in their Main Phase, in a Neutral Open State
 * (310.1.a). Action also allows any Showdown Open State (159.2). Reaction also
 * allows any Closed State, on either player's turn. Who holds Priority is a
 * separate check.
 */
export function timingAllows(timing: CardTiming | undefined, t: PlayTiming): boolean {
  if (timing === "reaction") return true;
  if (t.open && !t.showdown && t.ownTurn && t.main) return true;
  return timing === "action" && t.open && t.showdown;
}

function playTiming(state: GameState, seat: Seat): PlayTiming {
  const { showdown, open } = turnState(state);
  return {
    showdown,
    open,
    ownTurn: state.turn.turnPlayer === seat,
    main: state.turn.phase === "main",
  };
}

/* ---------------------------------------------------------------- */
/*  Chain item payloads and handlers (359)                          */
/* ---------------------------------------------------------------- */

export const PLAY_UNIT = "playUnit";
export const PLAY_GEAR = "playGear";
export const PLAY_SPELL = "playSpell";

/** Payload of a unit being played: where it enters (355.2.a, 359.2.c). */
interface PlayUnitPayload {
  readonly type: typeof PLAY_UNIT;
  readonly location: Location;
}

/**
 * The effect of a spell when it resolves (359.3.d). Phase 1 has no effects;
 * Phase 3 plugs the card script interpreter in with `registerSpellResolver`.
 * The card goes to its owner's Trash afterwards, by the chain (157).
 */
export type SpellResolver = (draft: Draft<GameState>, item: ChainItem, ctx: ChainContext) => void;

let spellResolver: SpellResolver | null = null;

/**
 * Plug in what resolving a spell does and return a function that removes it.
 * Only one resolver at a time: a second one is an engine bug.
 */
export function registerSpellResolver(resolver: SpellResolver): () => void {
  if (spellResolver !== null && spellResolver !== resolver) {
    throw new InternalEngineError("A spell resolver is already registered");
  }
  spellResolver = resolver;
  return () => {
    if (spellResolver === resolver) spellResolver = null;
  };
}

/** 359.2.c: the unit leaves the chain and enters its Location exhausted (191: its player controls it). */
const unitHandler: ChainItemHandler = {
  resolvesImmediately: () => true,
  resolve: (draft, item) => {
    const { location } = item.payload as unknown as PlayUnitPayload;
    const placed = placeUnit(draft, item.sourceId!, location, { controller: item.controller });
    draft.cards[placed]!.exhausted = true;
  },
};

/** 359.2.d: a non-unit permanent (gear) enters its controller's Base, ready. */
const gearHandler: ChainItemHandler = {
  resolvesImmediately: () => true,
  resolve: (draft, item) => {
    moveCard(
      draft,
      item.sourceId!,
      { zone: "base", seat: item.controller },
      { controller: item.controller },
    );
    markCleanup(draft, "boardChange"); // 319.6
  },
};

/** 359.3: a spell waits Finalized on the chain; resolving runs its effect (none yet). */
const spellHandler: ChainItemHandler = {
  resolve: (draft, item, ctx) => {
    spellResolver?.(draft, item, ctx);
  },
};

registerChainItemType(PLAY_UNIT, unitHandler);
registerChainItemType(PLAY_GEAR, gearHandler);
registerChainItemType(PLAY_SPELL, spellHandler);

/* ---------------------------------------------------------------- */
/*  The steps (354–358)                                             */
/* ---------------------------------------------------------------- */

interface StepContext {
  readonly draft: Draft<GameState>;
  readonly seat: Seat;
  readonly def: CardDefinition;
  readonly reject: Reject;
}

/**
 * Before step 1: the card is `seat`'s, in their hand or Champion Zone
 * (108.3.d), and is a unit, gear or spell. Returns its definition.
 */
function playableCard(
  { draft, seat, reject }: Omit<StepContext, "def">,
  cardId: CardInstanceId,
  defs: CardDefinitionMap,
): CardDefinition {
  const card = Object.hasOwn(draft.cards, cardId) ? draft.cards[cardId] : undefined;
  if (!card) return reject("card_not_found", `No card ${cardId}`);
  const where = locateCard(draft as GameState, cardId);
  const fromHand = where?.zone === "hand" || where?.zone === "championZone";
  if (!fromHand || where.seat !== seat) {
    return reject(
      "invalid_target",
      `${cardId} is not in ${seat}'s hand or Champion Zone (it is in ${where?.zone ?? "nowhere"})`,
    );
  }
  const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${card.defId} for ${cardId}`);
  if (def.type !== "unit" && def.type !== "gear" && def.type !== "spell") {
    return reject("invalid_target", `A ${def.type} is not played (${cardId})`);
  }
  return def;
}

/**
 * Before step 1: the timing of 152–155 and Priority (312.1), read on the
 * state before the card moves (moving it to the chain closes the state).
 */
function checkTiming({ draft, seat, def, reject }: StepContext): void {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  const timing = playTiming(draft as GameState, seat);
  if (!timingAllows(def.timing, timing)) {
    const keyword = def.timing ?? "no timing keyword";
    reject(
      "invalid_timing",
      `${def.name} (${keyword}) cannot be played now: ` +
        `${timing.showdown ? "Showdown" : "Neutral"} ${timing.open ? "Open" : "Closed"}, ` +
        `${timing.ownTurn ? "own" : "opponent's"} turn, ${draft.turn.phase} phase`,
    );
  }
  assertPriority(draft as GameState, seat, reject);
}

/** 354, step 1: the card moves to the chain as a Pending item, which closes the state. */
function putOnChain(
  { draft, seat, def }: StepContext,
  cardId: CardInstanceId,
): { itemId: ChainItemId; card: CardInstanceId } {
  const type = def.type === "unit" ? PLAY_UNIT : def.type === "gear" ? PLAY_GEAR : PLAY_SPELL;
  const itemId = pushPending(draft, {
    kind: "card",
    controller: seat,
    sourceId: cardId,
    payload: { type },
  });
  const item = draft.chain.items.find((candidate) => candidate.id === itemId)!;
  return { itemId, card: item.sourceId! };
}

/**
 * 355, step 2: the choices. A unit's Location (355.2.a): its controller's
 * Base (the default) or a battlefield they control. Other cards take none.
 */
function makeChoices(
  { draft, seat, def, reject }: StepContext,
  itemId: ChainItemId,
  location: PlayLocation | undefined,
): void {
  if (def.type !== "unit") {
    if (location !== undefined) {
      reject("invalid_location", `A ${def.type} is not played to a Location (359.2.d)`);
    }
    return;
  }
  const chosen: Location =
    location?.kind === "battlefield" ? location : { kind: "base", seat: location?.seat ?? seat };
  assertUnitLocation(draft as GameState, seat, chosen, reject);
  const item = draft.chain.items.find((candidate) => candidate.id === itemId)!;
  item.payload = { type: PLAY_UNIT, location: chosen } satisfies PlayUnitPayload;
}

/** 355.2.a: `seat` may play a unit to their own Base or to a battlefield they control. */
function assertUnitLocation(
  state: GameState,
  seat: Seat,
  location: Location,
  reject: Reject,
): void {
  if (location.kind === "base") {
    if (location.seat !== seat) {
      reject("invalid_location", `${seat} cannot play a unit to ${location.seat}'s Base`);
    }
    return;
  }
  const bf = state.battlefields.find((candidate) => candidate.card === location.id);
  if (!bf) return reject("invalid_location", `No battlefield ${location.id}`);
  if (bf.controller !== seat) {
    reject(
      "invalid_location",
      `${seat} does not control battlefield ${location.id} (${bf.controller ?? "nobody"} does)`,
    );
  }
}

/**
 * 356, step 3: the total cost of playing `def`. Only the base cost in Phase 1;
 * never below 0 (356.6). `legalIntents` prices its candidates with it too.
 */
export function totalCost(def: CardDefinition): Cost {
  return { energy: Math.max(0, def.energyCost), power: [...def.powerCost] };
}

/**
 * 357, step 4: activate the `payWith` Add abilities (357.1.a, 430.3: no
 * Priority needed), then debit the cost from the pool. What was added and not
 * spent stays in the pool (166.3).
 */
function payCosts(
  { draft, seat, reject }: StepContext,
  cost: Cost,
  payWith: IntentOf<"playCard">["payWith"],
  defs: CardDefinitionMap,
): GameEvent[] {
  const events = (payWith ?? []).map(({ runeId, ability }) =>
    activateRuneAbility(draft, seat, runeId, ability, defs, reject),
  );
  const paid = payCost(draft.runePools[seat] as GameState["runePools"][Seat], cost);
  if (isIllegalIntentError(paid)) return reject(paid.code, paid.message);
  draft.runePools[seat] = paid;
  return events;
}

/**
 * 358, step 5: the play is legal. Timing was checked before step 1 (it reads
 * the state before the card moved) and the cost was paid in step 4; here the
 * choices must still be valid after paying (355.2.a). Failing throws, which
 * undoes every step (358.5).
 */
function checkLegality({ draft, seat, def, reject }: StepContext, itemId: ChainItemId): void {
  if (def.type !== "unit") return;
  const item = draft.chain.items.find((candidate) => candidate.id === itemId)!;
  const { location } = item.payload as unknown as PlayUnitPayload;
  assertUnitLocation(draft as GameState, seat, location, reject);
}

/* ---------------------------------------------------------------- */
/*  The intent                                                      */
/* ---------------------------------------------------------------- */

/**
 * 353: play a card. Steps 1–5 run here; step 6 (finalize, 359) runs in FEPR
 * right after, through the handlers above.
 */
export const playCard: Reducer<"playCard"> = (draft, intent, { defs, reject }) => {
  const base = { draft, seat: intent.seat, reject };
  const def = playableCard(base, intent.cardId, defs);
  const step: StepContext = { ...base, def };
  checkTiming(step);

  const { itemId, card } = putOnChain(step, intent.cardId);
  makeChoices(step, itemId, intent.location);
  const cost = totalCost(def);
  const events = payCosts(step, cost, intent.payWith, defs);
  checkLegality(step, itemId);

  return [
    {
      kind: "cardPlayed",
      seat: intent.seat,
      card,
      defId: def.id,
      item: itemId,
    },
    ...events,
  ];
};
