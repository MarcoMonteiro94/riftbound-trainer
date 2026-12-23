/**
 * Semantic checks a Zod schema cannot express:
 * - a binding is defined (`bind: name`) before a step reads it (`{ bound: name }`);
 * - `doThis`, `doThisWhen` and `doModes` (Reflexive Triggers, 388) only appear inside an effect;
 * - `chooseMode` and `doModes` choose no more modes than they have (unless
 *   `doModes` may repeat one);
 * - `ifYouDid` follows an instruction in the same sequence (`may`, `payToDo` or an action);
 * - ability ids are unique on the card (linked abilities refer to them, 395);
 * - an effect that affects a player (`{ player }`) has an op outside the
 *   layers (`modifyCost`, `permission`, `untargetable`, `bonusDamage`): a player has no
 *   Might nor keywords.
 *
 * Action steps are checked generically: every `{ bound }` inside them is a
 * read, and their `bind` defines a name for the steps after them. So the
 * issues that add actions need no change here.
 */

import {
  layerOf,
  objectCostBinding,
  objectCostParts,
  SHOW_OFF_BINDING,
  ABILITY_PLAYS_BINDING,
  TRIGGER_SUBJECT_BINDING,
  type Ability,
  type CostExpr,
  type EffectSpec,
  type Step,
} from "@/lib/sim/engine";

import type { CardScript } from "./schema";

export interface ScriptIssue {
  /** Dotted location inside the script, e.g. `abilities.0.effect.steps.1.times`. */
  readonly path: string;
  readonly message: string;
}

type Scope = ReadonlySet<string>;

const EMPTY: Scope = new Set();

/** Whether this step list is an effect (activated, triggered) or not (a replacement's `instead`). */
interface Context {
  readonly inEffect: boolean;
}

interface Visit {
  readonly next: Scope;
  readonly option?: Scope;
}

const with_ = (scope: Scope, name: string | undefined): Scope =>
  name === undefined ? scope : new Set([...scope, name]);

class Checker {
  readonly issues: ScriptIssue[] = [];
  private readonly ids = new Map<string, string>();

  private report(path: string, message: string) {
    this.issues.push({ path, message });
  }

  /** A player can only be affected by an op outside the layers. */
  effectSpec(effect: EffectSpec, path: string) {
    const { affects } = effect;
    if (typeof affects === "object" && "player" in affects && layerOf(effect.op) !== null) {
      this.report(`${path}.op`, `${effect.op.kind} cannot affect a player`);
    }
    if (effect.op.kind === "grantAbility") {
      this.ability(effect.op.ability, `${path}.op.ability`, EMPTY);
    }
    // 712: Bonus Damage belongs to a player's spells and abilities, or is granted to the units
    // a filter matches (Void Gate); not to the source itself nor to a bound object.
    if (effect.op.kind === "bonusDamage" && (typeof affects !== "object" || "bound" in affects)) {
      this.report(`${path}.op`, "bonusDamage must affect a player or the units a filter matches");
    }
    if (
      effect.op.kind === "suppressTrigger" &&
      (typeof affects !== "object" || !("player" in affects))
    ) {
      this.report(`${path}.op`, "suppressTrigger must affect a player");
    }
    if (
      effect.op.kind === "channelLimit" &&
      (typeof affects !== "object" || !("player" in affects))
    ) {
      this.report(`${path}.op`, "channelLimit must affect a player");
    }
    if (
      effect.op.kind === "standardMoveCost" &&
      (typeof affects !== "object" || !("player" in affects))
    ) {
      this.report(`${path}.op`, "standardMoveCost must affect a player");
    }
  }

  /** Reports every `{ bound }` inside `value` that `scope` does not define. */
  private reads(scope: Scope, value: unknown, path: string) {
    if (Array.isArray(value)) {
      value.forEach((item, i) => this.reads(scope, item, `${path}.${i}`));
      return;
    }
    if (typeof value !== "object" || value === null) return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "ability" && typeof child === "object" && child !== null && "kind" in child) {
        // A granted ability carries its own scope; `effectSpec` validates it.
        continue;
      }
      if (key === "bound" && typeof child === "string") {
        if (!scope.has(child)) this.report(path, `"${child}" is used before it is bound`);
      } else if (key === "boundPlayer" && typeof child === "string") {
        if (!scope.has(child)) this.report(path, `"${child}" is used before it is bound`);
      } else if (
        (key === "boundLocation" || key === "boundCardLocation") &&
        typeof child === "string"
      ) {
        if (!scope.has(child)) this.report(path, `"${child}" is used before it is bound`);
      } else {
        this.reads(scope, child, `${path}.${key}`);
      }
    }
  }

  /**
   * A cost; returns the scope with its `payAny` binding and, for an activated
   * ability's base cost, the `cost:<kind>` bindings of the objects chosen in
   * step 2 (`chooseCostObjects`).
   */
  private cost(scope: Scope, cost: CostExpr, path: string, objectBindings = false): Scope {
    this.reads(scope, cost, path);
    let next = with_(scope, cost.payAny?.bind);
    if (objectBindings) {
      for (const part of objectCostParts(cost)) {
        next = with_(next, objectCostBinding(part.kind));
      }
    }
    return next;
  }

  ability(ability: Ability, path: string, scope: Scope = EMPTY) {
    const previous = this.ids.get(ability.id);
    if (previous !== undefined) {
      this.report(`${path}.id`, `ability id "${ability.id}" is already used at ${previous}`);
    } else {
      this.ids.set(ability.id, path);
    }
    ability.keywords?.forEach((keyword, i) => {
      if (keyword.ability) this.ability(keyword.ability, `${path}.keywords.${i}.ability`, scope);
    });
    switch (ability.kind) {
      case "passive":
        this.reads(scope, ability.condition, `${path}.condition`);
        this.reads(scope, ability.effects, `${path}.effects`);
        ability.effects.forEach((effect, i) => this.effectSpec(effect, `${path}.effects.${i}`));
        return;
      case "replacement": {
        this.reads(scope, ability.filter, `${path}.filter`);
        const inner = new Set([...scope, "event", "self"]);
        this.reads(inner, ability.condition, `${path}.condition`);
        if (ability.replaceWith === "skip") return;
        // Entry edits are evaluated before any instructions run.
        const steps = ability.replaceWith.flatMap((step, index) => {
          if (
            step.kind !== "modifyEntry" &&
            step.kind !== "modifyPlayToken" &&
            step.kind !== "modifyEvent"
          ) {
            return [{ step, index }];
          }
          this.reads(inner, step, `${path}.replaceWith.${index}`);
          return [];
        });
        this.sequence(
          inner,
          steps.map(({ step }) => step),
          `${path}.replaceWith`,
          { inEffect: false },
          steps.map(({ index }) => index),
        );
        return;
      }
      case "activated": {
        this.reads(scope, ability.condition, `${path}.condition`);
        const inner = this.cost(scope, ability.cost, `${path}.cost`, true);
        // 204.1.b: an alternative Base Cost may not bind what the effect reads,
        // since the effect is checked once, after `cost`.
        ability.alternativeCosts?.forEach((cost, i) => {
          const path_ = `${path}.alternativeCosts.${i}`;
          this.cost(scope, cost, path_);
          if (cost.payAny) this.report(`${path_}.payAny`, "an alternative cost cannot bind");
        });
        this.step(inner, ability.effect, `${path}.effect`, { inEffect: true });
        return;
      }
      case "triggered":
        this.reads(with_(scope, TRIGGER_SUBJECT_BINDING), ability.trigger, `${path}.trigger`);
        this.step(
          with_(with_(scope, TRIGGER_SUBJECT_BINDING), ABILITY_PLAYS_BINDING),
          ability.effect,
          `${path}.effect`,
          { inEffect: true },
        );
        return;
    }
  }

  /**
   * Checks `step` and returns the scope after it. A nested `sequence` passes
   * its bindings on; those made inside a branch stay in that branch, except
   * that a `may`/`payToDo`'s reach the `then` of the `ifYouDid` right after it
   * (see `sequence`).
   */
  step(scope: Scope, step: Step, path: string, ctx: Context): Scope {
    return this.visit(scope, step, path, ctx).next;
  }

  /** `next`: the scope after `step`; `option`: the scope inside a `may`/`payToDo`. */
  private visit(scope: Scope, step: Step, path: string, ctx: Context): Visit {
    switch (step.kind) {
      case "sequence":
        return { next: this.sequence(scope, step.steps, `${path}.steps`, ctx) };
      case "if":
        this.reads(scope, step.condition, `${path}.condition`);
        this.step(scope, step.then, `${path}.then`, ctx);
        if (step.else) this.step(scope, step.else, `${path}.else`, ctx);
        return { next: scope };
      case "may":
        return { next: scope, option: this.step(scope, step.step, `${path}.step`, ctx) };
      case "payToDo": {
        const paid = this.cost(scope, step.cost, `${path}.cost`);
        return { next: scope, option: this.step(paid, step.step, `${path}.step`, ctx) };
      }
      case "chooseMode":
        if (step.count > step.modes.length) {
          this.report(`${path}.count`, `chooses ${step.count} of only ${step.modes.length} modes`);
        }
        step.modes.forEach((mode, i) => this.step(scope, mode, `${path}.modes.${i}`, ctx));
        return { next: scope };
      case "eachPlayer":
        this.step(scope, step.step, `${path}.step`, ctx);
        return { next: with_(scope, step.bind) };
      case "repeat":
        this.reads(scope, step.times, `${path}.times`);
        this.step(scope, step.step, `${path}.step`, ctx);
        return { next: scope };
      case "ifYouDid":
        if (step.additional === undefined) {
          // Outside a sequence there is no option before it.
          this.report(path, "ifYouDid must follow a may or payToDo in a sequence");
        }
        this.ifYouDid(scope, scope, step, path, ctx);
        return { next: scope };
      case "doThis":
        if (!ctx.inEffect) this.report(path, "doThis is only allowed inside an effect");
        this.step(scope, step.step, `${path}.step`, ctx);
        return { next: scope };
      case "doThisWhen":
        if (!ctx.inEffect) this.report(path, "doThisWhen is only allowed inside an effect");
        step.branches.forEach((branch, i) => {
          if (branch.condition !== undefined) {
            this.reads(scope, branch.condition, `${path}.branches.${i}.condition`);
          }
          this.step(scope, branch.step, `${path}.branches.${i}.step`, ctx);
        });
        return { next: scope };
      case "doModes": {
        if (!ctx.inEffect) this.report(path, "doModes is only allowed inside an effect");
        const pick = typeof step.pick === "number" ? step.pick : step.pick.upTo;
        if (!step.repeat && pick > step.modes.length) {
          this.report(`${path}.pick`, `chooses ${pick} of only ${step.modes.length} modes`);
        }
        step.modes.forEach((mode, i) => this.sequence(scope, mode, `${path}.modes.${i}`, ctx));
        return { next: scope };
      }
      case "createDelayed":
        this.ability(step.delayed.ability, `${path}.delayed.ability`, scope);
        return { next: scope };
      default:
        // An action: it reads its `{ bound }` refs before binding its own name.
        this.reads(scope, withoutBind(step), path);
        return { next: bindsOf(step).reduce(with_, scope) };
    }
  }

  private ifYouDid(
    scope: Scope,
    optionScope: Scope,
    step: Extract<Step, { kind: "ifYouDid" }>,
    path: string,
    ctx: Context,
  ) {
    this.step(optionScope, step.then, `${path}.then`, ctx);
    if (step.else) this.step(scope, step.else, `${path}.else`, ctx);
  }

  private sequence(
    scope: Scope,
    steps: readonly Step[],
    path: string,
    ctx: Context,
    indices?: readonly number[],
  ): Scope {
    let current = scope;
    let option: Scope | undefined;
    let previous: Step | undefined;
    steps.forEach((step, i) => {
      const at = `${path}.${indices?.[i] ?? i}`;
      if (step.kind === "ifYouDid" && step.additional === undefined) {
        if (option === undefined && !isActionStep(previous)) {
          this.report(at, "ifYouDid must follow an instruction in a sequence");
        }
        this.ifYouDid(current, option ?? current, step, at, ctx);
        option = undefined;
        previous = step;
        return;
      }
      const visit = this.visit(current, step, at, ctx);
      current = visit.next;
      option = visit.option;
      previous = step;
    });
    return current;
  }
}

const CONTROL_STEP_KINDS = new Set<string>([
  "sequence",
  "if",
  "may",
  "payToDo",
  "chooseMode",
  "eachPlayer",
  "repeat",
  "ifYouDid",
  "doThis",
  "doThisWhen",
  "doModes",
  "createDelayed",
]);

function isActionStep(step: Step | undefined): boolean {
  return step !== undefined && !CONTROL_STEP_KINDS.has(step.kind);
}

/** The names an action defines: `bind`, and the `bindLethal` of a `deal` (#148). */
function bindsOf(step: Step): (string | undefined)[] {
  const { bind, bindLethal, bindFrom, bindLocation, bindLocations } = step as {
    bind?: unknown;
    bindLethal?: unknown;
    bindFrom?: unknown;
    bindLocation?: unknown;
    bindLocations?: unknown;
  };
  return [bind, bindLethal, bindFrom, bindLocation, bindLocations].map((name) =>
    typeof name === "string" ? name : undefined,
  );
}

function withoutBind(step: Step): Record<string, unknown> {
  const {
    bind: _bind,
    bindLethal: _lethal,
    bindFrom: _from,
    bindLocation: _location,
    bindLocations: _locations,
    ...rest
  } = step as Step & {
    bind?: unknown;
    bindLethal?: unknown;
    bindFrom?: unknown;
    bindLocation?: unknown;
    bindLocations?: unknown;
  };
  void _bind;
  void _lethal;
  void _from;
  void _location;
  void _locations;
  return rest;
}

/** Every semantic issue of a structurally valid script (empty when it is fine). */
export function validateScript(script: CardScript): ScriptIssue[] {
  const checker = new Checker();
  const seen = new Map<string, number>();
  const playBindings = new Set<string>();
  if (script.keywords?.some((keyword) => keyword.id === "showOff")) {
    playBindings.add(SHOW_OFF_BINDING);
  }
  script.additionalCosts?.forEach((cost, i) => {
    const previous = seen.get(cost.id);
    if (previous !== undefined) {
      checker.issues.push({
        path: `additionalCosts.${i}.id`,
        message: `additional cost id "${cost.id}" is already used at additionalCosts.${previous}`,
      });
    } else {
      seen.set(cost.id, i);
    }
    if (cost.bind !== undefined) playBindings.add(cost.bind);
    if (cost.cost.payAny !== undefined) playBindings.add(cost.cost.payAny.bind);
  });
  // 832.1.c.1: a [Show Off] binds the objects it showed as `showedOff` (and
  // `showedOff2`, ...) for the card's effect and its Play Effects.
  script.keywords?.forEach((keyword, i) => {
    if (keyword.id !== "showOff") return;
    const index = script.keywords!.slice(0, i).filter((k) => k.id === "showOff").length;
    playBindings.add(index === 0 ? "showedOff" : `showedOff${index + 1}`);
  });
  script.abilities.forEach((ability, i) => {
    const playEffect =
      ability.kind === "triggered" &&
      ability.trigger.event === "cardPlayed" &&
      ability.trigger.filter?.self === true;
    checker.ability(ability, `abilities.${i}`, playEffect ? playBindings : EMPTY);
  });
  // Attached Effect Text is linked to its Equipment (`linkSource`, 136, 395).
  const effectTextScope = new Set(["linkSource"]);
  script.effectText?.forEach((ability, i) =>
    checker.ability(ability, `effectText.${i}`, effectTextScope),
  );
  if (script.effect) checker.step(playBindings, script.effect, "effect", { inEffect: true });
  if (script.asPlayed) checker.step(EMPTY, script.asPlayed, "asPlayed", { inEffect: true });
  script.keywords?.forEach((keyword, i) => {
    if (keyword.ability) checker.ability(keyword.ability, `keywords.${i}.ability`);
  });
  return checker.issues;
}
