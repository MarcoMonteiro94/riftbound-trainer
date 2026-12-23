/**
 * Continuous effects and the layer resolution of Might (143.2, 475–482).
 *
 * A stored effect (`GameState.effects`) is created by a spell or an ability
 * and added with `addEffect`, which gives it its timestamp (482). Passive
 * abilities, whose effects depend on the board, are not stored: the functions
 * of `EngineRules.effectProviders` (the `EFFECT_PROVIDERS` of #24, filled by
 * Phase 3) derive them from the state on every read.
 *
 * `resolveMight` is pure and keeps no cache. It applies the layers in order
 * (479): 1 Copy has no op yet; 3 Ability-Altering (keywords) is read by
 * `keywords.ts` and does not change Might; 2 sets the Base Might
 * (the latest `setBaseMight` wins); 4 adds and subtracts, increases before
 * reductions (479.4.e), each group by timestamp. Without conditional effects
 * no effect can depend on another (480–481), so timestamp order is enough
 * (482); Phase 3 adds the dependency check of 481.2 with the passives.
 *
 * Negative Might is kept (143.2.c.1): `getMight` returns the real value, and
 * only `mightForReference` turns it into 0 (143.2.c).
 */

import { castDraft, original, type Draft } from "immer";
import { markCleanup } from "./cleanup";
import { attachedEffectAlive, restoreCopiedTraits } from "./copies";
import { changeController } from "./movement";
import { InternalEngineError } from "./errors";
import { untilYourNextTurnEnd } from "./extra-turns";
import { isReadOnly, readable } from "./readable";
import type { EffectOp } from "./dsl";
import { MIGHT_EFFECTS, type EffectOpFilter } from "./effect-filters";
import type {
  CardDefinitionMap,
  GameEvent,
  CardInstanceId,
  ContinuousEffect,
  ContinuousEffectOp,
  EffectLayer,
  GameState,
} from "./types";
import { SEATS, type Seat } from "./types";

function isSeat(target: CardInstanceId | Seat): target is Seat {
  return (SEATS as readonly string[]).includes(target);
}

/**
 * Derives the effects of passive abilities from the board (365). They are
 * never stored, so a limit in them is evaluated on every read (479.4.b does
 * not snapshot passives). Each carries the timestamp of its source
 * (`CardInstance.timestamp`), on the scale of `GameState.nextTimestamp`
 * (482). `passiveEffects` (`dsl/passives.ts`) is the built-in one; the
 * dependency check of 481.2 is still to come.
 */
export type EffectProvider = (
  state: GameState,
  defs: CardDefinitionMap,
  filter?: EffectOpFilter,
) => readonly ContinuousEffect[];

/** The three forms of Might (143.2.a). */
export interface ResolvedMight {
  /** The number printed on the card. */
  readonly printed: number;
  /** After layer 2 (143.2.a, 479.2). */
  readonly base: number;
  /** After layer 4: the unit's "Might" (143.2.a.1). May be negative (143.2.c.1). */
  readonly effective: number;
}

/** The layer each op belongs to (479); null for the ops outside the layers. */
export function layerOf(op: ContinuousEffectOp | EffectOp): EffectLayer | null {
  switch (op.kind) {
    case "setBaseMight":
    case "unitGear":
    case "grantTag":
    case "removeTag":
      return 2;
    case "grantKeyword":
    case "removeKeyword":
    case "grantAbility":
    case "grantActivatedAbilities":
      return 3;
    case "modifyMight":
      return 4;
    case "copyTraits":
      return 1;
    case "modifyCost":
    case "permission":
    case "untargetable":
    case "restriction":
    case "suppressTrigger":
    case "ignoreTank":
    case "assignedLast":
    case "equateScoreMethods":
    case "anyDamageKills":
    case "bonusDamage":
    case "buffBonus":
    case "seeFacedown":
    case "channelLimit":
    case "control":
    case "copyText":
    case "additionalTrigger":
    case "bonusAdd":
    case "hideLimit":
    case "hideCost":
    case "skipPhase":
    case "replaceTrash":
    case "victoryScore":
    case "standardMoveCost":
    case "borrowedLegend":
      return null;
  }
}

/** By timestamp, then id, so the order never depends on insertion. */
function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * How much a `modifyMight` changes `current` Might: its amount, limited by
 * `min`/`max`. An increase never becomes negative (479.4.c) nor a reduction
 * positive, and neither grows past its amount.
 */
function limitedAmount(op: Extract<ContinuousEffectOp, { kind: "modifyMight" }>, current: number) {
  let result = current + op.amount;
  if (op.max !== undefined) result = Math.min(result, op.max);
  if (op.min !== undefined) result = Math.max(result, op.min);
  const delta = result - current;
  return op.amount >= 0
    ? Math.min(op.amount, Math.max(0, delta))
    : Math.max(op.amount, Math.min(0, delta));
}

/** The amount a layer-4 effect applies to `current` Might: its snapshot, if it has one. */
function amountOf(effect: ContinuousEffect, current: number): number {
  if (effect.op.kind !== "modifyMight") return 0;
  if (effect.snapshot !== undefined) return effect.snapshot;
  return limitedAmount(effect.op, current);
}

function printedMight(state: GameState, defs: CardDefinitionMap, id: CardInstanceId): number {
  const instance = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!instance) throw new InternalEngineError(`resolveMight: unknown card ${id}`);
  const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
  if (!def) {
    throw new InternalEngineError(`resolveMight: no definition ${instance.defId} for ${id}`);
  }
  return def.might ?? 0;
}

/**
 * Every continuous effect in play: the stored ones (`GameState.effects`), then
 * what each provider derives, in provider order. Pure.
 */
export function allEffects(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  filter?: EffectOpFilter,
): ContinuousEffect[] {
  const plain = readable(state);
  // #1453: um rascunho já escrito vira um snapshot novo a cada leitura, quase sempre igual ao
  // anterior (os dry runs de `legalIntents` leem os efeitos várias vezes entre duas escritas).
  // Só vale sobre uma base imutável: o snapshot divide com ela o que não foi escrito.
  const base =
    plain === state || isReadOnly(plain)
      ? undefined
      : (original(state as Draft<GameState>) as GameState | undefined);
  if (base !== undefined && isReadOnly(base)) {
    return draftEffects(base, plain, defs, providers, filter);
  }
  // #599: o resultado depende só do estado, das defs e dos providers. Um estado congelado
  // (saída de `produce`) nunca muda, então vale guardar o cálculo por identidade: sem isso,
  // cada leitura de Might/keyword de cada unidade refaz todos os passivos do jogo.
  if (!isReadOnly(plain)) return computeEffects(plain, defs, providers, filter);
  const entry = effectsEntry(plain, defs, providers);
  if (filter === undefined) {
    if (entry.all === undefined) {
      entry.all = Object.freeze(computeEffects(plain, defs, providers)) as ContinuousEffect[];
    }
    return entry.all;
  }
  let byFilter = entry.byFilter;
  if (byFilter === undefined) entry.byFilter = byFilter = new WeakMap();
  let cached = byFilter.get(filter);
  if (cached === undefined) {
    cached = Object.freeze(computeEffects(plain, defs, providers, filter)) as ContinuousEffect[];
    byFilter.set(filter, cached);
  }
  return cached;
}

function computeEffects(
  plain: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  filter?: EffectOpFilter,
): ContinuousEffect[] {
  const stored =
    filter === undefined
      ? plain.effects
      : plain.effects.filter((effect) => filter.accepts(effect.op.kind));
  const provided = providers.flatMap((provide) => provide(plain, defs, filter));
  const accepted =
    filter === undefined ? provided : provided.filter((effect) => filter.accepts(effect.op.kind));
  return [...stored, ...accepted];
}

interface DraftEffects {
  readonly state: GameState;
  readonly filter: EffectOpFilter | undefined;
  readonly effects: readonly ContinuousEffect[];
}

/** Quantos cálculos sobre rascunhos de um mesmo estado base ficam guardados. */
const DRAFT_CACHE_SIZE = 4;

/**
 * `computeEffects` de um rascunho: reaproveita um cálculo anterior só quando o snapshot é
 * estruturalmente igual ao daquele (valores e ordem das chaves). Os providers são puros, então
 * o resultado é o mesmo de calcular de novo (#1453).
 */
function draftEffects(
  base: GameState,
  plain: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
  filter: EffectOpFilter | undefined,
): ContinuousEffect[] {
  const entries = (effectsEntry(base, defs, providers).drafts ??= []);
  const hit = entries.find((draft) => draft.filter === filter && sameValue(draft.state, plain));
  if (hit !== undefined) return hit.effects.slice();
  const effects = computeEffects(plain, defs, providers, filter);
  // O mais recente primeiro.
  entries.unshift({ state: plain, filter, effects });
  if (entries.length > DRAFT_CACHE_SIZE) entries.pop();
  return effects.slice();
}

/** Igualdade estrutural de dados do estado; referências compartilhadas param a descida. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  const others = Object.keys(b);
  if (keys.length !== others.length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    if (others[i] !== key) return false;
    if (!sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false;
    }
  }
  return true;
}

interface EffectsCacheEntry {
  all?: ContinuousEffect[];
  byFilter?: WeakMap<EffectOpFilter, ContinuousEffect[]>;
  /** Cálculos sobre rascunhos desse estado (#1453). */
  drafts?: DraftEffects[];
}

/** `allEffects` por estado congelado, defs, lista de providers e filtro (identidade). */
const effectsCache = new WeakMap<
  GameState,
  WeakMap<CardDefinitionMap, WeakMap<readonly EffectProvider[], EffectsCacheEntry>>
>();

/** A entrada de `effectsCache` de um estado imutável, criada na primeira leitura. */
function effectsEntry(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): EffectsCacheEntry {
  let byDefs = effectsCache.get(state);
  if (byDefs === undefined) effectsCache.set(state, (byDefs = new WeakMap()));
  let byProviders = byDefs.get(defs);
  if (byProviders === undefined) byDefs.set(defs, (byProviders = new WeakMap()));
  let entry = byProviders.get(providers);
  if (entry === undefined) byProviders.set(providers, (entry = {}));
  return entry;
}

/**
 * The stored and provided effects on `id`, checked against their layer. Shared
 * with `keywords.ts`, which reads layer 3.
 */
export function collectEffects(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[],
): ContinuousEffect[] {
  return effectsOn(allEffects(state, defs, providers), id);
}

/**
 * The effects of `all` (`allEffects` of one state) on `id`, checked against
 * their layer. A caller that reads many objects of one state computes `all`
 * once instead of once per object.
 */
export function effectsOn(
  all: readonly ContinuousEffect[],
  id: CardInstanceId,
): ContinuousEffect[] {
  const on = all.filter((effect) => effect.target === id);
  for (const effect of on) {
    if (effect.layer !== layerOf(effect.op)) {
      throw new InternalEngineError(
        `Effect ${effect.id}: ${effect.op.kind} belongs to layer ${layerOf(effect.op)}, not ${effect.layer}`,
      );
    }
  }
  return on;
}

/**
 * The printed, Base and Effective Might of `id` (143.2.a), through the layers
 * of 479. Pure: it reads the state and changes nothing.
 */
export function resolveMight(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  all?: readonly ContinuousEffect[],
): ResolvedMight {
  const printed = printedMight(state, defs, id);
  const effects = (
    all === undefined
      ? effectsOn(allEffects(state, defs, providers, MIGHT_EFFECTS), id)
      : effectsOn(all, id)
  ).sort(byTimestamp);
  const inLayer = (layer: EffectLayer) => effects.filter((effect) => effect.layer === layer);

  // Layer 1 (Copy, 479.1): no op yet. Layer 3 (479.3) is keywords (`keywords.ts`).
  // Layer 2 (479.2): the latest Base Might set wins.
  let base = printed;
  for (const effect of inLayer(2)) {
    if (effect.op.kind === "setBaseMight") base = effect.op.value;
    else if (effect.op.kind === "unitGear") base = effect.op.might;
  }

  // Layer 4 (479.4): increases first, then reductions (479.4.e), by timestamp.
  const arithmetic = inLayer(4);
  const isIncrease = (effect: ContinuousEffect) =>
    effect.op.kind === "modifyMight" && effect.op.amount >= 0;
  let effective = base;
  for (const effect of [
    ...arithmetic.filter(isIncrease),
    ...arithmetic.filter((e) => !isIncrease(e)),
  ]) {
    effective += amountOf(effect, effective);
  }
  return { printed, base, effective };
}

/** A unit's Might: its real Effective Might, which may be negative (143.2.a.1, 143.2.c.1). */
export function getMight(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  all?: readonly ContinuousEffect[],
): number {
  return resolveMight(state, defs, id, providers, all).effective;
}

/** 143.2.c: the Might spells, abilities and Combat read: a negative Might counts as 0. */
export function mightForReference(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  all?: readonly ContinuousEffect[],
): number {
  return Math.max(0, getMight(state, defs, id, providers, all));
}

/** A continuous effect to add: `addEffect` gives it its id, timestamp, layer and snapshot. */
export interface NewContinuousEffect {
  readonly sourceId: CardInstanceId;
  readonly target: CardInstanceId | Seat;
  readonly op: ContinuousEffectOp;
  /** A stored effect ends by itself; `whileActive` is only for passives, which are never stored. */
  readonly duration: Exclude<ContinuousEffect["duration"], "whileActive">;
  /** "You" for `untilYourNextTurn`; the source's controller by default. */
  readonly controller?: Seat;
  /** 391.4: applies only while this card resolves (a consumed `once` Delayed Passive). */
  readonly onlyFor?: CardInstanceId;
}

/**
 * The turn in whose Ending Special Cleanup (317.2.c) a duration of turns
 * ends: this one for "this turn", the next one (of any player) for "until
 * the end of next turn", and `controller`'s next one for "until your next
 * turn" (the turn queue, Additional Turns included, 734–738; recalculated
 * when an Additional Turn enters the queue). Undefined for a duration that
 * does not end at a turn's end.
 */
export function turnWindowEnd(
  state: GameState,
  duration: ContinuousEffect["duration"],
  controller: Seat,
): number | undefined {
  const { number } = state.turn;
  switch (duration) {
    case "thisTurn":
      return number;
    case "untilEndOfNextTurn":
      return number + 1;
    case "untilYourNextTurn":
      // The controller's next turn in the queue: Additional Turns first (738).
      return untilYourNextTurnEnd(state.turn, controller);
    case "untilYourNextEndingPhase":
      // "Until your next Ending Phase": this turn's if it is the controller's,
      // otherwise the controller's next turn in the queue (734–738).
      return state.turn.turnPlayer === controller
        ? number
        : untilYourNextTurnEnd(state.turn, controller);
    default:
      return undefined;
  }
}

/**
 * Whether the source of a "while on the board" effect is on the board: a
 * permanent in a Base or at a battlefield, a legend in its Legend Zone or a
 * battlefield in play (107).
 */
export function sourceOnBoard(state: GameState, id: CardInstanceId): boolean {
  return (
    Object.values(state.players).some(
      (player) => player.base.includes(id) || player.legendZone.includes(id),
    ) ||
    state.battlefields.some((bf) => bf.card === id || bf.units.includes(id) || bf.gear.includes(id))
  );
}

/**
 * Whether this turn's Ending Special Cleanup already ran (317.2.c, step 3d):
 * the turn is in its Expiration Step, so "this turn" is over (359.3.e.16).
 */
export function thisTurnEnded(state: GameState): boolean {
  return state.turn.phase === "ending" && state.turn.step === "expiration";
}

/**
 * Store a continuous effect created by a spell or an ability (not a passive:
 * those come from `effectProviders`). It gets the next timestamp (482); a
 * limited `modifyMight` gets its amount fixed now, against the unit's current
 * Might (479.4.b). Marks a Cleanup, since the change may make damage lethal
 * (142.4.b). Returns the stored effect.
 */
export function addEffect(
  draft: Draft<GameState>,
  defs: CardDefinitionMap,
  input: NewContinuousEffect,
  providers: readonly EffectProvider[] = [],
): ContinuousEffect {
  const state = draft as GameState;
  if (!isSeat(input.target) && !Object.hasOwn(state.cards, input.target)) {
    throw new InternalEngineError(`addEffect: unknown target ${input.target}`);
  }
  const timestamp = state.nextTimestamp;
  const { op } = input;
  const limited = op.kind === "modifyMight" && (op.min !== undefined || op.max !== undefined);
  const snapshot =
    limited && !isSeat(input.target)
      ? limitedAmount(op, getMight(state, defs, input.target, providers))
      : undefined;
  const controller =
    input.controller ?? state.cards[input.sourceId]?.controller ?? state.turn.turnPlayer;
  const endsAfterTurn =
    input.duration === "thisTurn" ? undefined : turnWindowEnd(state, input.duration, controller);
  const effect: ContinuousEffect = {
    id: `effect:${timestamp}`,
    timestamp,
    sourceId: input.sourceId,
    target: input.target,
    layer: layerOf(op),
    op,
    duration: input.duration,
    ...(snapshot === undefined ? {} : { snapshot }),
    ...(endsAfterTurn === undefined ? {} : { endsAfterTurn }),
    ...(input.duration === "untilYourNextTurn" || input.duration === "untilYourNextEndingPhase"
      ? { controller }
      : {}),
    ...(input.onlyFor === undefined ? {} : { onlyFor: input.onlyFor }),
  };
  draft.effects.push(castDraft(effect));
  draft.nextTimestamp = timestamp + 1;
  markCleanup(draft, "effectsChanged");
  return effect;
}

/**
 * 191: temporary control effects that ended give their cards back. An effect that
 * is on top of its card (its card is still controlled by the one it gave it to)
 * gives it to `restoreTo`. One that is not (a later change took the card, and that
 * one is still going) hands its `restoreTo` to the next effect above it, so that
 * one gives the card back to the right player when it ends. A card that left the
 * board is not given back (a new object, 124).
 */
function restoreControl(
  draft: Draft<GameState>,
  ended: readonly ContinuousEffect[],
  events?: GameEvent[],
): void {
  // The latest effect first, so a stack of them unwinds in the reverse order.
  for (const effect of [...ended].sort((a, b) => b.timestamp - a.timestamp)) {
    const op = effect.op;
    if (op.kind !== "control" || isSeat(effect.target)) continue;
    const id = effect.target;
    if (!Object.hasOwn(draft.cards, id) || !sourceOnBoard(draft as GameState, id)) continue;
    if (draft.cards[id]!.controller === op.seat) {
      changeController(draft, id, op.restoreTo, events);
      continue;
    }
    const above = draft.effects
      .filter((other) => other.target === id && other.op.kind === "control")
      .filter((other) => other.timestamp > effect.timestamp)
      .sort((a, b) => a.timestamp - b.timestamp)[0];
    if (above?.op.kind === "control") above.op = { ...above.op, restoreTo: op.restoreTo };
  }
}

/** Remove the stored effects `ends` picks; returns whether any went. */
function expireWhere(
  draft: Draft<GameState>,
  ends: (effect: ContinuousEffect) => boolean,
  events?: GameEvent[],
): boolean {
  const gone = draft.effects.filter(ends) as ContinuousEffect[];
  if (gone.length === 0) return false;
  draft.effects = draft.effects.filter((effect) => !ends(effect));
  restoreCopiedTraits(draft, gone);
  restoreControl(draft, gone, events);
  return true;
}

/** Remove the stored effects with `duration`; returns whether any went. */
function expire(
  draft: Draft<GameState>,
  duration: ContinuousEffect["duration"],
  events?: GameEvent[],
): boolean {
  return expireWhere(draft, (effect) => effect.duration === duration, events);
}

/**
 * 317.2.c: every "this turn" effect expires (Ending Special Cleanup), and so
 * does every effect whose span of turns ends with this one ("until the end of
 * next turn", "until your next turn": `endsAfterTurn`).
 */
export function expireThisTurnEffects(draft: Draft<GameState>, events?: GameEvent[]): boolean {
  const changed = expire(draft, "thisTurn", events);
  const turn = draft.turn.number;
  const spans = expireWhere(
    draft,
    (effect) => effect.endsAfterTurn !== undefined && effect.endsAfterTurn <= turn,
    events,
  );
  return changed || spans;
}

/**
 * 468.7.c: every "this combat" effect expires at the end of the Combat. For
 * the Resolution Step to call; returns whether any effect went. If one did, a
 * Cleanup is marked: damage stays after the Combat, so a lower Might may make
 * it lethal (142.4.b).
 */
export function expireThisCombatEffects(draft: Draft<GameState>, events?: GameEvent[]): boolean {
  const changed = expire(draft, "thisCombat", events);
  if (changed) markCleanup(draft, "effectsChanged");
  return changed;
}

/**
 * Remove the stored effects whose target is no longer on the board: it left
 * and became a new object (124), which the effect does not follow. A
 * `whileSourceOnBoard` effect also goes when its source left the board.
 * A granted keyword on a card that is still in the game off the board (a
 * spell in the Trash given [Flow] this turn) stays until its duration ends.
 * Returns whether any went.
 */
export function removeEffectsOffBoard(
  draft: Draft<GameState>,
  onBoard: (id: CardInstanceId) => boolean,
  events?: GameEvent[],
): boolean {
  // A player never leaves, so an effect on a player stays.
  const state = draft as GameState;
  const kept = draft.effects.filter(
    (effect) =>
      (isSeat(effect.target) ||
        onBoard(effect.target as CardInstanceId) ||
        ((effect.op.kind === "grantKeyword" || effect.op.kind === "borrowedLegend") &&
          Object.hasOwn(state.cards, effect.target))) &&
      (effect.duration !== "whileSourceOnBoard" || sourceOnBoard(state, effect.sourceId)) &&
      attachedEffectAlive(state, effect) &&
      (effect.onlyFor === undefined ||
        state.chain.items.some((item) => item.kind === "card" && item.sourceId === effect.onlyFor)),
  );
  if (kept.length === draft.effects.length) return false;
  const gone = draft.effects.filter((effect) => !kept.includes(effect)) as ContinuousEffect[];
  draft.effects = kept;
  restoreCopiedTraits(draft, gone);
  restoreControl(draft, gone, events);
  return true;
}
