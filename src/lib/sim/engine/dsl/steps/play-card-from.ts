/**
 * `playCardFrom`: playing a card from another zone as the instruction of an
 * effect (359.3, 420, 366.1). It is not a copy of the card's effects: the card
 * goes on the chain as a new object (124) through the normal finalization
 * pipeline (`playCardFromEffect` in `play.ts`), with its choices, cost,
 * payment, Priority and Counter handled as any other play. The step chooses the
 * card (and the Location of a unit or gear when there is more than one), pays
 * it (or ignores/reduces the cost for this play only) and can recycle or
 * banish it when it leaves the chain.
 *
 * A card is selected from the requested zone, matching the filter and visible
 * to the controller (a looked/revealed card, or one bound by an earlier step).
 * From the top of a Main Deck, only the top card is a candidate unless a filter
 * names bound cards. When the play cannot happen (no legal card, Location or
 * payment) the instruction is skipped (359.3.e.6).
 */

import { castDraft, current, produce, type Draft } from "immer";
import { IllegalIntentError, InternalEngineError, isIllegalIntentError } from "../../errors";
import { hasRestriction } from "../../restrictions";
import { locateCard } from "../../zones";
import { validPlayLocations } from "../../locations";
import { playCardFromEffect, type EffectPlayOptions, type PlayTiming } from "../../play";
import { playSourceOf } from "../../play-from";
import {
  cardInstanceId,
  isUnitLike,
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type Cost,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type Location,
  type PowerSymbol,
  type Seat,
} from "../../types";
import type { PlayCostOverride } from "../../costs";
import { cardPlayCountsBefore } from "../../turn-counters";
import type { FixedAmount, BoundRef } from "../amount";
import type { PlayerExpr } from "../condition";
import type { PoolCostExpr } from "../effect-ops";
import { evaluateAmount, matchesFilter, seatOfPlayer } from "../evaluate";
import type { ObjectFilter } from "../filter";
import type { StepEnv, StepHandler, StepOutcome } from "../interpreter";

export type PlayCardFromZone = "hand" | "trash" | "banishment" | "mainDeck";

export interface PlayCardFromCost {
  readonly replaceBase?: PoolCostExpr;
  readonly ignore?: { readonly energy?: true; readonly power?: true; readonly all?: true };
  readonly discount?: {
    readonly component?: "energy" | "power";
    readonly amount: FixedAmount;
    readonly min?: FixedAmount;
  };
  readonly increase?: PoolCostExpr;
  readonly energy?: number;
  readonly power?: readonly PowerSymbol[];
  readonly setTotal?: PoolCostExpr;
}

export type PlayCardFromLocation =
  | "base"
  | "chosen"
  | "here"
  /** The source's Location as an additional legal Location for this play ("you may play it here"). */
  | { readonly kind: "here"; readonly additional: true }
  | {
      /** The Location a previous step bound (`bindLocation`), played there ("same location"). */
      readonly boundLocation: string;
      readonly force?: true;
    }
  | {
      /** The Location a previous step bound for each card (`bindLocations`), played there. */
      readonly boundCardLocation: string;
      readonly force?: true;
    }
  | {
      readonly kind: "battlefield";
      readonly controller?: "friendly" | "enemy";
      readonly battlefield?: CardInstanceId;
      /** "to that battlefield": the battlefield id is bound by an earlier step (a chosen target). */
      readonly at?: BoundRef;
      /** The instruction plays the card to this battlefield regardless of the usual Locations. */
      readonly force?: true;
    };

export interface PlayCardFromStep {
  readonly kind: "playCardFrom";
  readonly from: PlayCardFromZone;
  /** Whose zone the card comes from (relative to the effect's controller; "you" by default). */
  readonly who?: PlayerExpr;
  /** Who plays the card (relative to the effect's controller; "you" by default). */
  readonly actor?: PlayerExpr;
  readonly filter?: ObjectFilter;
  readonly cost?: PlayCardFromCost;
  readonly location?: PlayCardFromLocation;
  readonly afterPlay?: "recycle" | "banish";
  readonly bind?: string;
}

/**
 * #412: grants the source itself a permission to be played from `fromZone`
 * for `cost` (in place of its printed cost). The permission stays on the card
 * when it leaves the Chain for that zone as a new object (124), so an
 * instruction that runs while the spell resolves can model "you may play this
 * from your trash for [X]" (Death from Below). A later move out of that zone
 * is a new object and loses it.
 */
export interface GrantPlayFromStep {
  readonly kind: "grantPlayFrom";
  readonly fromZone: "trash" | "banishment";
  readonly cost?: PoolCostExpr;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    playCardFrom: PlayCardFromStep;
    grantPlayFrom: GrantPlayFromStep;
  }
}

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

type LocationOption = {
  readonly token: string;
  readonly location: Location;
};

interface PlayMemo {
  readonly stage: "card" | "location" | "play";
  readonly cardId?: CardInstanceId;
  readonly location?: Location;
  readonly answers: Readonly<Record<string, DecisionValue>>;
  readonly awaitingKey?: string;
}

const throwingReject = (code: string, message: string): never => {
  throw new IllegalIntentError(code as never, message, null);
};

function seatOfStep(state: GameState, step: PlayCardFromStep, env: StepEnv): Seat {
  return seatOfPlayer(state, env.evalCtx, step.who ?? "you", env.ctx.events);
}

function actorOfStep(state: GameState, step: PlayCardFromStep, env: StepEnv): Seat {
  return seatOfPlayer(state, env.evalCtx, step.actor ?? "you", env.ctx.events);
}

function zoneCards(state: GameState, seat: Seat, zone: PlayCardFromZone): CardInstanceId[] {
  switch (zone) {
    case "hand":
      return [...state.players[seat].hand];
    case "trash":
      return [...state.players[seat].trash];
    case "banishment":
      return [...state.players[seat].banishment];
    case "mainDeck": {
      const deck = state.players[seat].mainDeck;
      return [...deck];
    }
  }
}

function frontFaceOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
): CardDefinition | undefined {
  const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!card) return undefined;
  return Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
}

function matchesStepFilter(
  state: GameState,
  id: CardInstanceId,
  filter: ObjectFilter | undefined,
  env: StepEnv,
): boolean {
  if (filter === undefined) return true;
  return matchesFilter(state, id, { ...filter, zone: undefined } as ObjectFilter, env.evalCtx, {
    anyZone: true,
  });
}

/** The cards that may be chosen from the source zone, in zone order. */
function cardOptions(
  state: GameState,
  step: PlayCardFromStep,
  env: StepEnv,
  seat: Seat,
): CardInstanceId[] {
  const cards = zoneCards(state, seat, step.from);
  const restricted =
    step.from === "mainDeck" && step.filter?.in === undefined ? cards.slice(0, 1) : cards;
  const visibleHand = step.from !== "hand" || seat === env.frame.controller;
  return restricted.filter((id) => {
    const def = frontFaceOf(state, env.ctx.defs, id);
    if (!def || (def.type !== "unit" && def.type !== "gear" && def.type !== "spell")) return false;
    if (!visibleHand && state.cards[id]?.seenBy?.includes(env.frame.controller) !== true) {
      return false;
    }
    if (!matchesStepFilter(state, id, step.filter, env)) return false;
    const where = locateCard(state, id);
    if (where === null || !("seat" in where) || where.seat !== seat) return false;
    return true;
  });
}

/** The Location of the effect's source now (battlefield or its own Base), or null. */
function sourceLocationOf(state: GameState, env: StepEnv): Location | null {
  if (env.frame.sourceLocation !== undefined) return env.frame.sourceLocation;
  const source = env.frame.source;
  const where = source === null ? null : locateCard(state, source);
  if (where?.zone === "base") return { kind: "base", seat: where.seat };
  if (where?.zone === "battlefield" || where?.zone === "battlefieldCard") {
    return { kind: "battlefield", id: state.battlefields[where.battlefield]!.card };
  }
  return null;
}

function locationOptionList(
  state: GameState,
  def: CardDefinition,
  cardId: CardInstanceId,
  step: PlayCardFromStep,
  env: StepEnv,
  playSeat: Seat,
): LocationOption[] {
  if (def.type !== "unit" && def.type !== "gear") return [];
  const option = step.location ?? "base";
  if (typeof option === "object" && "boundLocation" in option) {
    const location = env.frame.locations?.[option.boundLocation];
    if (location === undefined) return [];
    if (location.kind === "base") {
      return [{ token: "base", location }];
    }
    if (!state.battlefields.some((bf) => bf.card === location.id)) return [];
    return [{ token: String(location.id), location }];
  }
  if (typeof option === "object" && "boundCardLocation" in option) {
    const location = env.frame.cardLocations?.[option.boundCardLocation]?.[cardId];
    if (location === undefined) return [];
    if (location.kind === "base") {
      return [{ token: "base", location }];
    }
    if (!state.battlefields.some((bf) => bf.card === location.id)) return [];
    return [{ token: String(location.id), location }];
  }
  if (
    typeof option === "object" &&
    option.kind === "battlefield" &&
    option.force === true &&
    (option.at !== undefined || option.battlefield !== undefined)
  ) {
    let battlefield: CardInstanceId | undefined = option.battlefield;
    if (option.at !== undefined) {
      const value = env.evalCtx.bindings[option.at.bound];
      if (typeof value === "number" || typeof value === "string" || value === undefined) return [];
      battlefield = value.find((id) => state.battlefields.some((bf) => bf.card === id));
    }
    if (battlefield === undefined || !state.battlefields.some((bf) => bf.card === battlefield)) {
      return [];
    }
    return [
      {
        token: String(battlefield),
        location: { kind: "battlefield", id: battlefield },
      },
    ];
  }
  const controller = playSeat;
  const providers = env.ctx.rules.effectProviders;
  const valid = validPlayLocations(state, controller, cardId, env.ctx.defs, providers);
  // 811.1.d.5: a unit you play because of a card played from face down goes
  // to that battlefield, or is not played.
  const { hiddenAt } = env.frame;
  if (
    hiddenAt !== undefined &&
    playSeat === env.frame.controller &&
    isUnitLike(state, def, cardId)
  ) {
    return valid
      .filter((location) => location.kind === "battlefield" && location.id === hiddenAt)
      .map((location) => ({ token: String(hiddenAt), location }));
  }
  const allowed = valid.filter((location) => {
    if (
      isUnitLike(state, def, cardId) &&
      location.kind === "battlefield" &&
      hasRestriction(state, env.ctx.defs, controller, "playUnitToBattlefield", providers, {
        battlefield: location.id,
      })
    ) {
      return false;
    }
    return true;
  });
  let locations: Location[];
  if (option === "chosen") locations = allowed;
  else if (option === "here" || (typeof option === "object" && option.kind === "here")) {
    const here = sourceLocationOf(state, env);
    if (typeof option === "object") {
      // "If the played card is a unit, you may play it here": the source's
      // battlefield joins the legal Locations for a unit (it need not be one
      // it controls), unless a restriction keeps units in the Base.
      const canAdd =
        isUnitLike(state, def, cardId) &&
        here?.kind === "battlefield" &&
        !hasRestriction(state, env.ctx.defs, controller, "playUnitToBattlefield", providers, {
          battlefield: here.id,
        }) &&
        !allowed.some((loc) => sameLocation(loc, here));
      locations = canAdd ? [...allowed, here] : allowed;
    } else {
      locations = here === null ? [] : allowed.filter((loc) => sameLocation(loc, here));
    }
  } else if (typeof option === "object") {
    locations = allowed.filter((loc) => {
      if (loc.kind !== "battlefield") return false;
      if (option.battlefield !== undefined && loc.id !== option.battlefield) return false;
      if (option.controller === undefined) return true;
      const bf = state.battlefields.find((candidate) => candidate.card === loc.id);
      const wanted = option.controller === "friendly" ? controller : opponentOf(controller);
      return bf?.controller === wanted;
    });
  } else {
    const base = allowed.filter((loc) => loc.kind === "base");
    locations = base.length > 0 || step.location !== undefined ? base : allowed;
  }
  return locations.map((location): LocationOption => {
    const token = location.kind === "base" ? "base" : String(location.id);
    return { token, location };
  });
}

function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

function resolvePlayCost(
  step: PlayCardFromStep,
  state: GameState,
  env: StepEnv,
): PlayCostOverride | undefined {
  if (step.cost === undefined) return undefined;
  const cost = step.cost;
  const discount = cost.discount;
  const resolvedDiscount =
    discount === undefined
      ? undefined
      : {
          ...(discount.component === undefined ? {} : { component: discount.component }),
          amount: wholeAmount(state, discount.amount, env, "playCardFrom discount"),
          ...(discount.min === undefined
            ? {}
            : { min: wholeAmount(state, discount.min, env, "playCardFrom discount min") }),
        };
  return {
    ...(cost.replaceBase === undefined ? {} : { replaceBase: cost.replaceBase }),
    ...(cost.ignore === undefined ? {} : { ignore: cost.ignore }),
    ...(resolvedDiscount === undefined ? {} : { discount: resolvedDiscount }),
    ...(cost.increase === undefined ? {} : { increase: cost.increase }),
    ...(cost.energy === undefined ? {} : { energy: cost.energy }),
    ...(cost.power === undefined ? {} : { power: [...cost.power] }),
    ...(cost.setTotal === undefined ? {} : { setTotal: cost.setTotal }),
  };
}

function wholeAmount(state: GameState, amount: FixedAmount, env: StepEnv, what: string): number {
  const value = evaluateAmount(state, amount, env.evalCtx);
  if (!Number.isInteger(value) || value < 0) {
    throw new InternalEngineError(`${what} needs a whole non-negative number, not ${value}`);
  }
  return value;
}

/* ---------------------------------------------------------------- */
/*  The step                                                        */
/* ---------------------------------------------------------------- */

function advance(
  draft: Draft<GameState>,
  step: PlayCardFromStep,
  env: StepEnv,
  memo: PlayMemo,
): StepOutcome {
  const state = current(draft) as GameState;
  const seat = seatOfStep(state, step, env);
  const playSeat = actorOfStep(state, step, env);
  if (memo.stage === "card") {
    if (hasRestriction(state, env.ctx.defs, playSeat, "playCard", env.ctx.rules.effectProviders)) {
      return { did: false, value: [] };
    }
    const candidates = cardOptions(state, step, env, seat).filter((id) => {
      const def = frontFaceOf(state, env.ctx.defs, id)!;
      if (def.type === "spell") {
        return !hasRestriction(
          state,
          env.ctx.defs,
          playSeat,
          "playSpell",
          env.ctx.rules.effectProviders,
          { cardName: def.name },
        );
      }
      return locationOptionList(state, def, id, step, env, playSeat).length > 0;
    });
    if (candidates.length === 0) return { did: false, value: [] };
    if (candidates.length === 1) {
      return advance(draft, step, env, {
        ...memo,
        stage: "location",
        cardId: candidates[0]!,
      });
    }
    return {
      ask: { kind: "chooseObjects", options: candidates, min: 1, max: 1 },
      memo: { ...memo, stage: "card" } as unknown as DecisionValue,
    };
  }
  if (memo.stage === "location") {
    const cardId = memo.cardId;
    if (cardId === undefined) throw new InternalEngineError("playCardFrom has no card");
    const def = frontFaceOf(state, env.ctx.defs, cardId);
    if (!def) return { did: false, value: [] };
    if (def.type !== "unit" && def.type !== "gear") {
      return advance(draft, step, env, { ...memo, stage: "play" });
    }
    const options = locationOptionList(state, def, cardId, step, env, playSeat);
    if (options.length === 0) return { did: false, value: [] };
    if (options.length === 1) {
      return advance(draft, step, env, {
        ...memo,
        stage: "play",
        location: options[0]!.location,
      });
    }
    return {
      ask: { kind: "chooseLocation", options: options.map((option) => option.token) },
      memo: { ...memo, stage: "location" } as unknown as DecisionValue,
    };
  }

  // Play the chosen card through the normal finalization pipeline.
  const cardId = memo.cardId;
  if (cardId === undefined) throw new InternalEngineError("playCardFrom has no card");
  const def = frontFaceOf(state, env.ctx.defs, cardId);
  if (!def) return { did: false, value: [] };
  const source =
    step.from === "trash" && seat === playSeat
      ? playSourceOf(state, seat, cardId, def, env.ctx.defs, env.ctx.rules.effectProviders)
      : null;
  const playCost = resolvePlayCost(step, state, env);
  const timing: PlayTiming = {
    showdown: state.showdown !== null,
    open: state.chain.items.length === 0,
    ownTurn: state.turn.turnPlayer === playSeat,
    main: state.turn.phase === "main",
  };
  const forceLocation =
    typeof step.location === "object" &&
    (("kind" in step.location && step.location.kind === "here") ||
      ("force" in step.location && step.location.force === true));
  const options: EffectPlayOptions = {
    cardId,
    seat: playSeat,
    origin: step.from,
    source: source !== null && seat === playSeat ? source : null,
    ...(memo.location === undefined ? {} : { location: memo.location }),
    ...(forceLocation ? { forceLocation: true as const } : {}),
    ...(playCost === undefined ? {} : { playCost }),
    ...(step.afterPlay === undefined ? {} : { afterPlay: step.afterPlay }),
    answers: memo.answers,
    autoPay: timing,
  };
  // The preview runs on a copy so an unpayable or illegal play is skipped
  // without leaving half-changed state in the real draft (358.5).
  let trial: import("../../finalize").FinalizationResult | undefined;
  let skipped = false;
  try {
    produce(current(draft) as GameState, (copy) => {
      trial = playCardFromEffect(copy, options, {
        defs: env.ctx.defs,
        rules: env.ctx.rules,
        reject: throwingReject,
      });
    });
  } catch (error) {
    if (isIllegalIntentError(error)) skipped = true;
    else throw error;
  }
  if (skipped || trial === undefined) return { did: false, value: [] };
  if (trial.awaiting !== undefined) {
    const awaiting = trial.awaiting;
    return {
      ask: awaiting.request,
      seat: awaiting.seat,
      memo: {
        stage: "play",
        cardId,
        ...(memo.location === undefined ? {} : { location: memo.location }),
        answers: memo.answers,
        awaitingKey: awaiting.key,
      } as unknown as DecisionValue,
    };
  }
  const done = playCardFromEffect(draft, options, {
    defs: env.ctx.defs,
    rules: env.ctx.rules,
    reject: throwingReject,
  });
  if (done.awaiting !== undefined) {
    throw new InternalEngineError("playCardFrom: an already-answered choice appeared awaiting");
  }
  const card = done.item.sourceId!;
  const pendingItem = draft.chain.items.find((candidate) => candidate.id === done.itemId);
  if (pendingItem !== undefined) {
    pendingItem.playCountsBefore = cardPlayCountsBefore(
      draft as GameState,
      playSeat,
      env.ctx.defs,
      env.ctx.events,
      env.ctx.recordedEvents,
    );
  }
  const events: GameEvent[] = [
    {
      kind: "cardPlayed",
      seat: playSeat,
      card,
      defId: def.id,
      item: done.itemId,
      origin: options.origin,
      ...(options.source === null ? {} : { playedVia: options.source.via }),
    },
    ...done.events,
  ];
  env.ctx.events.push(...events);
  return { did: true, value: [card] };
}

const playCardFromHandler: StepHandler<PlayCardFromStep> = {
  run(draft, step, env) {
    return advance(draft, step, env, { stage: "card", answers: {} });
  },
  resume(draft, step, answer, env, memo) {
    const saved = memo as unknown as PlayMemo;
    if (saved.stage === "card") {
      const chosen = Array.isArray(answer) ? answer[0] : undefined;
      if (typeof chosen !== "string") return { did: false, value: [] };
      return advance(draft, step, env, {
        ...saved,
        stage: "location",
        cardId: cardInstanceId(chosen),
      });
    }
    if (saved.stage === "location") {
      if (typeof answer !== "string")
        throw new InternalEngineError("chooseLocation answers a token");
      const location: Location =
        answer === "base"
          ? { kind: "base", seat: env.frame.controller }
          : { kind: "battlefield", id: cardInstanceId(answer) };
      return advance(draft, step, env, { ...saved, stage: "play", location });
    }
    const awaitingKey = saved.awaitingKey;
    if (awaitingKey === undefined) throw new InternalEngineError("playCardFrom has no awaited key");
    return advance(draft, step, env, {
      ...saved,
      awaitingKey: undefined,
      answers: { ...saved.answers, [awaitingKey]: answer },
    });
  },
};

const grantPlayFromHandler: StepHandler<GrantPlayFromStep> = {
  run(draft, step, env): StepOutcome {
    const source = env.frame.source;
    if (source === null || !Object.hasOwn(draft.cards, source)) {
      return { did: false, value: [] };
    }
    const baseCost: Cost | undefined =
      step.cost === undefined
        ? undefined
        : { energy: step.cost.energy ?? 0, power: [...(step.cost.power ?? [])] };
    draft.cards[source]!.grantedPlayFrom = castDraft({
      zone: step.fromZone,
      ...(baseCost === undefined ? {} : { baseCost }),
    });
    return { did: true, value: [source] };
  },
};

export const PLAY_CARD_FROM_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  playCardFrom: playCardFromHandler as StepHandler,
  grantPlayFrom: grantPlayFromHandler as StepHandler,
});
