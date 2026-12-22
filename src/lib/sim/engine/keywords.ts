/**
 * Keywords (801–832): the registry of the 28 keywords, with the class and the
 * stacking rule of each, and the pure queries the rest of the engine asks
 * through ("does this object have X?", "what is its Assault?", "what is the
 * timing of this card?").
 *
 * An object's keywords are its printed ones (`CardDefinition.keywords`) plus
 * the ones layer-3 effects grant, minus the ones they remove (801.3, 479.3).
 * Grants and removals are applied in timestamp order (482): a removal takes
 * away every instance of the keyword present at that point, and a later grant
 * brings it back, so the most recent effect wins. A `grantKeyword` with
 * `onlyIfMissing` ("have [Deflect] if they didn't already") is applied after
 * the other keyword changes, in timestamp order (481.2, `keywordsOf`). The
 * rest of the dependency check of 480–481 is left as an extension point, as
 * in `layers.ts`. Until it lands, a provider must not ask for keywords (a
 * keyword filter, `hasKeyword`) of the objects it grants to: providers are
 * read on every query, so that recursion never ends.
 *
 * How each keyword acts (combat, movement, triggers) is not here: those rules
 * read `hasKeyword` and `keywordValue`.
 */

import type { Ability } from "./dsl/ability";
import { KEYWORD_IDS, type KeywordId, type KeywordInstance } from "./dsl/keyword";
import { InternalEngineError } from "./errors";
import { allEffects, effectsOn, type EffectProvider } from "./layers";
import { KEYWORD_EFFECTS } from "./effect-filters";
import { hiddenOnTurnOf } from "./zones";
import type {
  CardDefinitionMap,
  CardInstanceId,
  CardTiming,
  ContinuousEffect,
  GameState,
} from "./types";

/** The kind of ability a keyword is (801–803 and each keyword's own rule). */
export type KeywordClass =
  | "permissive"
  | "passive"
  | "triggered"
  | "activated"
  | "optionalAdditionalCost"
  | "dependent"
  | "prerequisite"
  | "mixed"
  | "deck";

/**
 * How several instances of a keyword on one object combine:
 * - `sum`: their values add up (807.2, 809.2, 814.2, 823.2, 831.2);
 * - `redundant`: one instance or many is the same (805.4, 810.2, ...);
 * - `separate`: each instance is its own ability (808.2, 817.2, 818.4, ...).
 */
export type KeywordStacking = "sum" | "redundant" | "separate";

export interface KeywordInfo {
  /** The rule that defines it (805–832). */
  readonly rule: number;
  readonly class: KeywordClass;
  readonly stacking: KeywordStacking;
  /** The value of an instance printed without a number (823.1.c.2: Hunt is Hunt 1). */
  readonly defaultValue?: number;
}

/**
 * The 28 keywords. Stacking follows the rule each one cites; where a keyword
 * has no stacking rule, a presence-only keyword (Action, Reaction, Unique) is
 * `redundant` and one with a number, a cost or an ability of its own is
 * `separate`, so no instance is lost.
 */
export const KEYWORDS: Readonly<Record<KeywordId, KeywordInfo>> = Object.freeze({
  accelerate: { rule: 805, class: "optionalAdditionalCost", stacking: "redundant" }, // 805.4
  action: { rule: 806, class: "permissive", stacking: "redundant" },
  assault: { rule: 807, class: "passive", stacking: "sum", defaultValue: 1 }, // 807.2
  deathknell: { rule: 808, class: "triggered", stacking: "separate" }, // 808.2
  deflect: { rule: 809, class: "passive", stacking: "sum", defaultValue: 1 }, // 809.2
  ganking: { rule: 810, class: "passive", stacking: "redundant" }, // 810.2
  hidden: { rule: 811, class: "prerequisite", stacking: "redundant" }, // 811.4
  legion: { rule: 812, class: "dependent", stacking: "separate" },
  reaction: { rule: 813, class: "permissive", stacking: "redundant" },
  shield: { rule: 814, class: "passive", stacking: "sum", defaultValue: 1 }, // 814.2
  tank: { rule: 815, class: "passive", stacking: "redundant" }, // 815.2
  temporary: { rule: 816, class: "triggered", stacking: "redundant" }, // 816.2
  vision: { rule: 817, class: "triggered", stacking: "separate" }, // 817.2
  equip: { rule: 818, class: "activated", stacking: "separate" }, // 818.4
  quickDraw: { rule: 819, class: "mixed", stacking: "redundant" }, // 819.2
  repeat: { rule: 820, class: "optionalAdditionalCost", stacking: "separate" },
  weaponmaster: { rule: 821, class: "mixed", stacking: "separate" },
  ambush: { rule: 822, class: "passive", stacking: "redundant" }, // 822.2
  hunt: { rule: 823, class: "triggered", stacking: "sum", defaultValue: 1 }, // 823.2, 823.1.c.2
  level: { rule: 824, class: "dependent", stacking: "separate" },
  unique: { rule: 825, class: "deck", stacking: "redundant" },
  backline: { rule: 826, class: "passive", stacking: "redundant" }, // 826.5
  empower: { rule: 827, class: "activated", stacking: "separate" }, // 827.3
  empowered: { rule: 828, class: "dependent", stacking: "separate" },
  flow: { rule: 829, class: "passive", stacking: "separate" },
  deploy: { rule: 830, class: "mixed", stacking: "redundant" }, // 830.2
  disarm: { rule: 831, class: "triggered", stacking: "sum", defaultValue: 1 }, // 831.2
  showOff: { rule: 832, class: "passive", stacking: "separate" }, // 832.2
} satisfies Record<KeywordId, KeywordInfo>);

/** Every keyword id, in rule order (the registry's keys). */
export const REGISTERED_KEYWORDS: readonly KeywordId[] = KEYWORD_IDS;

/** By timestamp, then id, as in `layers.ts` (482). */
function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The numeric value of an instance of a `sum` keyword. */
function numericValue(instance: KeywordInstance): number {
  const info = KEYWORDS[instance.id];
  if (instance.value === undefined) {
    if (info.defaultValue === undefined) {
      throw new InternalEngineError(`[${instance.id}] has no value and no default`);
    }
    return info.defaultValue;
  }
  if (typeof instance.value !== "number") {
    throw new InternalEngineError(`[${instance.id}] of a sum keyword has a cost, not a number`);
  }
  return instance.value;
}

/** Applies the stacking rules: one instance per `redundant` or `sum` keyword, every `separate` one. */
function stack(instances: readonly KeywordInstance[]): KeywordInstance[] {
  const result: KeywordInstance[] = [];
  const at = new Map<KeywordId, number>();
  for (const instance of instances) {
    const { stacking } = KEYWORDS[instance.id];
    if (stacking === "separate") {
      result.push(instance);
      continue;
    }
    const index = at.get(instance.id);
    if (index === undefined) {
      at.set(instance.id, result.length);
      result.push(
        stacking === "sum" ? { id: instance.id, value: numericValue(instance) } : instance,
      );
    } else if (stacking === "sum") {
      const total = (result[index]!.value as number) + numericValue(instance);
      result[index] = { id: instance.id, value: total };
    }
  }
  return result;
}

/**
 * 811.1.b: a Hidden card in a Facedown Zone gains [Reaction] beginning on the
 * turn after the one it was hidden in ("the next turn", of either player).
 * Same-turn, `playableCard` rejects the play, since its printed timing alone
 * could allow it.
 */
export function isPlayableHidden(
  state: GameState,
  id: CardInstanceId,
  keywords: readonly KeywordInstance[],
): boolean {
  if (!keywords.some((keyword) => keyword.id === "hidden")) return false;
  const hiddenOnTurn = hiddenOnTurnOf(state, id);
  return hiddenOnTurn !== undefined && hiddenOnTurn < state.turn.number;
}

/**
 * The keywords `id` has now: printed, plus granted, minus removed (801.3),
 * in timestamp order (482), stacked (each `sum` keyword appears once with its
 * total, each `redundant` one once, every `separate` instance kept). Printed
 * keywords come first. Pure. `effects` is `allEffects` of this very state and
 * `providers`, when the caller already has it for many objects.
 */
export function keywordsOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): readonly KeywordInstance[] {
  const instance = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!instance) throw new InternalEngineError(`keywordsOf: unknown card ${id}`);
  const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
  if (!def) throw new InternalEngineError(`keywordsOf: no definition ${instance.defId} for ${id}`);

  // A legacy `timing` counts as a printed [Action] or [Reaction] (806, 813).
  const legacy: KeywordInstance[] = def.timing === undefined ? [] : [{ id: def.timing }];
  let current: KeywordInstance[] = [...(def.keywords ?? []), ...legacy];
  const altering = (
    effects === undefined
      ? effectsOn(allEffects(state, defs, providers, KEYWORD_EFFECTS), id)
      : effectsOn(effects, id)
  )
    .filter((effect) => effect.layer === 3)
    .sort(byTimestamp);
  // 481.2: a grant that only applies "if they didn't already" depends on every
  // other keyword change (its condition reads them), so those changes apply
  // first; among themselves the conditional grants keep timestamp order, and
  // the first one to apply keeps the keyword from the rest.
  const conditional = (effect: ContinuousEffect) =>
    effect.op.kind === "grantKeyword" && effect.op.onlyIfMissing === true;
  for (const effect of altering.filter((candidate) => !conditional(candidate))) {
    const { op } = effect;
    if (op.kind === "grantKeyword") current.push(op.keyword);
    else if (op.kind === "removeKeyword") {
      const removed = op.keyword;
      current = current.filter((keyword) => keyword.id !== removed);
    }
  }
  for (const effect of altering.filter(conditional)) {
    const { op } = effect;
    if (op.kind === "grantKeyword" && !current.some((keyword) => keyword.id === op.keyword.id)) {
      current.push(op.keyword);
    }
  }
  // After the effects: a Hidden granted by an effect counts, one removed does not.
  if (isPlayableHidden(state, id, current)) current.push({ id: "reaction" });
  return stack(current);
}

/** Whether `id` has keyword `kw` now (printed or granted, not removed). */
export function hasKeyword(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  kw: KeywordId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): boolean {
  return keywordsOf(state, defs, id, providers, effects).some((keyword) => keyword.id === kw);
}

/**
 * The total value of a `sum` keyword on `id` (807.2, 809.2, 814.2, 823.2,
 * 831.2); 0 when it does not have it. An instance without a number counts as
 * the keyword's default (823.1.c.2). Asking for another keyword is an engine
 * bug: their values do not add up.
 */
export function keywordValue(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  kw: KeywordId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): number {
  if (KEYWORDS[kw].stacking !== "sum") {
    throw new InternalEngineError(`keywordValue: [${kw}] is not a summing keyword`);
  }
  const found = keywordsOf(state, defs, id, providers, effects).find(
    (keyword) => keyword.id === kw,
  );
  return found ? (found.value as number) : 0;
}

/** When a card or ability may be played or activated (152–155, 806, 813). */
export type KeywordTiming = CardTiming | "normal";

function timingFrom(keywords: readonly KeywordInstance[]): KeywordTiming {
  // 813.2: Reaction already includes Action's permissions; 819.1.b: Quick-Draw has Reaction.
  if (keywords.some((keyword) => keyword.id === "reaction" || keyword.id === "quickDraw")) {
    return "reaction";
  }
  if (keywords.some((keyword) => keyword.id === "action")) return "action";
  return "normal";
}

/**
 * The timing of a card instance (its printed or granted Action or Reaction,
 * 806.4, 813.4) or of an ability (its own keywords). With both, Reaction
 * (813.2); Quick-Draw gives Reaction too (819.1.b). Grants target card
 * instances, so an ability's timing is its printed keywords. Pure.
 */
export function timingOf(
  state: GameState,
  defs: CardDefinitionMap,
  subject: CardInstanceId | Ability,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): KeywordTiming {
  if (typeof subject === "string") {
    return timingFrom(keywordsOf(state, defs, subject, providers, effects));
  }
  return timingFrom(subject.keywords ?? []);
}
