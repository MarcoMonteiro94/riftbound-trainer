/**
 * Deal, Heal and Kill (418, 419, 429).
 *
 * - `dealDamage` marks damage on units (418), each hit through
 *   `perform(dealDamage)` so replacement effects (Prevent, Bonus Damage,
 *   Phase 3) can change it. Only a final amount of 1 or more is marked
 *   (418.1.e.1): damage fully prevented counts as not dealt (438.4). Each
 *   marked hit records the responsible player (142.3.b) and the last damage
 *   (`lastDamage`) for the kill attribution of 429.5.c.
 * - `healUnits` removes all damage from units (419).
 * - `killUnits` kills units by instruction (429.1) or for lethal damage
 *   (429.2, from the Cleanup), each through `perform(kill)`. Right before the
 *   unit leaves the board the death hooks run, with the unit still there
 *   (429.1.a.1.b: Deathknell). They are data passed with the call
 *   (`KillOptions.onDeath`, else `EngineRules.onDeath`, else `ON_DEATH_HOOKS`,
 *   empty), never a module registry (#47). A kill moves the unit from the board
 *   to its owner's Trash; it is not a Move (429.3) and the unit becomes a new
 *   object (124).
 *
 * The executors (`markDamage`, `executeKill`, `executeRecall`) are what
 * `perform` runs once no replacement applies; nothing else calls them.
 *
 * These functions do not mark a Cleanup: the action that deals or kills does
 * (a resolving Chain Item already marks one when it leaves the chain, 319.5),
 * and the Cleanup itself kills through `killUnits`.
 *
 * Simultaneity (418.1.c): the hits of one `dealDamage` call run one after the
 * other through `perform`, but no Cleanup runs between them, so every unit
 * dealt lethal damage by one call dies in the same Cleanup. A replacement on
 * a later hit sees the earlier hits already marked; no Phase 2 interceptor
 * depends on that, and Phase 3 can check all hits before marking if one does.
 * Likewise the death hooks of a Cleanup's lethal kills run one unit at a
 * time: Deathknell (`dsl/keyword-triggers.ts`) reads only the dying unit, so
 * it does not need them together.
 */

import { castDraft, current, isDraft, type Draft } from "immer";
import type { EngineRules } from "./chain";
import type { EventGroupEntry } from "./replacement";
import { InternalEngineError } from "./errors";
import { matchesFilter } from "./dsl/evaluate";
import { currentCardOf } from "./dsl/passives";
import { allEffects, type EffectProvider } from "./layers";
import { BONUS_DAMAGE_EFFECTS } from "./effect-filters";
import {
  hasScriptReplacement,
  orderSimultaneousDeaths,
  perform,
  type ExecutedEvent,
  type PerformContext,
} from "./replacement";
import { hasRestriction } from "./restrictions";
import type {
  BoardPlace,
  CardDefinitionMap,
  ContinuousEffect,
  CardInstanceId,
  DamageInfo,
  GameEvent,
  GameState,
  KillCause,
  Seat,
} from "./types";
import { locateCard, moveAttachmentsWith, moveCard } from "./zones";
import { trashZoneFor } from "./trash";

/* ---------------------------------------------------------------- */
/*  Deal                                                            */
/* ---------------------------------------------------------------- */

/** Damage to one unit. */
export interface DamageHit {
  readonly unit: CardInstanceId;
  readonly amount: number;
  /**
   * Where this hit comes from, when it differs from hit to hit (Combat: the
   * damage to the Attackers has the Defenders as its sources and vice versa,
   * 418.6.c.1). Absent: the options' `source` and `responsible`.
   */
  readonly from?: DamageOrigin;
}

/** The sources of one hit and the player responsible for it (418.6, 142.3.a). */
export interface DamageOrigin {
  /** Every object dealing the hit (418.6: one or more), in a fixed order; not empty. */
  readonly sources: readonly CardInstanceId[];
  readonly responsible: Seat;
}

export interface DealDamageOptions {
  /** The object dealing it (418.6.a); null when none applies. Ignored by hits with `from`. */
  readonly source: CardInstanceId | null;
  /**
   * The player responsible for the Deal, who marks the damage (142.3.a,
   * 418.6.b.4). Ignored by hits with `from`.
   */
  readonly responsible: Seat;
  /** Combat damage (418.6.c). Default false. */
  readonly combat?: boolean;
  /** The rules of this call: the replacement kinds the Deal goes through. */
  readonly rules: EngineRules;
  /** The card definitions, to read passive restrictions ("can't be dealt damage"). */
  readonly defs?: CardDefinitionMap;
  /** The kind of source that deals it, when an effect or a spell does. */
  readonly sourceType?: "spell" | "ability";
}

/**
 * Deal damage to units, all as one action (418.1.b–c). Hits on the same unit
 * add up into one instance (418.8). A hit of 0 or less deals nothing and is
 * not performed (418.1.e). A hit with `from` has its own sources and
 * responsible player (Combat, 418.6.c.1): the first source is the event's
 * `source` and all of them its `sources`. Throws `InternalEngineError` for a
 * non-integer amount, a target that is not a unit on the board, a `from`
 * without sources or two hits on one unit from different origins. Returns the
 * hits that were actually marked, after replacements.
 */
export function dealDamage(
  draft: Draft<GameState>,
  hits: readonly DamageHit[],
  options: DealDamageOptions,
  events?: GameEvent[],
): DamageHit[] {
  const merged = new Map<CardInstanceId, { amount: number; from: DamageOrigin | undefined }>();
  for (const { unit, amount, from } of hits) {
    if (!Number.isInteger(amount)) {
      throw new InternalEngineError(`dealDamage: amount ${amount} for ${unit} is not an integer`);
    }
    assertOnBoard(draft, unit, "dealDamage");
    if (from !== undefined && from.sources.length === 0) {
      throw new InternalEngineError(`dealDamage: the hit on ${unit} has no source`);
    }
    // 418.1.e: an invalid hit is not dealt; it does not reduce another one.
    if (amount < 1) continue;
    const existing = merged.get(unit);
    if (existing === undefined) {
      merged.set(unit, { amount, from });
      continue;
    }
    if (!sameOrigin(existing.from, from)) {
      throw new InternalEngineError(`dealDamage: hits on ${unit} from different origins`);
    }
    existing.amount += amount;
  }
  const ctx: PerformContext = { rules: options.rules, events };
  const marked: DamageHit[] = [];
  for (const [unit, { amount, from }] of merged) {
    if (
      options.defs !== undefined &&
      hasRestriction(
        draft as GameState,
        options.defs,
        unit,
        "dealDamage",
        options.rules.effectProviders,
      )
    ) {
      continue;
    }
    const executed = perform(
      draft,
      {
        kind: "dealDamage",
        target: unit,
        amount,
        ...(from === undefined
          ? { source: options.source, responsible: options.responsible }
          : {
              source: from.sources[0]!,
              sources: [...from.sources],
              responsible: from.responsible,
            }),
        combat: options.combat ?? false,
        ...(options.sourceType === undefined ? {} : { sourceType: options.sourceType }),
      },
      ctx,
    );
    marked.push(...markedHits(executed));
  }
  return marked;
}

function sameOrigin(a: DamageOrigin | undefined, b: DamageOrigin | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.responsible === b.responsible &&
    a.sources.length === b.sources.length &&
    a.sources.every((source, index) => b.sources[index] === source)
  );
}

function markedHits(executed: readonly ExecutedEvent[]): DamageHit[] {
  return executed.flatMap(({ event, cards }) =>
    event.kind === "dealDamage" && cards.length > 0
      ? [{ unit: event.target, amount: event.amount }]
      : [],
  );
}

/**
 * Executor of a performed `dealDamage`: mark `amount` on `target` if it is
 * 1 or more and the target is still a unit on the board. Returns `[target]`
 * when marked, `[]` otherwise.
 */
export function markDamage(
  draft: Draft<GameState>,
  target: CardInstanceId,
  amount: number,
  info: DamageInfo,
  events?: GameEvent[],
): CardInstanceId[] {
  // 418.1.e.1, 438.4: only valid damage (an integer of 1 or more) is dealt.
  if (!Number.isInteger(amount) || amount < 1 || !isOnBoard(draft, target)) return [];
  const unit = draft.cards[target]!;
  unit.damage += amount;
  unit.damageBy[info.responsible] = (unit.damageBy[info.responsible] ?? 0) + amount;
  unit.lastDamage = castDraft({ ...info, ...(info.sources ? { sources: [...info.sources] } : {}) });
  events?.push({ kind: "damageDealt", target, amount, ...info });
  return [target];
}

/**
 * 712–715: the Bonus Damage `seat`'s spells and abilities add to a Deal now. The
 * instances are summed and applied once (714); a negative total gives none
 * (714.2). The caller adds it to a Deal that deals damage (715.4), to each
 * target on its own (715.2), before the damage reaches `dealDamage`, so that
 * Prevent counts it (715.4.a).
 */
export function bonusDamageOf(
  state: GameState,
  defs: CardDefinitionMap,
  seat: Seat,
  providers: readonly EffectProvider[],
): number {
  const resolving = resolvingSource(state);
  const card = currentCardOf(state);
  const total = allEffects(state, defs, providers, BONUS_DAMAGE_EFFECTS)
    .filter(
      (effect) =>
        effect.target === seat &&
        effect.op.kind === "bonusDamage" &&
        (effect.onlyFor === undefined || effect.onlyFor === resolving) &&
        matchesOnlyCards(state, defs, effect, card, seat, providers) &&
        (!effect.op.sourceKind || matchesSourceKind(state, defs, effect.op.sourceKind, seat)),
    )
    .reduce((sum, effect) => sum + (effect.op.kind === "bonusDamage" ? effect.op.amount : 0), 0);
  return Math.max(0, total);
}

/** Whether the resolving chain item is an ability of the affected player's gear. */
function matchesSourceKind(
  state: GameState,
  defs: CardDefinitionMap,
  sourceKind: "gearAbility",
  seat: Seat,
): boolean {
  if (sourceKind !== "gearAbility") return true;
  const resolving = state.chain.resolvingItem;
  if (resolving === undefined) return false;
  const item = state.chain.items.find((candidate) => candidate.id === resolving);
  if (item?.kind !== "ability" || item.controller !== seat) return false;
  // A token can cease to exist as its Deathknell trigger resolves: its
  // definition still comes from the chain item's payload.
  const card = item.sourceId === undefined ? undefined : state.cards[item.sourceId];
  const defId = card?.defId ?? (item.payload as { defId?: unknown }).defId;
  return typeof defId === "string" && defs[defId]?.type === "gear";
}

/** The card of the Chain Item resolving now, for effects scoped to it (`onlyFor`). */
function resolvingSource(state: GameState): CardInstanceId | undefined {
  const id = state.chain.resolvingItem;
  if (id === undefined) return undefined;
  return state.chain.items.find((candidate) => candidate.id === id)?.sourceId;
}

/**
 * 712–715: the Bonus Damage granted to `unit` itself ("spells and abilities affecting units
 * here each deal 1 Bonus Damage", Void Gate): the `bonusDamage` effects that target the unit,
 * whoever the Deal belongs to. It is summed with the player's (714) by the caller.
 */
export function bonusDamageOnUnit(
  state: GameState,
  defs: CardDefinitionMap,
  unit: CardInstanceId,
  providers: readonly EffectProvider[],
): number {
  const resolving = resolvingSource(state);
  const card = currentCardOf(state);
  const controller = state.cards[unit]?.controller ?? state.turn.turnPlayer;
  return allEffects(state, defs, providers, BONUS_DAMAGE_EFFECTS)
    .filter(
      (effect) =>
        effect.target === unit &&
        effect.op.kind === "bonusDamage" &&
        (effect.onlyFor === undefined || effect.onlyFor === resolving) &&
        matchesOnlyCards(state, defs, effect, card, controller, providers),
    )
    .reduce((sum, effect) => sum + (effect.op.kind === "bonusDamage" ? effect.op.amount : 0), 0);
}

/** 391.4: a `once` Delayed Passive's `window.filter` narrows the card it applies to. */
function matchesOnlyCards(
  state: GameState,
  defs: CardDefinitionMap,
  effect: ContinuousEffect,
  card: CardInstanceId | undefined,
  controller: Seat,
  providers: readonly EffectProvider[],
): boolean {
  if (effect.onlyCards === undefined) return true;
  if (card === undefined) return false;
  return matchesFilter(
    state,
    card,
    effect.onlyCards,
    {
      defs,
      rules: { effectProviders: providers },
      source: effect.sourceId,
      controller,
      bindings: {},
    },
    { anyZone: true },
  );
}

/* ---------------------------------------------------------------- */
/*  Heal                                                            */
/* ---------------------------------------------------------------- */

/**
 * Heal units: remove all their damage (419), with the responsibility and the
 * last-damage record. All at once (419.2); one `unitsHealed` event with the
 * units that had damage. Returns them.
 */
export interface HealContext {
  readonly defs: CardDefinitionMap;
  readonly rules: Pick<EngineRules, "effectProviders">;
}

export function healUnits(
  draft: Draft<GameState>,
  ids: readonly CardInstanceId[],
  events?: GameEvent[],
  context?: HealContext,
): CardInstanceId[] {
  const healed: CardInstanceId[] = [];
  for (const id of ids) {
    const unit = Object.hasOwn(draft.cards, id) ? draft.cards[id] : undefined;
    if (!unit) throw new InternalEngineError(`healUnits: unknown card ${id}`);
    if (
      context !== undefined &&
      hasRestriction(draft as GameState, context.defs, id, "heal", context.rules.effectProviders)
    ) {
      continue;
    }
    const clean =
      unit.damage === 0 && unit.lastDamage === null && Object.keys(unit.damageBy).length === 0;
    if (clean) continue;
    unit.damage = 0;
    unit.damageBy = {};
    unit.lastDamage = null;
    healed.push(id);
  }
  if (healed.length > 0) events?.push({ kind: "unitsHealed", units: healed });
  return healed;
}

/* ---------------------------------------------------------------- */
/*  Kill                                                            */
/* ---------------------------------------------------------------- */

/** A unit about to die: what a death hook sees (429.1.a.1.b). */
export interface Death {
  readonly unit: CardInstanceId;
  readonly cause: KillCause;
  readonly attributedTo: CardInstanceId | null;
  /**
   * Every object the kill is attributed to when there is more than one
   * (429.5: one or more; 429.5.c.2: the sources of the Combat Damage);
   * `attributedTo` is the first. Absent for a single attribution.
   */
  readonly attributedToAll?: readonly CardInstanceId[];
  readonly attributedBy?: Seat;
  readonly attributedSourceType?: "spell" | "ability";
}

/** What a death hook knows besides the unit: the rules and, when given, the definitions. */
export interface DeathContext {
  readonly rules: EngineRules;
  /** Absent when the caller of `killUnits` passed none: a hook that needs them does nothing. */
  readonly defs?: CardDefinitionMap;
}

/**
 * Runs right before a dying unit leaves the board, with the unit still there,
 * so a "when this dies" ability can read it (429.1.a.1.b). Must not move it.
 */
export type DeathHook = (
  draft: Draft<GameState>,
  death: Death,
  events: GameEvent[] | undefined,
  ctx: DeathContext,
) => void;

/**
 * The death hooks when neither the call nor the rules give any: none.
 * Deathknell comes in through `EngineRules.onDeath` (`rules.ts`).
 */
export const ON_DEATH_HOOKS: readonly DeathHook[] = Object.freeze([]);

export interface KillOptions {
  readonly cause: KillCause;
  /** The spell or ability that kills (429.5), or the source of the lethal damage. */
  readonly attributedTo: CardInstanceId | null;
  /** All the objects the kill is attributed to, when more than one (429.5.c.2). */
  readonly attributedToAll?: readonly CardInstanceId[];
  readonly attributedBy?: Seat;
  readonly attributedSourceType?: "spell" | "ability";
  /**
   * The hooks to run before each unit leaves the board. Default
   * `rules.onDeath`, else `ON_DEATH_HOOKS`.
   */
  readonly onDeath?: readonly DeathHook[];
  /** The rules of this call: the replacement kinds each kill goes through. */
  readonly rules: EngineRules;
  /**
   * The card definitions, for the hooks that read the dying unit (Deathknell
   * reads its keywords). Without them those hooks do nothing.
   */
  readonly defs?: CardDefinitionMap;
  /** #1414: the cards dying together, named before the first dies. */
  readonly group?: readonly EventGroupEntry[];
}

/**
 * Kill units (429): each through `perform(kill)`, in the given order. Throws
 * `InternalEngineError` for a card that is not on the board. A unit that
 * leaves the board while an earlier one is killed (a replacement, a death
 * hook) is skipped. Returns what actually happened: a `kill` with the unit's
 * new Trash id, or whatever replaced it; an entry with no `cards` changed
 * nothing.
 */
export function killUnits(
  draft: Draft<GameState>,
  ids: readonly CardInstanceId[],
  options: KillOptions,
  events?: GameEvent[],
): ExecutedEvent[] {
  for (const id of ids) assertOnBoard(draft, id, "killUnits");
  const group =
    options.group ??
    ids.flatMap((id) => {
      const card = draft.cards[id];
      const name = card === undefined ? undefined : options.defs?.[card.defId]?.name;
      return card === undefined || name === undefined
        ? []
        : [{ id, name, controller: card.controller }];
    });
  const ctx: PerformContext = {
    rules: options.rules,
    events,
    onDeath: options.onDeath ?? options.rules.onDeath ?? ON_DEATH_HOOKS,
    ...(options.defs === undefined ? {} : { defs: options.defs }),
    ...(group.length === 0 ? {} : { group }),
  };
  const executed: ExecutedEvent[] = [];
  for (const unit of orderSimultaneousDeaths(draft, [...new Set(ids)], ctx, options.cause)) {
    if (!isOnBoard(draft, unit)) continue;
    executed.push(
      ...perform(
        draft,
        {
          kind: "kill",
          unit,
          cause: options.cause,
          attributedTo: options.attributedTo,
          ...(options.attributedToAll ? { attributedToAll: [...options.attributedToAll] } : {}),
          ...(options.attributedBy === undefined ? {} : { attributedBy: options.attributedBy }),
          ...(options.attributedSourceType === undefined
            ? {}
            : { attributedSourceType: options.attributedSourceType }),
        },
        ctx,
      ),
    );
  }
  return executed;
}

/**
 * Executor of a performed `kill`: run the death hooks with the unit still on
 * the board, then put it in its owner's Trash. Nothing happens if the unit
 * already left the board. Returns `[trashId]`, or `[]`.
 */
export function executeKill(
  draft: Draft<GameState>,
  death: Death,
  events: GameEvent[] | undefined,
  ctx: DeathContext,
  onDeath: readonly DeathHook[] = ctx.rules.onDeath ?? ON_DEATH_HOOKS,
): CardInstanceId[] {
  if (!isOnBoard(draft, death.unit)) return [];
  // "A unit has died this turn" reads the controller the unit had when it died.
  const victimController = draft.cards[death.unit]!.controller;
  draft.unitDeathsThisTurn[victimController] += 1;
  // "A friendly unit died during your Beginning Phase this turn": only the Turn
  // Player's Beginning Phase counts as theirs.
  if (draft.turn.phase === "beginning" && draft.turn.turnPlayer === victimController) {
    draft.unitDeathsDuringBeginningThisTurn[victimController] += 1;
  }
  for (const hook of onDeath) hook(draft, death, events, ctx);
  if (!isOnBoard(draft, death.unit)) {
    throw new InternalEngineError(`executeKill: a death hook moved ${death.unit}`);
  }
  const owner = draft.cards[death.unit]!.owner;
  const lookBack = tokenLookBack(draft, death.unit);
  // The event goes out on arrival, before a token ceases to exist there (186.1).
  const zone =
    ctx.defs === undefined
      ? "trash"
      : trashZoneFor(draft as GameState, ctx.defs, ctx.rules.effectProviders, owner);
  let destination: "trash" | "banishment" = zone;
  if (hasScriptReplacement(draft as GameState, ctx.defs, "wouldGoToTrash")) {
    const executed = perform(
      draft,
      { kind: "wouldGoToTrash", card: death.unit, owner, to: zone },
      {
        rules: ctx.rules,
        ...(ctx.defs === undefined ? {} : { defs: ctx.defs }),
        ...(events === undefined ? {} : { events }),
      },
    );
    const final = [...executed]
      .reverse()
      .find((done) => done.event.kind === "wouldGoToTrash")?.event;
    if (final?.kind !== "wouldGoToTrash" || !isOnBoard(draft as GameState, death.unit)) {
      return [];
    }
    destination = final.to;
  }
  const trashId = moveCard(
    draft,
    death.unit,
    { zone: destination, seat: owner },
    {
      ...(events ? { events } : {}),
      onArrival: (id) =>
        events?.push({ kind: "unitKilled", owner, trashId: id, ...death, ...lookBack }),
    },
  );
  // 124: the card is a new object in the Trash. Triggers queued by the death hook
  // (Deathknell) follow it, so `self` in their effect reads the card there.
  for (const trigger of draft.pendingTriggers) {
    if (trigger.sourceId !== death.unit) continue;
    trigger.sourceId = trashId;
  }
  return [trashId];
}

/**
 * What a dying token was on the board (`unitKilled.lookBack`): it does not
 * outlive its death, so a state from before the resolution may not hold it
 * at all. Nothing for a card, which keeps existing in the Trash.
 */
function tokenLookBack(
  draft: Draft<GameState>,
  unit: CardInstanceId,
): {
  readonly lookBack: NonNullable<Extract<GameEvent, { kind: "unitKilled" }>["lookBack"]>;
} | null {
  const instance = draft.cards[unit]!;
  const where = locateCard(draft as GameState, unit);
  if (!instance.token || where === null) return null;
  let place: BoardPlace;
  if (where.zone === "base") place = { zone: "base", seat: where.seat };
  else if (where.zone === "battlefield") {
    place = { zone: "battlefield", battlefield: where.battlefield, slot: where.slot };
  } else return null;
  return { lookBack: { card: isDraft(instance) ? current(instance) : instance, where: place } };
}

/**
 * Executor of a performed `recall` (459.1): put a permanent on the board in
 * its controller's Base. Not a Move; it keeps its damage (460). Nothing
 * happens if it is off the board or already there.
 */
export function executeRecall(
  draft: Draft<GameState>,
  card: CardInstanceId,
  events?: GameEvent[],
): CardInstanceId[] {
  if (!isOnBoard(draft, card)) return [];
  const seat = draft.cards[card]!.controller;
  if (draft.players[seat].base.includes(card)) return [];
  moveCard(draft, card, { zone: "base", seat });
  // 718.5.c: the Attached cards go with their Top-Most Card.
  moveAttachmentsWith(draft, card);
  events?.push({ kind: "recalled", card, seat });
  return [card];
}

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

/** Whether `id` is in a Base or at a battlefield (as a unit or gear). */
export function isOnBoard(state: GameState, id: CardInstanceId): boolean {
  return (
    Object.values(state.players).some((player) => player.base.includes(id)) ||
    state.battlefields.some((bf) => bf.units.includes(id) || bf.gear.includes(id))
  );
}

/**
 * Callers pass units; without the definitions the engine checks only that the
 * card is on the board (gear joins the same functions in Phase 3).
 */
function assertOnBoard(state: GameState, id: CardInstanceId, where: string): void {
  if (!Object.hasOwn(state.cards, id) || !isOnBoard(state, id)) {
    throw new InternalEngineError(`${where}: ${id} is not on the board`);
  }
}
