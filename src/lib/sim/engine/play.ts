/**
 * Playing a card (353–359) on top of the Chain, and the Chain Item types of
 * cards and abilities.
 *
 * The `playCard` reducer checks the card and its timing, then runs steps 1–5
 * through the finalization pipeline (`finalize.ts`): put the card on the
 * chain as Pending (354), make the choices (355), work out the total cost
 * (356), pay it (357) and check that the play is legal (358). Step 6,
 * finalizing (359), belongs to the chain: FEPR finalizes the Pending item
 * through the handler in `PLAY_ITEM_TYPES` for its `payload.type`. A unit or
 * gear then resolves at once onto the board (337.2, 359.2); a spell stays on
 * the chain, Finalized, until every player passes (359.3, 340), and resolving
 * executes its script (359.3.d). An ability item (`PLAY_ABILITY`) goes through
 * the same steps (400) and resolves its ability's effect (407.5).
 *
 * Any rejection throws inside `applyIntent`'s `produce`, so everything the
 * steps did, Add activations from `payWith` included, is undone as if it
 * never happened (358.5).
 *
 * A card in the Trash or Banishment is played only through Flow (829) or a
 * permission (420.1.a, 366.1): `play-from.ts`, which also says how the item is
 * marked (`ChainItem.playedVia`) and what it costs.
 *
 * Not here: targets (355.6–355.14) and cost modifiers (356.1–356.5), which
 * plug into the pipeline's hooks; "when you play me" effects (383.4.a,
 * `dsl/triggers.ts`); Hide is `hide.ts`'s, which also puts the card in the
 * Facedown Zone that `playCard` plays from (811.1.b); a token played by an effect
 * (`dsl/steps/tokens.ts`) uses these handlers. The valid Locations of step 2, with
 * Ambush, Deploy and the permissions of effects (355.2.b), are
 * `locations.ts`'s.
 */

import { produce, type Draft } from "immer";
import { readable } from "./readable";
import { z } from "zod";
import {
  assertPriority,
  turnState,
  type ChainContext,
  type ChainItemHandler,
  type EngineRules,
  type SpellResolver,
} from "./chain";
import type { DecisionContinuation } from "./decision-kinds";
import type { ActivatedAbility, TriggeredAbility } from "./dsl/ability";
import { runSteps } from "./dsl/interpreter";
import type { KeywordInstance } from "./dsl/keyword";
import { prepareTrigger } from "./dsl/triggers";
import { finalizeModes, modeStepOf } from "./dsl/modes";
import { chooseAsPlayed } from "./dsl/names";
import { finalizeReflexive, prepareReflexive } from "./dsl/reflexive";
import {
  executionView,
  finalizeTriggerTargets,
  frameOfItem,
  possibleTargetsOf,
  REFLEXIVE_ITEM,
  revalidateTargets,
  targetSpecsOf,
  walkPlayed,
  type ReflexivePayload,
} from "./dsl/targets";
import type { Step } from "./dsl/step";
import { copyUnitTraits, grantTokenKeywords } from "./dsl/token";
import {
  IllegalIntentError,
  InternalEngineError,
  isIllegalIntentError,
  rejecter,
  type Reject,
} from "./errors";
import {
  finalizeOrAsk,
  runFinalization,
  totalCostOf,
  type ChooseHook,
  type FinalizationRequest,
  type FinalizationResult,
} from "./finalize";
import { playCardIntent, type IntentOf, type PlayLocation, type RuneActivation } from "./intents";
import { hasKeyword, timingOf, type KeywordTiming } from "./keywords";
import { definitionsMayHavePassiveOp, EFFECT_PROVIDERS } from "./dsl/passives";
import { hasRestriction } from "./restrictions";
import type { Reducer } from "./reducers";
import { activatePayWith } from "./rune-abilities";
import { canonicalPayment } from "./payment";
import { payCost, spendContext } from "./runes";
import {
  chainItemId,
  isPrintedUnitGear,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type CardTiming,
  type ChainItem,
  type ChainItemPayload,
  type Cost,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type Location,
  type PlayOrigin,
  type Seat,
} from "./types";
import {
  ambushLocations,
  forcedPaidDestination,
  includesLocation,
  validPlayLocations,
} from "./locations";
import { playSourceOf, type PlaySource } from "./play-from";
import { cardPlayCountsBefore } from "./turn-counters";
import { hiddenOnTurnOf, locateCard, moveCard } from "./zones";
import { perform, type ExecutedEvent } from "./replacement";
import {
  acceleratedEntry,
  acceleratePaid,
  chooseOptionalKeywords,
  hasOptionalChoices,
  paidWithKeywords,
  payOptionalKeywordCosts,
  chooseRepeatChoices,
  repeatsPaid,
} from "./optional-keywords";
import {
  additionalBeforeTargets,
  chooseAdditionalCosts,
  hasAdditionalCosts,
  payAdditionalCosts,
} from "./additional-costs";
import {
  chooseOptionalAdditionalComponents,
  costModifierDependsOnTargets,
  hasCostComponentChoice,
  type PlayCostOverride,
} from "./costs";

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
export function timingAllows(
  timing: KeywordTiming | CardTiming | undefined,
  t: PlayTiming,
): boolean {
  if (timing === "reaction") return true;
  if (t.open && !t.showdown && t.ownTurn && t.main) return true;
  return timing === "action" && t.open && t.showdown;
}

/** The timing `seat` would play or activate with now. */
export function playTiming(state: GameState, seat: Seat): PlayTiming {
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
interface TokenPlayModifiers {
  readonly copyFrom?: CardInstanceId;
  readonly exhausted?: boolean;
  readonly keywords?: readonly KeywordInstance[];
}

interface PlayUnitPayload extends TokenPlayModifiers {
  /** 811.1.b: played from the Facedown Zone, ignoring its base cost (`totalCost`). */
  readonly ignoreBase?: true;
  /** 420.1.a: the zone it is played from when not the hand (`play-from.ts`). */
  readonly from?: PlaySource["zone"];
  readonly type: typeof PLAY_UNIT;
  readonly location: Location;
}

/**
 * 359.2.c: the unit leaves the chain and enters its Location exhausted (191:
 * its player controls it). One that paid for [Accelerate] first creates the
 * replacement that makes it enter ready (805.6).
 */
const unitHandler: ChainItemHandler = {
  resolvesImmediately: () => true,
  resolve: (draft, item, ctx) => {
    const payload = item.payload as unknown as PlayUnitPayload;
    if (acceleratePaid(item)) acceleratedEntry(draft, item, ctx);
    const entered = perform(
      draft,
      {
        kind: "enterBoard",
        card: item.sourceId!,
        location: payload.location,
        exhausted: payload.exhausted ?? true,
        controller: item.controller,
      },
      ctx,
    );
    recordBoardEntry(item, entered, ctx);
    finishTokenPlay(draft, item, entered, payload, ctx);
  },
};

/** Payload of a gear being played: where it enters (359.2.d; 830.1.b with Deploy). */
interface PlayGearPayload extends TokenPlayModifiers {
  /** 811.1.b: as `PlayUnitPayload.ignoreBase`. */
  readonly ignoreBase?: true;
  readonly from?: PlaySource["zone"];
  readonly type: typeof PLAY_GEAR;
  readonly location: Location;
}

/**
 * 359.2.d: a non-unit permanent (gear) enters its Location, ready: its
 * controller's Base, or the battlefield chosen in step 2 (830.1.b). An item
 * without a Location (an older payload) goes to the Base.
 */
const gearHandler: ChainItemHandler = {
  resolvesImmediately: () => true,
  resolve: (draft, item, ctx) => {
    const payload = item.payload as unknown as Partial<PlayGearPayload>;
    const { location } = payload;
    const entered = perform(
      draft,
      {
        kind: "enterBoard",
        card: item.sourceId!,
        location: location ?? { kind: "base", seat: item.controller },
        exhausted: payload.exhausted ?? false,
        controller: item.controller,
        permanent: "gear",
      },
      ctx,
    );
    recordBoardEntry(item, entered, ctx);
    finishTokenPlay(draft, item, entered, payload, ctx);
  },
};

/** Links the public chain and Board objects created by one play (124). */
function recordBoardEntry(
  item: ChainItem,
  entered: readonly ExecutedEvent[],
  ctx: ChainContext,
): void {
  const source = item.sourceId;
  const placed = entered.find(({ event }) => event.kind === "enterBoard" && event.card === source)
    ?.cards[0];
  if (source !== undefined && placed !== undefined) {
    ctx.events.push({ kind: "playedCardEntered", source, card: placed, seat: item.controller });
  }
}

/**
 * A token created on the Chain enters the board as a new object (124), so the
 * id `playToken` bound while waiting on the Chain is no longer the token on the
 * board. Carry the binding in the items already waiting on the Chain (a
 * Reflexive Trigger created by the same effect, 389.1) to the new id.
 */
function rebindPlayedToken(
  draft: Draft<GameState>,
  from: CardInstanceId,
  to: CardInstanceId,
): void {
  for (const item of draft.chain.items) {
    const frame = item.frame;
    if (frame === undefined) continue;
    const bindings = frame.bindings as Record<string, unknown>;
    for (const [name, value] of Object.entries(bindings)) {
      if (!Array.isArray(value)) continue;
      if (value.some((id) => id === from)) {
        bindings[name] = value.map((id) => (id === from ? to : id));
      }
    }
  }
}

/** 420.4.a: a played token qualifies for Play Effects once it enters. */
function finishTokenPlay(
  draft: Draft<GameState>,
  item: ChainItem,
  entered: readonly ExecutedEvent[],
  payload: TokenPlayModifiers,
  ctx: ChainContext,
): void {
  const placed = entered.find(
    ({ event }) => event.kind === "enterBoard" && event.card === item.sourceId,
  )?.cards[0];
  const token = placed === undefined ? undefined : draft.cards[placed];
  if (placed === undefined || !token?.token) return;
  if (item.sourceId !== undefined && item.sourceId !== placed) {
    rebindPlayedToken(draft, item.sourceId, placed);
  }
  ctx.events.push({
    kind: "cardPlayed",
    seat: item.controller,
    card: placed,
    defId: token.defId,
    item: item.id,
  });
  copyUnitTraits(draft, placed, payload.copyFrom, ctx);
  grantTokenKeywords(draft, placed, payload.keywords ?? [], ctx);
}

/**
 * 359.3: a spell waits Finalized on the chain; resolving runs its effect
 * (`ctx.rules.resolveSpell`, 359.3.d; by default its script,
 * `runSpellScript`). The chain then moves it to its owner's Trash.
 */
const spellHandler: ChainItemHandler = {
  resolve: (draft, item, ctx) => ctx.rules.resolveSpell(draft, item, ctx),
};

/**
 * 359.3.d: execute the spell's instructions (`CardDefinition.effect`) top to
 * bottom. A spell with no effect does nothing. It resolves even when its
 * targets became illegal (359.3.e.1): they are revalidated as it begins
 * (`revalidateTargets`, 359.3.e.2–359.3.e.9) and the steps act on what is
 * left. When the effect stops on a decision, the item stays on the chain,
 * resolving, until the answer lets it end.
 */
export const runSpellScript: SpellResolver = (draft, item, ctx) => {
  const card = draft.cards[item.sourceId!];
  if (!card) throw new InternalEngineError(`runSpellScript: no card ${String(item.sourceId)}`);
  const def = definitionOf(ctx, card.defId);
  if (def.effect === undefined) return;
  const first = executionView(item as ChainItem, 1).frame!;
  const frame = revalidateTargets(draft as GameState, first, def.effect, ctx);
  // 820.1.d: each [Repeat] paid executes the instructions again, with the
  // targets and modes chosen for that execution as the spell was played (820.2).
  const again: Step[] = Array.from({ length: repeatsPaid(item) }, (_, index) => [
    { kind: "repeatExecution" as const, execution: index + 2, bindings: frame.bindings },
    def.effect!,
  ]).flat();
  runSteps(draft, frame, [def.effect, ...again], ctx);
};

export const PLAY_ABILITY = "playAbility";

/** Payload of an ability item: the definition its ability is read from. */
export interface PlayAbilityPayload {
  readonly type: typeof PLAY_ABILITY;
  /** The source's definition when the ability was played (it may leave the board). */
  readonly defId: string;
  /**
   * The ability itself, when the definition does not hold it: one derived
   * from a keyword (`derivedAbilities`), which may be gone with its source.
   */
  readonly ability?: TriggeredAbility | ActivatedAbility;
  /** The chosen Base Cost of an activated ability (204.1.b), as paid from the pool. */
  readonly baseCost?: Cost;
}

/**
 * 401–407: an ability on the chain resolves like a spell (401.1): its effect
 * runs with the item's frame, its targets revalidated (359.3.e), then the
 * item leaves the chain (407.5). An Add ability resolves as soon as it is
 * finalized (401.2, 430.2.a). A triggered ability chooses its targets as it
 * is finalized, and leaves the chain without them (403.2–403.4).
 */
const abilityHandler: ChainItemHandler = {
  // 402, 403.2: a triggered ability chooses its modes, then its targets.
  finalize: (draft, item, ctx) => {
    if (item.origin !== "triggered") return undefined;
    const modes = finalizeModes(draft, item, ctx);
    if (modes === "waiting") return "waiting";
    if (modes === "removed") return "removed";
    return finalizeTriggerTargets(draft, item, ctx);
  },
  resolvesImmediately: (_state, item) => item.origin === "add",
  // 383.3.a–b: a trigger's "you may" and cost, when it is finalized.
  prepare: (draft, item, ctx) => prepareTrigger(draft, item, ctx),
  resolve: (draft, item, ctx) => {
    const { defId, ability: carried, baseCost } = item.payload as unknown as PlayAbilityPayload;
    const ability =
      carried ??
      definitionOf(ctx, defId).abilities?.find((candidate) => candidate.id === item.abilityId);
    if (ability?.kind !== "activated" && ability?.kind !== "triggered") {
      throw new InternalEngineError(
        `No activated or triggered ability ${String(item.abilityId)} on ${defId}`,
      );
    }
    if (ability.kind === "activated") {
      // 377.2.a: "using" an activated ability happens when it resolves.
      ctx.events.push({
        kind: "abilityActivated",
        seat: item.controller,
        source: item.sourceId ?? null,
        defId,
        abilityId: ability.id,
        ...(baseCost === undefined ? {} : { energyCost: baseCost.energy }),
        item: item.id,
      });
    }
    const frame = revalidateTargets(draft as GameState, frameOfItem(item), ability.effect, ctx);
    runSteps(draft, frame, [ability.effect], ctx);
  },
};

/**
 * 388–389: a Reflexive Trigger's item (`dsl/reflexive.ts`): its "you may"
 * (388.4), modes and targets when it is finalized; resolving runs the steps
 * it carries, its targets revalidated (359.3.e), like any ability (407.5).
 */
const reflexiveHandler: ChainItemHandler = {
  prepare: prepareReflexive,
  finalize: finalizeReflexive,
  resolve: (draft, item, ctx) => {
    const { step } = item.payload as unknown as ReflexivePayload;
    const frame = revalidateTargets(draft as GameState, frameOfItem(item), step, ctx);
    runSteps(draft, frame, [step], ctx);
  },
};

/**
 * Whether playing `effect` makes a choice in step 2 that may need the player
 * (355.3 modes, 355.6–355.14 targets): then `finalizeOrAsk` tries it first.
 */
export function choosesWhilePlayed(effect: Step | undefined): boolean {
  if (modeStepOf(effect) !== undefined) return true;
  let moves = false;
  walkPlayed(effect, [], undefined, (step) => {
    if (step.kind === "move" && step.to === "chosen") moves = true;
  });
  return moves || targetSpecsOf(effect).length > 0;
}

function definitionOf(ctx: ChainContext, defId: string): CardDefinition {
  const def = Object.hasOwn(ctx.defs, defId) ? ctx.defs[defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${defId}`);
  return def;
}

/** The Chain Item types of playing a card or an ability, by `payload.type`. */
export const PLAY_ITEM_TYPES: Readonly<Record<string, ChainItemHandler>> = Object.freeze({
  [PLAY_UNIT]: unitHandler,
  [PLAY_GEAR]: gearHandler,
  [PLAY_SPELL]: spellHandler,
  [PLAY_ABILITY]: abilityHandler,
  [REFLEXIVE_ITEM]: reflexiveHandler,
});

/* ---------------------------------------------------------------- */
/*  Before step 1                                                   */
/* ---------------------------------------------------------------- */

interface StepContext {
  readonly draft: Draft<GameState>;
  readonly seat: Seat;
  readonly def: CardDefinition;
  readonly reject: Reject;
}

/**
 * Before step 1: the card is `seat`'s, in their hand or Champion Zone
 * (108.3.d) or, if Hidden, in the Facedown Zone of a battlefield (811.1.b), or
 * in their Trash or Banishment when Flow or a permission allows it (420.1.a,
 * `play-from.ts`), and is a unit, gear or spell. Returns its definition,
 * whether it comes from the Facedown Zone (its base cost is ignored) and the
 * other zone it comes from, if any.
 */
function playableCard(
  { draft, seat, reject }: Omit<StepContext, "def">,
  cardId: CardInstanceId,
  defs: CardDefinitionMap,
  rules: EngineRules,
): {
  def: CardDefinition;
  facedown: boolean;
  source: PlaySource | null;
  origin: PlayOrigin;
} {
  const card = Object.hasOwn(draft.cards, cardId) ? draft.cards[cardId] : undefined;
  if (!card) return reject("card_not_found", `No card ${cardId}`);
  const where = locateCard(draft as GameState, cardId);
  const facedown = where?.zone === "facedown" && card.controller === seat;
  const fromHand = where?.zone === "hand" && where.seat === seat;
  const fromChampion = where?.zone === "championZone" && where.seat === seat;
  const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${card.defId} for ${cardId}`);
  const source =
    fromHand || fromChampion || facedown
      ? null
      : playSourceOf(draft as GameState, seat, cardId, def, defs, rules.effectProviders);
  if (!fromHand && !fromChampion && !facedown && source === null) {
    return reject(
      "invalid_target",
      `${cardId} is not in ${seat}'s hand, Champion Zone or Facedown Zone, and nothing lets ${seat} play it from ${where?.zone ?? "nowhere"}`,
    );
  }
  if (def.type !== "unit" && def.type !== "gear" && def.type !== "spell") {
    return reject("invalid_target", `A ${def.type} is not played (${cardId})`);
  }
  if (facedown) {
    // 811.1: only a Hidden card plays from there (its own text is hidden, but granted keywords count).
    if (!hasKeyword(draft as GameState, defs, cardId, "hidden", rules.effectProviders)) {
      return reject("invalid_target", `${def.name} is not a Hidden card`);
    }
    const hiddenOnTurn = hiddenOnTurnOf(draft as GameState, cardId);
    // 811.1.b: "beginning on the next turn", of either player.
    if (hiddenOnTurn === undefined || hiddenOnTurn >= draft.turn.number) {
      return reject(
        "invalid_timing",
        `${def.name} was hidden this turn: it can be played from the next turn on`,
      );
    }
    const battlefield =
      where?.zone === "facedown" ? draft.battlefields[where.battlefield]?.card : undefined;
    if (
      battlefield !== undefined &&
      hasRestriction(draft as GameState, defs, seat, "revealHidden", rules.effectProviders, {
        battlefield,
      })
    ) {
      return reject(
        "restricted",
        `${def.name} cannot be revealed at ${battlefieldName(draft as GameState, defs, battlefield)}`,
      );
    }
  }
  const origin: PlayOrigin = facedown
    ? "facedown"
    : fromHand
      ? "hand"
      : fromChampion
        ? "championZone"
        : source!.zone;
  return { def, facedown, source, origin };
}

/** O payload de um item de carta sendo jogada, com a origem do play. */
function playCardPayload(
  def: CardDefinition,
  origin: PlayOrigin,
  facedown: boolean,
  source: PlaySource | null,
  hiddenAt?: CardInstanceId,
): ChainItemPayload {
  const unitLike = def.type === "unit" || isPrintedUnitGear(def);
  const type = unitLike ? PLAY_UNIT : def.type === "gear" ? PLAY_GEAR : PLAY_SPELL;
  // 811.1.d: what is played from face down remembers its battlefield.
  if (facedown) {
    return {
      type,
      ignoreBase: true,
      playedFrom: origin,
      ...(hiddenAt === undefined ? {} : { hiddenAt }),
    };
  }
  if (source !== null) return { type, from: source.zone, playedFrom: origin };
  return { type, playedFrom: origin };
}

/** The battlefield whose Facedown Zone holds `cardId`, if it is face down. */
function hiddenBattlefieldOf(state: GameState, cardId: CardInstanceId): CardInstanceId | undefined {
  const where = locateCard(state, cardId);
  return where?.zone === "facedown" ? state.battlefields[where.battlefield]?.card : undefined;
}

/** Whether a "can't play spells with that name" restriction blocks `name` (Fallen Feline). */
function namedCardBlocked(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  name: string,
  providers: EngineRules["effectProviders"],
): boolean {
  return (
    hasRestriction(state, defs, seat, "playSpell", providers, { cardName: name }) &&
    !hasRestriction(state, defs, seat, "playSpell", providers, {})
  );
}

/** 363–366: whether `seat` is prohibited from playing `def` here now. */
function playRestriction(
  state: GameState,
  seat: Seat,
  def: CardDefinition,
  defs: CardDefinitionMap,
  rules: EngineRules,
  location?: PlayLocation,
  cardId?: CardInstanceId,
): string | null {
  const providers = rules.effectProviders;
  if (hasRestriction(state, defs, seat, "playCard", providers, { cardName: def.name })) {
    return `${def.name} cannot be played: ${seat} cannot play cards this turn`;
  }
  if (cardId !== undefined && hasRestriction(state, defs, cardId, "playCard", providers)) {
    return `${def.name} cannot be played right now`;
  }
  if (
    def.type === "spell" &&
    hasRestriction(state, defs, seat, "playSpell", providers, { cardName: def.name })
  ) {
    return `${def.name} cannot be played: ${seat} cannot play spells${
      namedCardBlocked(state, defs, seat, def.name, providers) ? " with that name" : " this turn"
    }`;
  }
  if (
    (def.type === "unit" || isPrintedUnitGear(def)) &&
    location?.kind === "battlefield" &&
    hasRestriction(state, defs, seat, "playUnitToBattlefield", providers, {
      battlefield: location.id,
    })
  ) {
    return `${def.name} cannot be played to ${battlefieldName(state, defs, location.id)}`;
  }
  return null;
}

/**
 * Before step 1: the timing of 152–155 and Priority (312.1), read on the
 * state before the card moves (moving it to the chain closes the state). The
 * card's timing is its printed or granted [Action] or [Reaction]
 * (`timingOf`, 806, 813).
 */
function checkTiming(
  { draft, seat, def, reject }: StepContext,
  cardId: CardInstanceId,
  defs: CardDefinitionMap,
  rules: EngineRules,
  checkPriority = true,
  location?: PlayLocation,
): void {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  const prohibited = playRestriction(draft as GameState, seat, def, defs, rules, location, cardId);
  if (prohibited !== null) reject("restricted", prohibited);
  const timing = playTiming(draft as GameState, seat);
  const keyword = timingOf(draft as GameState, defs, cardId, rules.effectProviders);
  // 822.1.b: Ambush gives [Reaction] while the unit is played to a battlefield
  // where its player controls units.
  const ambush =
    location?.kind === "battlefield" &&
    includesLocation(
      ambushLocations(draft as GameState, seat, cardId, defs, rules.effectProviders),
      location,
    );
  if (!ambush && !timingAllows(keyword, timing)) {
    reject(
      "invalid_timing",
      `${def.name} (${keyword === "normal" ? "no timing keyword" : keyword}) cannot be played now: ` +
        `${timing.showdown ? "Showdown" : "Neutral"} ${timing.open ? "Open" : "Closed"}, ` +
        `${timing.ownTurn ? "own" : "opponent's"} turn, ${draft.turn.phase} phase`,
    );
  }
  if (checkPriority) assertPriority(draft as GameState, seat, reject);
}

/* ---------------------------------------------------------------- */
/*  The card's own steps (355, 358)                                 */
/* ---------------------------------------------------------------- */

/**
 * 355, step 2: the Location of a unit or gear (355.2): one of
 * `validPlayLocations`. Without one, the Base. A spell takes none.
 */
function chooseLocation(
  def: CardDefinition,
  seat: Seat,
  location: PlayLocation | undefined,
  defs: CardDefinitionMap,
  rules: EngineRules,
  force = false,
): ChooseHook {
  return (draft, item, { reject }) => {
    if (def.type !== "unit" && def.type !== "gear") {
      if (location !== undefined) {
        reject("invalid_location", `A ${def.type} is not played to a Location (359.3)`);
      }
      return;
    }
    // 811.1.d.1: from face down there is one Location, so none given means it.
    const { hiddenAt } = item.payload;
    const chosen: Location =
      location === undefined && typeof hiddenAt === "string"
        ? { kind: "battlefield", id: hiddenAt as CardInstanceId }
        : location?.kind === "battlefield"
          ? location
          : { kind: "base", seat: location?.seat ?? seat };
    if (!force) {
      assertPlayLocation(
        draft as GameState,
        seat,
        item.sourceId!,
        def,
        chosen,
        defs,
        rules,
        reject,
      );
    }
    // The rest of the payload (811.1.b: `ignoreBase`) stays.
    item.payload =
      def.type === "unit" || isPrintedUnitGear(def)
        ? { ...item.payload, type: PLAY_UNIT, location: chosen }
        : { ...item.payload, type: PLAY_GEAR, location: chosen };
  };
}

/**
 * "If they do, they play it to this battlefield" (Dragon Roost): after the
 * optional additional cost is settled, the chosen destination is replaced by
 * the effect's battlefield. `forceLocation` plays from an effect keep theirs.
 */
function applyForcedDestination(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  def: CardDefinition,
  env: { readonly defs: CardDefinitionMap; readonly rules?: EngineRules },
  force: boolean,
): void {
  if (force || (def.type !== "unit" && def.type !== "gear")) return;
  const destination = forcedPaidDestination(
    draft as GameState,
    item as ChainItem,
    def,
    env.defs,
    env.rules?.effectProviders,
  );
  if (destination !== null) {
    item.payload = { ...item.payload, location: destination };
  }
}

/** The battlefield's name for the player, or its id when it has no definition. */
function battlefieldName(state: GameState, defs: CardDefinitionMap, id: CardInstanceId): string {
  const defId = state.cards[id]?.defId;
  return defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId]!.name : String(id);
}

/** 355.2: `location` is one of the Locations `seat` may play `cardId` to now. */
function assertPlayLocation(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  location: Location,
  defs: CardDefinitionMap,
  rules: EngineRules,
  reject: Reject,
): void {
  if (
    (def.type === "unit" || isPrintedUnitGear(def)) &&
    location.kind === "battlefield" &&
    hasRestriction(state, defs, seat, "playUnitToBattlefield", rules.effectProviders, {
      battlefield: location.id,
    })
  ) {
    return reject(
      "restricted",
      `${def.name} cannot be played to ${battlefieldName(state, defs, location.id)}`,
    );
  }
  const valid = validPlayLocations(state, seat, cardId, defs, rules.effectProviders);
  if (includesLocation(valid, location)) return;
  if (location.kind === "base") {
    if (location.seat !== seat) {
      return reject("invalid_location", `${def.name} cannot be played to an opponent's Base`);
    }
    return reject("invalid_location", `${def.name} can only be played to a battlefield`);
  }
  if (!state.battlefields.some((bf) => bf.card === location.id)) {
    return reject("invalid_location", `No battlefield ${location.id}`);
  }
  reject(
    "invalid_location",
    `${def.name} cannot be played to ${battlefieldName(state, defs, location.id)}`,
  );
}

/**
 * 356, step 3: the base cost of playing `def`, its printed cost (356.1, 206),
 * never below 0 (356.6). The pipeline's cost hooks modify it (`costs.ts`). `legalIntents` prices its candidates
 * with it too.
 */
export function printedCost(def: CardDefinition): Cost {
  return { energy: Math.max(0, def.energyCost), power: [...def.powerCost] };
}

/** One above the highest `c<n>` card id in `state`. */
function nextFreeInstance(state: GameState): number {
  let next = 0;
  for (const id of Object.keys(state.cards)) {
    if (id.charCodeAt(0) !== 99) continue; // "c"
    const n = Number(id.slice(1));
    if (Number.isInteger(n) && n >= next) next = n + 1;
  }
  return next;
}

/**
 * The total cost `seat` would pay to play `cardId` now: its base cost through
 * the pipeline's cost hooks (356), priced on the card as a Pending item
 * before any choice. Null when a hook rejects. `legalIntents` prices its
 * candidates with it.
 */
export function prospectiveCost(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  defs: CardDefinitionMap,
  rules: EngineRules,
  source: PlaySource | null = playSourceOf(state, seat, cardId, def, defs, rules.effectProviders),
  options: { readonly assumeChoosesSource?: boolean; readonly location?: PlayLocation } = {},
): Cost | null {
  // 811.1.b: a card in a Facedown Zone is played ignoring its base cost. Its
  // text is hidden there, so what changes its own cost (366.2.a) only counts
  // once it is on the chain: price it there, as the real play does. The same
  // for a card played from the Trash or Banishment (366.1): its passive reads
  // the zone it is played from. A card from the Champion Zone is not from the
  // hand either (Rek'Sai - Breacher), so it is priced on the chain too.
  const facedown = locateCard(state, cardId)?.zone === "facedown";
  const where = locateCard(state, cardId);
  const origin: PlayOrigin = facedown
    ? "facedown"
    : source !== null
      ? source.zone
      : where?.zone === "championZone"
        ? "championZone"
        : "hand";
  const payload = {
    ...playCardPayload(def, origin, facedown, source, hiddenBattlefieldOf(state, cardId)),
    ...((def.type === "unit" || def.type === "gear") && options.location !== undefined
      ? { location: options.location }
      : {}),
  };
  let priced = state;
  let sourceId = cardId;
  // #709: a Delayed Passive that reads "zone: chain" (Vaults of Helia, "your units cost 1 more")
  // only prices a card once it is on the chain, so a hand card is priced there too when one is active.
  if (origin !== "hand" || state.delayed.length > 0) {
    priced = produce(state, (draft) => {
      // Throwaway copy (#682): the projected view scrubs `nextInstance` to 0, so
      // mint above every id in this copy; the caller's state is never touched.
      draft.nextInstance = Math.max(draft.nextInstance, nextFreeInstance(state));
      sourceId = moveCard(draft, cardId, { zone: "chain", payload }, { controller: seat });
    });
  }
  const item: ChainItem = {
    id: chainItemId("prospective"),
    kind: "card",
    controller: seat,
    status: "pending",
    sourceId,
    payload,
    ...(source === null ? {} : { playedVia: source.via }),
  };
  const mode = modeStepOf(def.effect);
  const possibleTargets =
    options.assumeChoosesSource === true ||
    def.type !== "spell" ||
    !costModifierDependsOnTargets(priced, item, defs, rules.effectProviders)
      ? undefined
      : possibleTargetsOf(
          priced,
          item,
          defs,
          rules,
          mode === undefined ? [] : mode.modes.map((_, index) => index),
        );
  try {
    return totalCostOf(priced, item, source?.baseCost ?? printedCost(def), rules.finalization, {
      defs,
      rules,
      ...(options.assumeChoosesSource === true ? { assumeChoosesSource: true as const } : {}),
      ...(possibleTargets === undefined ? {} : { possibleTargets }),
      reject: (code, message) => {
        throw new IllegalIntentError(code, message, null);
      },
    });
  } catch (error) {
    if (isIllegalIntentError(error)) return null;
    throw error;
  }
}

/** Preview the selected Adds against the play's cost before optional choices. */
export function coversPlayCost(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  payWith: readonly RuneActivation[],
  defs: CardDefinitionMap,
  rules: EngineRules,
): boolean {
  const card = state.cards[cardId];
  const def = card && defs[card.defId];
  if (!def) return false;
  const cost = prospectiveCost(state, seat, cardId, def, defs, rules);
  if (!cost) return false;
  try {
    const preview = produce(state, (draft) => {
      // Throwaway copy (#682/#1443): the projected view scrubs `nextInstance` to 0,
      // so mint above every id in this copy; the caller's state is never touched.
      draft.nextInstance = Math.max(draft.nextInstance, nextFreeInstance(state));
      activatePayWith(draft, seat, payWith, playTiming(state, seat), {
        defs,
        rules,
        reject: rejecter(null),
      });
    });
    return !isIllegalIntentError(
      payCost(preview.runePools[seat], cost, def.domains, {
        context: spendContext(preview, { kind: "playCard", cardType: def.type }),
      }),
    );
  } catch (error) {
    if (isIllegalIntentError(error)) return false;
    throw error;
  }
}

/* ---------------------------------------------------------------- */
/*  A card played by an effect (`playCardFrom`)                     */
/* ---------------------------------------------------------------- */

/** One card played by an effect, with the choices made so far. */
export interface EffectPlayOptions {
  readonly cardId: CardInstanceId;
  readonly seat: Seat;
  readonly origin: PlayOrigin;
  /** Flow or permission source, when the card is played from the Trash or Banishment. */
  readonly source: PlaySource | null;
  /** Destination of a unit or gear, already chosen; the Base when absent. */
  readonly location?: PlayLocation;
  /** Changes to this play's cost only (ignoring or reducing it). */
  readonly playCost?: PlayCostOverride;
  /** "Play it to that battlefield": the Location is forced, not checked against 355.2. */
  readonly forceLocation?: true;
  /** Where the card goes when it leaves the chain instead of the Trash. */
  readonly afterPlay?: "recycle" | "banish";
  /** The choices answered so far, by `AwaitedChoice.key`. */
  readonly answers: Readonly<Record<string, DecisionValue>>;
  /** Timing for the canonical rune payment (before the card went on the chain). */
  readonly autoPay: PlayTiming;
}

/**
 * Steps 1–5 of playing a card as the instruction of an effect (359.3, 420):
 * the same finalization pipeline as `playCard` (choices, cost, payment,
 * legality), with no timing or Priority check, the one-play cost changes on
 * the item and the canonical rune payment for the pool. The item is left
 * Pending on the chain for FEPR to finalize and resolve normally.
 */
export function playCardFromEffect(
  draft: Draft<GameState>,
  options: EffectPlayOptions,
  { defs, rules, reject }: { defs: CardDefinitionMap; rules: EngineRules; reject: Reject },
): FinalizationResult {
  const card = Object.hasOwn(draft.cards, options.cardId) ? draft.cards[options.cardId] : undefined;
  if (!card) return reject("card_not_found", `No card ${options.cardId}`);
  const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
  if (!def) throw new InternalEngineError(`No definition ${card.defId} for ${options.cardId}`);
  if (def.type !== "unit" && def.type !== "gear" && def.type !== "spell") {
    return reject("invalid_target", `A ${def.type} is not played (${options.cardId})`);
  }
  const { seat } = options;
  const resolved: PlayLocation | undefined =
    def.type === "unit" || def.type === "gear"
      ? options.location?.kind === "battlefield"
        ? options.location
        : { kind: "base", seat: options.location?.seat ?? seat }
      : undefined;
  if (resolved !== undefined) {
    const prohibited = playRestriction(
      draft as GameState,
      seat,
      def,
      defs,
      rules,
      resolved,
      options.cardId,
    );
    if (prohibited !== null) return reject("restricted", prohibited);
  }
  const baseCost = options.source?.baseCost ?? printedCost(def);
  const payload = {
    ...playCardPayload(def, options.origin, false, options.source),
    ...(options.playCost === undefined ? {} : { playCost: options.playCost }),
  };
  const request: FinalizationRequest = {
    item: {
      kind: "card",
      controller: seat,
      sourceId: options.cardId,
      payload,
      ...(options.source === null ? {} : { playedVia: options.source.via }),
      ...(options.afterPlay === undefined ? {} : { afterPlay: options.afterPlay }),
    },
    baseCost,
    domains: def.domains,
    spendUse: { kind: "playCard", cardType: def.type },
    answers: options.answers,
    autoPay: options.autoPay,
    prepay: (d) => {
      if (d.chain.items.length === 0) return [];
      const item = d.chain.items.at(-1)!;
      return [
        ...payAdditionalCosts(d, item, seat, { defs, rules }, reject),
        ...payOptionalKeywordCosts(d, item, seat, { defs, rules }, reject),
      ];
    },
    choose: (d, item, env) => {
      chooseLocation(
        def,
        seat,
        resolved,
        defs,
        rules,
        options.forceLocation === true,
      )(d, item, env);
      chooseAsPlayed(def.asPlayed)(d, item, env);
      chooseOptionalKeywords(def, baseCost, "showOff")(d, item, env);
      if (additionalBeforeTargets(def)) chooseAdditionalCosts(def, baseCost)(d, item, env);
    },
    confirmCosts: (d, item, env) => {
      chooseOptionalKeywords(def, baseCost, "costs")(d, item, env);
      chooseRepeatChoices(d, item, env);
      if (!additionalBeforeTargets(def)) chooseAdditionalCosts(def, baseCost)(d, item, env);
      chooseOptionalAdditionalComponents(d, item, env);
      applyForcedDestination(d, item, def, env, options.forceLocation === true);
    },
    checkLegal: (d, chained) => {
      if (def.type !== "unit" && def.type !== "gear") return;
      if (options.forceLocation === true) return;
      const { location } = chained.payload as unknown as PlayUnitPayload | PlayGearPayload;
      assertPlayLocation(
        d as GameState,
        seat,
        chained.sourceId!,
        def,
        location,
        defs,
        rules,
        reject,
      );
    },
  };
  return runFinalization(draft, request, rules.finalization, { defs, reject, rules });
}

/* ---------------------------------------------------------------- */
/*  The intent                                                      */
/* ---------------------------------------------------------------- */

/** The continuation of a play waiting on a choice of step 2 (a target): `resumePlayCard`. */
export const PLAY_CHOICES_CONTINUATION = "playChoices";

/** What a play waiting on a choice keeps: the intent, the answers so far and the choice asked. */
const playChoicesSchema = z.object({
  intent: playCardIntent,
  key: z.string(),
  answers: z.record(
    z.string(),
    z.custom<DecisionValue>((value) => value !== undefined),
  ),
});

/**
 * 353: play a card. Steps 1–5 run here through the pipeline; step 6
 * (finalize, 359) runs in FEPR right after, through the handlers above.
 *
 * A choice of step 2 that needs the player (a target among several, 355.6)
 * is asked as a decision before anything happens: the steps run on a copy,
 * which is dropped, so the state stays as it was until every choice is made
 * (358.5). Each answer plays the card again with the answers so far
 * (`resumePlayCard`); a play that cannot be finished (too few targets, an
 * unpayable cost) is rejected before the first question.
 */
export const playCard: Reducer<"playCard"> = (draft, intent, { defs, rules, reject }) =>
  playWithAnswers(draft, intent, {}, { defs, rules, reject }, true);

/**
 * The continuation of `PLAY_CHOICES_CONTINUATION`: play the card again with
 * the new answer. Nothing but `decide` or `concede` happened since it was
 * asked, so timing still holds; only Priority, taken away while the decision
 * waits (335), is not checked again.
 */
export const resumePlayCard: DecisionContinuation = (draft, answer, saved, ctx) => {
  const parsed = playChoicesSchema.safeParse(saved);
  if (!parsed.success) throw new InternalEngineError("Malformed play continuation");
  const { intent, answers, key } = parsed.data;
  const events = playWithAnswers(
    draft,
    intent,
    { ...answers, [key]: answer },
    { defs: ctx.defs, rules: ctx.rules, reject: rejecter(intent) },
    false,
  );
  ctx.events.push(...events);
};

/**
 * Whether the play has optional choices (keywords or printed additional costs).
 * A card not from the hand is read on the chain, where passives that grant it
 * a keyword while it is played (Rek'Sai - Breacher) apply; the hand keeps the
 * cheap read of the card as it is.
 */
/** Whether a definition or value carries a continuous op that can change play choices. */
function hasChoiceOp(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => hasChoiceOp(item, seen));
  const record = value as Record<string, unknown>;
  if (record.kind === "grantKeyword" || record.kind === "modifyCost") return true;
  return Object.values(record).some((child) => hasChoiceOp(child, seen));
}

/**
 * Whether moving the card to the Chain could change its optional choices:
 * only a continuous `grantKeyword` (Accelerate/Repeat/Show Off) or a
 * `modifyCost` with an optional additional cost can. With none in the
 * definitions, the stored effects or the delayed abilities, the trial play on
 * a Chain copy cannot differ from the cheap read (#471).
 */
function chainMayChangeOptionalChoices(
  state: GameState,
  defs: CardDefinitionMap,
  providers: EngineRules["effectProviders"],
): boolean {
  if (
    providers.length !== EFFECT_PROVIDERS.length ||
    providers.some((provider, index) => provider !== EFFECT_PROVIDERS[index])
  ) {
    return true;
  }
  if (
    definitionsMayHavePassiveOp(defs, "grantKeyword") ||
    definitionsMayHavePassiveOp(defs, "modifyCost")
  ) {
    return true;
  }
  if (
    state.effects.some(
      (effect) => effect.op.kind === "grantKeyword" || effect.op.kind === "modifyCost",
    )
  ) {
    return true;
  }
  return state.delayed.some((instance) => hasChoiceOp(instance.ability));
}

function hasOptionalChoicesForPlay(
  draft: Draft<GameState>,
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  origin: PlayOrigin,
  facedown: boolean,
  source: PlaySource | null,
  defs: CardDefinitionMap,
  rules: EngineRules,
): boolean {
  const providers = rules.effectProviders;
  if (origin === "hand") {
    if (hasOptionalChoices(draft as GameState, defs, cardId, providers)) return true;
    if (!chainMayChangeOptionalChoices(draft as GameState, defs, providers)) return false;
  }
  const payload = playCardPayload(
    def,
    origin,
    facedown,
    source,
    hiddenBattlefieldOf(draft as GameState, cardId),
  );
  let found = false;
  produce(readable(draft) as GameState, (copy) => {
    const moved = moveCard(copy, cardId, { zone: "chain", payload }, { controller: seat });
    found = hasOptionalChoices(copy as GameState, defs, moved, providers);
  });
  return found;
}

function playWithAnswers(
  draft: Draft<GameState>,
  intent: IntentOf<"playCard">,
  answers: Readonly<Record<string, DecisionValue>>,
  { defs, rules, reject }: { defs: CardDefinitionMap; rules: EngineRules; reject: Reject },
  checkPriority: boolean,
): GameEvent[] {
  const { seat } = intent;
  const base = { draft, seat, reject };
  const { def, facedown, source, origin } = playableCard(base, intent.cardId, defs, rules);
  const step: StepContext = { ...base, def };
  checkTiming(step, intent.cardId, defs, rules, checkPriority, intent.location);
  // The state the `payWith` Adds are timed against (nothing moved yet).
  const timing = playTiming(draft as GameState, seat);

  const baseCost = source?.baseCost ?? printedCost(def);
  const hiddenAt = hiddenBattlefieldOf(draft as GameState, intent.cardId);
  const request: FinalizationRequest = {
    item: {
      kind: "card",
      controller: seat,
      sourceId: intent.cardId,
      // 811.1.b: from the Facedown Zone the base cost is ignored (356.1.b).
      // 420.1.a: from the Trash or Banishment, the zone the passives of the card read (366.1).
      payload: playCardPayload(def, origin, facedown, source, hiddenAt),
      ...(source === null ? {} : { playedVia: source.via }),
    },
    // 829.1.b: the Flow cost replaces the printed one (356.1.a).
    baseCost,
    domains: def.domains,
    spendUse: { kind: "playCard", cardType: def.type },
    answers,
    // 357.1.a, 430.3: the `payWith` Add abilities need no Priority; their
    // timing is read before the card went on the chain. With an optional
    // additional cost taken, the `decide` that said "yes" already paid the
    // total (`optional-keywords.ts`), so they are not used.
    prepay: (d, total) => {
      // The item just put on the chain (354) is the last one.
      const pending = d.chain.items.at(-1)!;
      const additional = payAdditionalCosts(d, pending, seat, { defs, rules }, reject);
      const keyword = payOptionalKeywordCosts(d, pending, seat, { defs, rules }, reject);
      const payWith = paidWithKeywords(pending) ? [] : (intent.payWith ?? []);
      const events = [
        ...additional,
        ...keyword,
        ...activatePayWith(d, seat, payWith, timing, { defs, rules, reject }),
      ];
      // Uma escolha da etapa 2 (um alvo com Deflect, um custo adicional) pode
      // mudar o total depois que o `payWith` original foi calculado (#602):
      // completa o que faltar com o pagamento canônico sobre o estado atual.
      const hasChosen =
        Object.keys(answers).length > 0 || Object.keys(pending.frame?.targets ?? {}).length > 0;
      const costChanged =
        total.energy !== baseCost.energy || total.power.join() !== baseCost.power.join();
      // A target-dependent cost (356.4: a discount that may have been priced,
      // or Deflect) can raise the total once the step-2 targets are known.
      const targetCost =
        hasChosen &&
        !costChanged &&
        costModifierDependsOnTargets(
          d as GameState,
          pending as ChainItem,
          defs,
          rules.effectProviders,
        );
      if (hasChosen && (costChanged || targetCost)) {
        const context = spendContext(d as GameState, {
          kind: "playCard",
          cardType: def.type,
        });
        const completion = canonicalPayment(
          d as GameState,
          seat,
          total,
          defs,
          def.domains,
          context,
        );
        if (completion !== null && completion.length > 0) {
          events.push(...activatePayWith(d, seat, completion, timing, { defs, rules, reject }));
        }
      }
      return events;
    },
    // 355.1.a: the optional keywords' yes/no, after the Location.
    choose: (d, item, env) => {
      chooseLocation(def, seat, intent.location, defs, rules)(d, item, env);
      chooseAsPlayed(def.asPlayed)(d, item, env);
      chooseOptionalKeywords(def, baseCost, "showOff")(d, item, env);
      if (additionalBeforeTargets(def)) chooseAdditionalCosts(def, baseCost)(d, item, env);
    },
    confirmCosts: (d, item, env) => {
      chooseOptionalKeywords(def, baseCost, "costs")(d, item, env);
      chooseRepeatChoices(d, item, env);
      if (!additionalBeforeTargets(def)) chooseAdditionalCosts(def, baseCost)(d, item, env);
      chooseOptionalAdditionalComponents(d, item, env);
      applyForcedDestination(d, item, def, env, false);
    },
    // 358: the Location must still be valid after paying (355.2); an Ambush
    // battlefield with no unit of the player left is not (822.3).
    checkLegal: (d, chained) => {
      if (def.type !== "unit" && def.type !== "gear") return;
      const { location } = chained.payload as unknown as PlayUnitPayload | PlayGearPayload;
      assertPlayLocation(
        d as GameState,
        seat,
        chained.sourceId!,
        def,
        location,
        defs,
        rules,
        reject,
      );
    },
  };
  const env = { defs, reject, rules };

  const costChoice = hasCostComponentChoice(
    draft as GameState,
    {
      id: chainItemId("prospective"),
      kind: "card",
      controller: seat,
      status: "pending",
      sourceId: intent.cardId,
      payload: request.item.payload,
    },
    defs,
    rules.effectProviders,
  );
  const outcome = finalizeOrAsk(
    draft,
    request,
    rules.finalization,
    env,
    choosesWhilePlayed(def.effect) ||
      def.asPlayed !== undefined ||
      hasOptionalChoicesForPlay(
        draft,
        seat,
        intent.cardId,
        def,
        origin,
        facedown,
        source,
        defs,
        rules,
      ) ||
      hasAdditionalCosts(def) ||
      costChoice,
    {
      continuation: PLAY_CHOICES_CONTINUATION,
      saved: (key, given) =>
        ({ intent, answers: { ...answers, ...given }, key }) as unknown as DecisionValue,
    },
  );
  if ("asked" in outcome) return outcome.asked;
  const { itemId, item, events } = outcome.done;
  const chained = draft.chain.items.find((candidate) => candidate.id === itemId);
  if (chained !== undefined) {
    chained.playCountsBefore = cardPlayCountsBefore(
      draft as GameState,
      seat,
      defs,
      undefined,
      undefined,
    );
  }
  return [
    {
      kind: "cardPlayed",
      seat,
      card: item.sourceId!,
      defId: def.id,
      item: itemId,
      origin,
      ...(source === null ? {} : { playedVia: source.via }),
    },
    ...events,
  ];
}
