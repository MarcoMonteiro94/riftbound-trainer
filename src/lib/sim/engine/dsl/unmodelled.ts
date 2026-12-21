/**
 * The documented engine paths that are not modelled yet (#655). A card that
 * depends on one of them must be refused or flagged, never resolved silently
 * wrong. `findUnmodelledUses` walks a card's declarative script so the adapter
 * (`toCardDefinition`), the coverage report and the catalog importer share one
 * source of truth.
 *
 * Paths:
 * - `add-c-multi-domain`: an Add [C] whose source has several domains would
 *   let the player choose the domain (163.2.a.1); refused at activation and at
 *   the Add step, and the card is refused when its definition is built.
 * - `delayed-activated`: a Delayed Ability other than Triggered, Passive or
 *   Replacement (391.1); the script schema and `createDelayed` refuse it.
 * - `delayed-trigger-cost`: a Delayed Trigger with a cost (391.2); the script
 *   schema and `createDelayed` refuse it.
 */

import { addsUnresolvedC } from "./steps/resources";
import type { Ability } from "./ability";
import type { EffectSpec } from "./effect";
import type { KeywordInstance } from "./keyword";
import type { Step } from "./step";
import type { Domain } from "../types";

export type UnmodelledPath = "add-c-multi-domain" | "delayed-activated" | "delayed-trigger-cost";

export interface UnmodelledUse {
  readonly path: UnmodelledPath;
  readonly message: string;
}

/** The parts of a `CardDefinition` (or a script + its card's domains) the walk reads. */
export interface UnmodelledScriptSource {
  readonly domains: readonly Domain[];
  readonly abilities?: readonly Ability[];
  readonly effect?: Step;
  readonly effectText?: readonly Ability[];
  readonly keywords?: readonly KeywordInstance[];
}

export const UNMODELLED_PATH_LABELS: Readonly<Record<UnmodelledPath, string>> = Object.freeze({
  "add-c-multi-domain": "Add [C] from a multi-domain source (163.2.a.1)",
  "delayed-activated": "Delayed Activated ability, not Triggered/Passive/Replacement (391.1)",
  "delayed-trigger-cost": "Delayed Trigger with a cost (391.2)",
});

export const UNMODELLED_PATH_MESSAGES: Readonly<Record<UnmodelledPath, string>> = Object.freeze({
  "add-c-multi-domain": "Add [C] from a source with several domains is not modelled (163.2.a.1)",
  "delayed-activated":
    "A Delayed ability other than Triggered, Passive or Replacement is not modelled (391.1)",
  "delayed-trigger-cost": "A Delayed Trigger with a cost is not modelled (391.2)",
});

function entryFor(path: UnmodelledPath): UnmodelledUse {
  return { path, message: UNMODELLED_PATH_MESSAGES[path] };
}

/** Every unmodelled path `source` relies on, in script order, deduplicated by path. */
export function findUnmodelledUses(source: UnmodelledScriptSource): UnmodelledUse[] {
  const uses: UnmodelledUse[] = [];
  const seen = new Set<UnmodelledPath>();
  const add = (path: UnmodelledPath) => {
    if (seen.has(path)) return;
    seen.add(path);
    uses.push(entryFor(path));
  };
  const walkEffect = (effect: EffectSpec) => {
    if (effect.op.kind === "grantAbility") walkAbility(effect.op.ability);
    if (
      effect.op.kind === "bonusAdd" &&
      effect.op.power?.includes("C") &&
      source.domains.length >= 2
    ) {
      add("add-c-multi-domain");
    }
  };
  const walkAbility = (ability: Ability) => {
    for (const keyword of ability.keywords ?? []) {
      if (keyword.ability !== undefined) walkAbility(keyword.ability);
    }
    switch (ability.kind) {
      case "passive":
        for (const effect of ability.effects) walkEffect(effect);
        return;
      case "replacement":
        if (ability.replaceWith === "skip") return;
        for (const item of ability.replaceWith) {
          if (
            item.kind === "modifyEntry" ||
            item.kind === "modifyPlayToken" ||
            item.kind === "modifyEvent"
          ) {
            continue;
          }
          walkStep(item);
        }
        return;
      case "activated":
      case "triggered":
        walkStep(ability.effect);
        return;
    }
  };
  const walkStep = (step: Step) => {
    switch (step.kind) {
      case "add":
        if (addsUnresolvedC(step, source.domains)) add("add-c-multi-domain");
        return;
      case "sequence":
        for (const inner of step.steps) walkStep(inner);
        return;
      case "if":
        walkStep(step.then);
        if (step.else !== undefined) walkStep(step.else);
        return;
      case "may":
        walkStep(step.step);
        return;
      case "chooseMode":
        for (const mode of step.modes) walkStep(mode);
        return;
      case "eachPlayer":
        walkStep(step.step);
        return;
      case "repeat":
        walkStep(step.step);
        return;
      case "payToDo":
        walkStep(step.step);
        return;
      case "ifYouDid":
        walkStep(step.then);
        if (step.else !== undefined) walkStep(step.else);
        return;
      case "doThis":
        walkStep(step.step);
        return;
      case "doThisWhen":
        for (const branch of step.branches) walkStep(branch.step);
        return;
      case "doModes":
        for (const mode of step.modes) for (const inner of mode) walkStep(inner);
        return;
      case "createDelayed": {
        const ability = step.delayed.ability;
        if (
          ability.kind !== "triggered" &&
          ability.kind !== "passive" &&
          ability.kind !== "replacement"
        ) {
          add("delayed-activated");
        } else if (ability.kind === "triggered" && ability.cost !== undefined) {
          add("delayed-trigger-cost");
        }
        walkAbility(ability);
        return;
      }
      default:
        return;
    }
  };
  for (const ability of source.abilities ?? []) walkAbility(ability);
  for (const ability of source.effectText ?? []) walkAbility(ability);
  for (const keyword of source.keywords ?? []) {
    if (keyword.ability !== undefined) walkAbility(keyword.ability);
  }
  if (source.effect !== undefined) walkStep(source.effect);
  return uses;
}

/** Whether `source` has an activated ability other players may activate (378.2). */
export function hasAnyPlayerAbility(source: UnmodelledScriptSource): boolean {
  const seen = new Set<Ability>();
  const visit = (ability: Ability): boolean => {
    if (seen.has(ability)) return false;
    seen.add(ability);
    if (ability.kind === "activated" && ability.anyPlayer === true) return true;
    for (const keyword of ability.keywords ?? []) {
      if (keyword.ability !== undefined && visit(keyword.ability)) return true;
    }
    if (ability.kind === "passive") {
      return ability.effects.some(
        (effect) => effect.op.kind === "grantAbility" && visit(effect.op.ability),
      );
    }
    return false;
  };
  return [
    ...(source.abilities ?? []),
    ...(source.effectText ?? []),
    ...(source.keywords ?? [])
      .map((keyword) => keyword.ability)
      .filter((ability): ability is Ability => ability !== undefined),
  ].some(visit);
}
