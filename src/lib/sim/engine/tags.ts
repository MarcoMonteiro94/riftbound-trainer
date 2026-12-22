/**
 * Tags (135.2): an object's printed tags (`CardDefinition.tags`), the tags it
 * gained while in play (`CardInstance.addedTags`: "I gain that tag") and the
 * layer-2 `grantTag` / `removeTag` effects, applied in timestamp order (482).
 * A new object (124) keeps only the printed tags.
 *
 * Pure reads, like `keywordsOf`: `tagsOf` returns the effective tags, and
 * `matchesFilter` / `restrictions` ask through it so a granted tag counts
 * anywhere a printed tag does.
 */

import { InternalEngineError } from "./errors";
import { allEffects, effectsOn, type EffectProvider } from "./layers";
import { TAG_EFFECTS } from "./effect-filters";
import type { CardDefinitionMap, CardInstanceId, ContinuousEffect, GameState } from "./types";

function byTimestamp(a: ContinuousEffect, b: ContinuousEffect): number {
  return a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * The tags `id` has now: printed, then `addedTags`, then every layer-2
 * `grantTag`/`removeTag` in timestamp order. Pure. `effects` is `allEffects`
 * of this very state and `providers`, when the caller already has it.
 */
export function tagsOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[] = [],
  effects?: readonly ContinuousEffect[],
): readonly string[] {
  const instance = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!instance) throw new InternalEngineError(`tagsOf: unknown card ${id}`);
  const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
  if (!def) throw new InternalEngineError(`tagsOf: no definition ${instance.defId} for ${id}`);
  let tags: string[] = [...def.tags];
  const add = (tag: string) => {
    if (!tags.includes(tag)) tags.push(tag);
  };
  for (const tag of instance.addedTags ?? []) add(tag);
  const altering = (
    effects === undefined
      ? effectsOn(allEffects(state, defs, providers, TAG_EFFECTS), id)
      : effectsOn(effects, id)
  )
    .filter((effect) => effect.layer === 2)
    .sort(byTimestamp);
  for (const effect of altering) {
    const { op } = effect;
    if (op.kind === "grantTag") add(op.tag);
    else if (op.kind === "removeTag") tags = tags.filter((tag) => tag !== op.tag);
  }
  return tags;
}

/** Whether `id` has tag `tag` now (printed, granted or added). */
export function hasTag(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  tag: string,
  providers: readonly EffectProvider[] = [],
): boolean {
  return tagsOf(state, defs, id, providers).includes(tag);
}
