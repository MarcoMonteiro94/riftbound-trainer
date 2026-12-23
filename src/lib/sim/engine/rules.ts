/**
 * The pluggable parts of the rules (`EngineRules`), built from pure defaults.
 *
 * They reach the reducers and the chain with every call, like `defs`
 * (`applyIntent` → `ReducerContext` → `ChainContext`, and from there every
 * Task, decision and replacement), instead of living in a module-level
 * registry: the result of an intent depends only on the state, the intent and
 * this context, never on import order or on earlier calls.
 */

import { beginCombat, DEFAULT_COMBAT_RULES, START_COMBAT, type CombatRules } from "./combat";
import { ASSIGN_COMBAT_DAMAGE, assignCombatDamage } from "./combat-damage";
import { F3_DECISION_KINDS, type DecisionContinuation } from "./decision-kinds";
import { chooseBattlefield, type BattlefieldChoiceHandler, type DecisionKind } from "./decisions";
import {
  DECISION_CONTINUATIONS,
  FREE_COSTS_ONLY,
  STEP_HANDLERS,
  type CostPayer,
  type StepHandler,
} from "./dsl/interpreter";
import { ACTIVATE_CHOICES_CONTINUATION, resumeActivateAbility } from "./dsl/activated";
import { DEATHKNELL_HOOK } from "./dsl/keyword-triggers";
import { EFFECT_PROVIDERS } from "./dsl/passives";
import {
  chooseTargets,
  resumeTriggerDeflect,
  resumeTriggerTargets,
  TRIGGER_DEFLECT_CONTINUATION,
  TRIGGER_TARGETS_CONTINUATION,
  TRIGGER_DESTINATION_CONTINUATION,
  resumeTriggerDestination,
} from "./dsl/targets";
import { weaponmasterEquipPayable } from "./dsl/steps/attachments";
import { chooseModes, resumeTriggerModes, TRIGGER_MODES_CONTINUATION } from "./dsl/modes";
import { REFLEXIVE_CONTINUATIONS } from "./dsl/reflexive";
import { withPoolCosts } from "./dsl/steps/resources";
import { withObjectCosts } from "./dsl/object-costs";
import { withXpCosts } from "./dsl/steps/status";
import {
  chooseCostComponents,
  costModifiersHook,
  withBanishSelfCosts,
  withDisempowerSelfCosts,
  withExhaustSelfCosts,
  withKillSelfCosts,
} from "./costs";
import { TRIGGER_CONTINUATIONS } from "./dsl/triggers";
import type { DeathHook } from "./damage";
import { InternalEngineError } from "./errors";
import type { ChainItemHandler, EngineRules, SpellResolver } from "./chain";
import type { EffectProvider } from "./layers";
import type { ChooseHook, CostHook, FinalizationHooks } from "./finalize";
import { PLAY_CHOICES_CONTINUATION, PLAY_ITEM_TYPES, resumePlayCard, runSpellScript } from "./play";
import { REPLACEMENT_KINDS, type ReplacementKind } from "./replacement";
import { DEFAULT_SCORING_RULES, type ScoringRules } from "./scoring";
import {
  beginShowdown,
  DEFAULT_SHOWDOWN_RULES,
  START_SHOWDOWN,
  type ShowdownRules,
} from "./showdown";
import { STANDARD_MOVE_DESTINATIONS, type StandardMoveRule } from "./standard-move";

/**
 * 359.3.d ignoring the script: the spell has no effect and goes to the Trash
 * (by the chain). The default is `runSpellScript`, which executes the
 * spell's `effect`.
 */
export const noSpellEffect: SpellResolver = () => {};

/**
 * The built-in decision kinds: `chooseBattlefield` (323.11, 323.12, 463.1),
 * the Combat Damage assignment (467.2.c) and the DSL kinds of
 * `decision-kinds.ts`. `engineRules` adds others but cannot replace these.
 */
export const DECISION_KINDS: Readonly<Record<string, DecisionKind>> = Object.freeze({
  chooseBattlefield: chooseBattlefield as DecisionKind,
  [ASSIGN_COMBAT_DAMAGE]: assignCombatDamage as DecisionKind,
  ...F3_DECISION_KINDS,
});

/**
 * The built-in continuations of a `chooseBattlefield` decision: starting a
 * Showdown (323.11) and a Combat (323.12, 463.1).
 */
export const BATTLEFIELD_CHOICES: Readonly<Record<string, BattlefieldChoiceHandler>> =
  Object.freeze({
    [START_SHOWDOWN]: beginShowdown,
    [START_COMBAT]: beginCombat,
  });

/**
 * The built-in decision continuations: the executor's, the triggers' (383.3),
 * the Reflexive Triggers' (388.4) and the mode and target choices'.
 */
export const BUILT_IN_CONTINUATIONS: Readonly<Record<string, DecisionContinuation>> = Object.freeze(
  {
    ...DECISION_CONTINUATIONS,
    ...TRIGGER_CONTINUATIONS,
    ...REFLEXIVE_CONTINUATIONS,
    [PLAY_CHOICES_CONTINUATION]: resumePlayCard,
    [TRIGGER_TARGETS_CONTINUATION]: resumeTriggerTargets,
    [TRIGGER_DESTINATION_CONTINUATION]: resumeTriggerDestination,
    [TRIGGER_DEFLECT_CONTINUATION]: resumeTriggerDeflect,
    [TRIGGER_MODES_CONTINUATION]: resumeTriggerModes,
    [ACTIVATE_CHOICES_CONTINUATION]: resumeActivateAbility,
  },
);

/**
 * The built-in choices of step 2 (355, 402), in order: modes (355.3,
 * `dsl/modes.ts`), then targets (355.5–355.14, `dsl/targets.ts`).
 */
export const BUILT_IN_CHOOSE_HOOKS: readonly ChooseHook[] = Object.freeze([
  chooseModes,
  chooseTargets,
  chooseCostComponents,
]);

/** The built-in cost hooks of step 3 (356, 403): the cost modifiers and Deflect (`costs.ts`). */
export const BUILT_IN_COST_HOOKS: readonly CostHook[] = Object.freeze([costModifiersHook]);

/** The default hooks of the finalization pipeline: the built-in choices and cost hooks. */
export const DEFAULT_FINALIZATION: FinalizationHooks = Object.freeze({
  chooseHooks: BUILT_IN_CHOOSE_HOOKS,
  costHooks: BUILT_IN_COST_HOOKS,
});

/**
 * Pays the free part of a cost, "kill this" (203.1), "banish this" (203.1),
 * its XP (203.3) and its Energy and Power from the Rune Pool (131), "any
 * amount of Energy" included (204.3).
 */
export const DEFAULT_COST_PAYER: CostPayer = withObjectCosts(
  withExhaustSelfCosts(
    withDisempowerSelfCosts(
      withKillSelfCosts(withBanishSelfCosts(withXpCosts(withPoolCosts(FREE_COSTS_ONLY)))),
    ),
  ),
);

/** The built-in death hooks (429.1.a.1.b): Deathknell (808). */
export const DEATH_HOOKS: readonly DeathHook[] = Object.freeze([DEATHKNELL_HOOK]);

/** The rules every call uses unless it passes its own. */
export const DEFAULT_RULES: EngineRules = Object.freeze({
  resolveSpell: runSpellScript,
  finalization: DEFAULT_FINALIZATION,
  itemTypes: PLAY_ITEM_TYPES,
  effectProviders: EFFECT_PROVIDERS,
  combat: DEFAULT_COMBAT_RULES,
  standardMoveDestinations: STANDARD_MOVE_DESTINATIONS,
  decisionKinds: DECISION_KINDS,
  decisionContinuations: BUILT_IN_CONTINUATIONS,
  stepHandlers: STEP_HANDLERS,
  costPayer: DEFAULT_COST_PAYER,
  weaponmasterEquipPayable,
  battlefieldChoices: BATTLEFIELD_CHOICES,
  replacementKinds: REPLACEMENT_KINDS,
  showdown: DEFAULT_SHOWDOWN_RULES,
  scoring: DEFAULT_SCORING_RULES,
  onDeath: DEATH_HOOKS,
});

export interface EngineRulesInput {
  readonly resolveSpell?: SpellResolver;
  /**
   * Extra hooks of the finalization pipeline (choices, cost modifiers), run in
   * order, after the built-in ones (targets; the cost modifiers of `costs.ts`).
   */
  readonly finalization?: Partial<FinalizationHooks>;
  /** Extra Chain Item types; a built-in one cannot be replaced. */
  readonly itemTypes?: Readonly<Record<string, ChainItemHandler>>;
  /** Extra effect providers (`layers.ts`), after the built-in `EFFECT_PROVIDERS` (passives). */
  readonly effectProviders?: readonly EffectProvider[];
  /** Combat hooks to replace; the others keep their defaults. */
  readonly combat?: Partial<CombatRules>;
  /** Replaces the Standard Move Origin → Destination rules (144.4); keep the defaults by spreading them. */
  readonly standardMoveDestinations?: readonly StandardMoveRule[];
  /** Extra decision kinds (card choices, targets, modes); a built-in one cannot be replaced. */
  readonly decisionKinds?: Readonly<Record<string, DecisionKind>>;
  /** Extra decision continuations, by name; the executor's (built in) cannot be replaced. */
  readonly decisionContinuations?: Readonly<Record<string, DecisionContinuation>>;
  /** Extra action step handlers, by kind; a built-in one cannot be replaced. */
  readonly stepHandlers?: Readonly<Record<string, StepHandler>>;
  /** Replaces the cost payer of `payToDo` (free costs and XP by default). */
  readonly costPayer?: CostPayer;
  /** Extra `chooseBattlefield` continuations, by purpose; a built-in one cannot be replaced. */
  readonly battlefieldChoices?: Readonly<Record<string, BattlefieldChoiceHandler>>;
  /** Extra replacement kinds; a built-in one (a rule interceptor) cannot be replaced. */
  readonly replacementKinds?: Readonly<Record<string, ReplacementKind>>;
  /** Showdown hooks to replace; the others stay no-ops. */
  readonly showdown?: Partial<ShowdownRules>;
  /** Score hooks to replace; the others stay no-ops. */
  readonly scoring?: Partial<ScoringRules>;
  /** Extra death hooks (429.1.a.1.b), after the built-in ones (Deathknell). */
  readonly onDeath?: readonly DeathHook[];
}

/** `built` with `extra` on top, frozen. Replacing a built-in entry is an engine bug. */
function extend<T>(
  what: string,
  built: Readonly<Record<string, T>>,
  extra: Readonly<Record<string, T>> = {},
): Readonly<Record<string, T>> {
  for (const name of Object.keys(extra)) {
    if (Object.hasOwn(built, name)) throw new InternalEngineError(`${what} ${name} is built in`);
  }
  return Object.freeze({ ...built, ...extra });
}

/** The default rules with `input` on top. Replacing a built-in entry is an engine bug. */
export function engineRules(input: EngineRulesInput = {}): EngineRules {
  return Object.freeze({
    resolveSpell: input.resolveSpell ?? runSpellScript,
    finalization: Object.freeze({
      // The built-in choices first, then the extra ones (once, even if listed again).
      chooseHooks: Object.freeze([
        ...BUILT_IN_CHOOSE_HOOKS,
        ...(input.finalization?.chooseHooks ?? []).filter(
          (hook) => !BUILT_IN_CHOOSE_HOOKS.includes(hook),
        ),
      ]),
      // The built-in cost hooks first, then the extra ones (once, even if listed again).
      costHooks: Object.freeze([
        ...BUILT_IN_COST_HOOKS,
        ...(input.finalization?.costHooks ?? []).filter(
          (hook) => !BUILT_IN_COST_HOOKS.includes(hook),
        ),
      ]),
    }),
    itemTypes: extend("Chain item type", PLAY_ITEM_TYPES, input.itemTypes),
    // The built-in providers once, even if `input` lists them again.
    effectProviders: Object.freeze([
      ...EFFECT_PROVIDERS,
      ...(input.effectProviders ?? []).filter((provide) => !EFFECT_PROVIDERS.includes(provide)),
    ]),
    combat: Object.freeze({
      start: input.combat?.start ?? DEFAULT_COMBAT_RULES.start,
      designated: input.combat?.designated ?? DEFAULT_COMBAT_RULES.designated,
      damage: input.combat?.damage ?? DEFAULT_COMBAT_RULES.damage,
      resolution: input.combat?.resolution ?? DEFAULT_COMBAT_RULES.resolution,
      end: input.combat?.end ?? DEFAULT_COMBAT_RULES.end,
    }),
    standardMoveDestinations: Object.freeze([
      ...(input.standardMoveDestinations ?? STANDARD_MOVE_DESTINATIONS),
    ]),
    decisionKinds: extend("Decision kind", DECISION_KINDS, input.decisionKinds),
    decisionContinuations: extend(
      "Decision continuation",
      BUILT_IN_CONTINUATIONS,
      input.decisionContinuations,
    ),
    stepHandlers: extend("Step handler", STEP_HANDLERS, input.stepHandlers),
    costPayer: input.costPayer ?? DEFAULT_COST_PAYER,
    weaponmasterEquipPayable,
    battlefieldChoices: extend("Battlefield choice", BATTLEFIELD_CHOICES, input.battlefieldChoices),
    replacementKinds: extend("Replacement kind", REPLACEMENT_KINDS, input.replacementKinds),
    showdown: Object.freeze({
      start: input.showdown?.start ?? DEFAULT_SHOWDOWN_RULES.start,
    }),
    scoring: Object.freeze({
      conquer: input.scoring?.conquer ?? DEFAULT_SCORING_RULES.conquer,
      hold: input.scoring?.hold ?? DEFAULT_SCORING_RULES.hold,
    }),
    // The built-in hooks once, even if `input` lists them again.
    onDeath: Object.freeze([
      ...DEATH_HOOKS,
      ...(input.onDeath ?? []).filter((hook) => !DEATH_HOOKS.includes(hook)),
    ]),
  });
}
