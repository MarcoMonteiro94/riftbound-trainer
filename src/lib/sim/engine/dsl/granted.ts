/**
 * 479.3: abilities granted to cards by continuous effects (`grantAbility`).
 * A passive of a permanent ("friendly legends have \"[E]: …\"") derives one
 * effect per matching card; the cards read those effects as their own
 * activated and triggered abilities, with an id prefixed by the effect's id
 * so two sources granting the same ability never collide.
 */

import type { CardInstanceId, ContinuousEffect, GameState, CardDefinitionMap } from "../types";
import type { EffectProvider } from "../layers";
import { allEffects, effectsOn } from "../layers";
import { GRANT_ABILITY_EFFECTS } from "../effect-filters";
import type { Ability } from "./ability";

/** Prefix of a granted ability's id, so it is not mistaken for a printed one. */
export const GRANTED_ABILITY_PREFIX = "grant:";

function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Whether `id` names an ability granted by a continuous effect. */
export function isGrantedAbilityId(id: string): boolean {
  return id.startsWith(GRANTED_ABILITY_PREFIX);
}

/** The abilities `effects` grant to `id`, in timestamp order, with namespaced ids. */
export function grantedAbilitiesFrom(
  effects: readonly ContinuousEffect[],
  id: CardInstanceId,
): Ability[] {
  return effects
    .filter((effect) => effect.target === id && effect.op.kind === "grantAbility")
    .sort(byTimestamp)
    .map((effect) => {
      if (effect.op.kind !== "grantAbility") throw new Error("unreachable");
      return {
        ...effect.op.ability,
        id: `${GRANTED_ABILITY_PREFIX}${effect.id}:${effect.op.ability.id}`,
      };
    });
}

/**
 * The abilities `id` has from active continuous effects now. `effects` is
 * `allEffects` of this state and providers when the caller already has it.
 */
export function grantedAbilitiesOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): Ability[] {
  const all = effects ?? allEffects(state, defs, providers, GRANT_ABILITY_EFFECTS);
  return grantedAbilitiesFrom(effectsOn(all, id), id);
}
