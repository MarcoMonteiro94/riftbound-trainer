/**
 * The keywords that trigger outside Combat: Deathknell (808), Vision (817),
 * Temporary (816) and Deploy's Hold trigger (830). Each instance becomes a synthetic `TriggeredAbility`
 * (`derivedAbilities`), with no script of its own on the card:
 *
 * - Deathknell: "When I die, [Effect]" (808.1.c); the [Effect] is the
 *   `KeywordInstance.ability`. Each instance triggers separately (808.2). It
 *   does not go through the event matching of `collectTriggers`: the death
 *   hook (`DEATHKNELL_HOOK`, in `EngineRules.onDeath`) reads the unit's
 *   keywords while it is still on the board (429.1.a.1.b, the look-back of
 *   383.2.c.3), granted ones included, and queues the triggers in
 *   `GameState.pendingTriggers`.
 * - Vision: "When this is played, [Predict]" (817.1.b), a Play Effect
 *   (383.4.a) that Predicts 1 (437). Several instances trigger separately
 *   (817.2).
 * - Temporary: "At the start of this permanent's controller's Beginning
 *   Phase, before scoring, kill this" (816.1.b). It triggers on the
 *   `stepStarted` of its controller's Beginning Step, before the Scoring Step
 *   (315.2); it is redundant (816.2), so granted twice it triggers once.
 * - Deploy: "When an opponent holds here, kill this" (830.1.b), on a `scored`
 *   Hold of the battlefield the permanent is at. Redundant (830.2). Its other
 *   parts (where it is played, no recall) are `locations.ts` and the Cleanup.
 *
 * - Hunt: "When I conquer or hold, my controller gains X XP" (823.1.c.1), a
 *   Conquer and a Hold Effect (823.1.b) on the `scored` event of the units
 *   there. The Hunt Value is the sum of the instances (823.2).
 * - Disarm: "When I attack, give an enemy unit here -X Might this turn"
 *   (831.1.d), an Attack Trigger (831.1.b) that chooses its target when it is
 *   put on the chain. However many instances, it triggers once with the sum
 *   (831.1.d.1, 831.2).
 *
 * Vision, Temporary, Deploy, Hunt and Disarm join `collectTriggers` (`triggers.ts`) only for the
 * events they name (`KEYWORD_TRIGGER_EVENTS`), so the keywords of every
 * object are not computed on every event.
 *
 * The derived ability travels in the `PendingTrigger` and in the chain item's
 * payload (`ability`): a granted keyword is gone with its source, and the item
 * still needs it to resolve.
 */

import type { Draft } from "immer";
import { isOnBoard, killUnits, type DeathHook } from "../damage";
import { InternalEngineError } from "../errors";
import { KEYWORDS, keywordsOf } from "../keywords";
import type { EffectProvider } from "../layers";
import type { CardDefinitionMap, CardInstanceId, GameEvent, GameState } from "../types";
import type { TriggeredAbility } from "./ability";
import type { StepHandler } from "./interpreter";
import type { KeywordId, KeywordInstance } from "./keyword";
import { evaluateCondition, type EvalContext } from "./evaluate";
import { activeEffects, isInactive } from "./passives";
import { ADDITIONAL_TRIGGER_EFFECTS } from "../effect-filters";
import { locationOf } from "../query";
import { isKeywordTriggerSuppressed } from "../restrictions";

/* ---------------------------------------------------------------- */
/*  The step Temporary kills with                                   */
/* ---------------------------------------------------------------- */

/**
 * "Kill this" (816.1.b): kills the effect's source (429.1) if it is still the
 * same object on the board. Only derived abilities use it; card scripts get
 * the targeted `kill` of the DSL ↔ F2 bridge (#68), so the script schema does
 * not accept it.
 */
export interface KillThisStep {
  readonly kind: "killThis";
}

declare module "./step" {
  interface StepKinds {
    killThis: KillThisStep;
  }
}

const killThis: StepHandler<KillThisStep> = {
  run: (draft, _step, env) => {
    const source = env.frame.source;
    if (source === null || !isOnBoard(draft as GameState, source)) return { did: false };
    const executed = killUnits(
      draft,
      [source],
      // 429.5: the kill is attributed to the ability's source.
      { cause: "instruction", attributedTo: source, rules: env.ctx.rules, defs: env.ctx.defs },
      env.ctx.events,
    );
    return { did: executed.some(({ cards }) => cards.length > 0) };
  },
};

/** The step handlers of the derived abilities, built into `STEP_HANDLERS`. */
export const KEYWORD_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  killThis: killThis as StepHandler,
});

/* ---------------------------------------------------------------- */
/*  Derived abilities                                               */
/* ---------------------------------------------------------------- */

/** The keywords that become triggered abilities here. */
export const TRIGGERED_KEYWORDS = [
  "deathknell",
  "vision",
  "temporary",
  "deploy",
  "hunt",
  "disarm",
] as const satisfies readonly KeywordId[];

type TriggeredKeyword = (typeof TRIGGERED_KEYWORDS)[number];

/** The events whose triggers `collectTriggers` reads from keywords (Vision, Temporary, Deploy). */
export const KEYWORD_TRIGGER_EVENTS: ReadonlySet<GameEvent["kind"]> = new Set([
  "cardResolved",
  "stepStarted",
  "scored",
  "combatStarted",
  "unitDesignated",
]);

/** The id of the `index`-th derived ability of `keyword` (stable while the keywords are). */
function derivedId(keyword: TriggeredKeyword, index: number): string {
  return `kw:${keyword}:${index}`;
}

/** The keyword a derived ability id names (`kw:<keyword>:<n>`), or null for any other id. */
export function derivedKeywordOf(id: string): TriggeredKeyword | null {
  if (!id.startsWith("kw:")) return null;
  const keyword = id.split(":")[1] ?? "";
  return isTriggeredKeyword(keyword as KeywordId) ? (keyword as TriggeredKeyword) : null;
}

function isTriggeredKeyword(id: KeywordId): id is TriggeredKeyword {
  return (TRIGGERED_KEYWORDS as readonly KeywordId[]).includes(id);
}

/** 823.2, 831.2: the value of a summing keyword's instance (its default when it has none). */
function summedValue(instance: KeywordInstance): number {
  if (typeof instance.value === "number") return instance.value;
  if (instance.value === undefined) return KEYWORDS[instance.id].defaultValue ?? 1;
  throw new InternalEngineError(`[${instance.id}] of a sum keyword has a cost, not a number`);
}

/** The synthetic ability of one instance of a keyword that triggers. */
function deriveOne(instance: KeywordInstance, id: string, total: number): TriggeredAbility {
  switch (instance.id) {
    case "deathknell": {
      // 808.1.c: "When I die, [Effect]". The script gives the effect as a
      // triggered ability (the schema requires it); the trigger is the keyword's.
      const ability = instance.ability;
      if (ability?.kind !== "triggered") {
        throw new InternalEngineError("[Deathknell] needs a triggered ability with its effect");
      }
      return {
        ...ability,
        id,
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          // "If I was [Mighty]" (383.2.c.3): the condition is read while the
          // unit is still on the board, in the death hook below.
          ...(ability.trigger.condition === undefined
            ? {}
            : { condition: ability.trigger.condition }),
        },
      };
    }
    case "vision":
      // 817.1.b: "When this is played, [Predict]" (437: Predict 1).
      return {
        id,
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "predict", amount: 1 },
      };
    case "temporary":
      // 816.1.b: at the start of the controller's Beginning Phase, before
      // scoring: the Beginning Step (315.2.a), which comes before the Scoring Step.
      return {
        id,
        kind: "triggered",
        trigger: { event: "stepStarted", phase: "beginning", step: "beginning", player: "you" },
        effect: { kind: "killThis" },
      };
    case "deploy":
      // 830.1.b: "When an opponent holds here, kill this".
      return {
        id,
        kind: "triggered",
        trigger: { event: "scored", method: "hold", player: "opponent", here: true },
        effect: { kind: "killThis" },
      };
    case "hunt":
      // 823.1.c.1: both a Conquer and a Hold Effect, so no `method` (a Score is one or the other).
      return {
        id,
        kind: "triggered",
        trigger: { event: "scored", filter: { self: true } },
        effect: { kind: "gainXp", amount: total },
      };
    case "disarm":
      // 831.1.d: "When I attack, give an enemy unit here -X Might this turn".
      return {
        id,
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy", location: "here" },
              count: { exact: 1 },
              bind: "disarmed",
            },
            {
              kind: "giveMight",
              target: { bound: "disarmed" },
              amount: -total,
              duration: "thisTurn",
            },
          ],
        },
      };
    default:
      throw new InternalEngineError(`[${instance.id}] does not trigger`);
  }
}

/**
 * The triggered abilities that `keywords` (already stacked, `keywordsOf`)
 * give: one per instance of Deathknell and Vision (808.2, 817.2), one for
 * Temporary, Deploy, Hunt and Disarm however many times they are there (816.2,
 * 830.2; 823.2 and 831.2 sum the values). Ids are
 * `kw:<keyword>:<n>`, numbered per keyword. Other keywords give none. Pure.
 */
export function derivedAbilities(keywords: readonly KeywordInstance[]): TriggeredAbility[] {
  const seen = new Map<TriggeredKeyword, number>();
  const totals = new Map<KeywordId, number>();
  for (const instance of keywords) {
    if (KEYWORDS[instance.id].stacking === "sum") {
      totals.set(instance.id, (totals.get(instance.id) ?? 0) + summedValue(instance));
    }
  }
  const abilities: TriggeredAbility[] = [];
  for (const instance of keywords) {
    const keyword = instance.id;
    if (!isTriggeredKeyword(keyword)) continue;
    const index = seen.get(keyword) ?? 0;
    // 816.2, 830.2: redundant even if a caller did not stack the keywords. 823.2, 831.2:
    // Hunt and Disarm sum into one ability.
    const once = ["temporary", "deploy", "hunt", "disarm"].includes(keyword);
    if (once && index > 0) continue;
    seen.set(keyword, index + 1);
    abilities.push(deriveOne(instance, derivedId(keyword, index), totals.get(keyword) ?? 0));
  }
  return abilities;
}

/**
 * The derived abilities of `id` now, from its printed and granted keywords
 * (801.3). Empty for a card without a definition.
 */
export function keywordAbilitiesOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  providers: readonly EffectProvider[],
): TriggeredAbility[] {
  const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
  if (!card || !Object.hasOwn(defs, card.defId)) return [];
  return derivedAbilities(keywordsOf(state, defs, id, providers));
}

/* ---------------------------------------------------------------- */
/*  Deathknell: the death hook (429.1.a.1.b)                        */
/* ---------------------------------------------------------------- */

/**
 * 808: right before a unit leaves the board, each of its Deathknell
 * instances triggers (808.2), controlled by the unit's controller (383.3.d).
 * The keywords are read now, with the unit still there (383.2.c.3), so a
 * granted Deathknell counts. The triggers wait in `pendingTriggers` and go
 * on the chain like any other (383.3). Without the definitions it does
 * nothing (`KillOptions.defs`).
 */
export const DEATHKNELL_HOOK: DeathHook = (draft, death, _events, ctx) => {
  if (ctx.defs === undefined) return;
  const state = draft as GameState;
  const unit = death.unit;
  if (isInactive(state, unit)) return;
  const card = state.cards[unit]!;
  const abilities = keywordAbilitiesOf(state, ctx.defs, unit, ctx.rules.effectProviders).filter(
    (ability) => ability.trigger.event === "unitKilled",
  );
  const sourceLocation = locationOf(state, unit);
  if (
    abilities.length > 0 &&
    isKeywordTriggerSuppressed(
      state,
      ctx.defs,
      card.controller,
      sourceLocation,
      "deathknell",
      ctx.rules.effectProviders,
    )
  ) {
    return;
  }
  const dyingField = sourceLocation?.kind === "battlefield" ? sourceLocation.id : undefined;
  let extraOccurrences = 0;
  if (abilities.length > 0) {
    for (const effect of activeEffects(
      state,
      ctx.defs,
      ctx.rules.effectProviders,
      ADDITIONAL_TRIGGER_EFFECTS,
    )) {
      if (
        effect.op.kind !== "additionalTrigger" ||
        effect.op.keyword !== "deathknell" ||
        effect.target !== card.controller
      ) {
        continue;
      }
      if (effect.op.at === "here") {
        const at = locationOf(state, effect.sourceId);
        const field = at?.kind === "battlefield" ? at.id : undefined;
        if (dyingField === undefined || field !== dyingField) continue;
      }
      extraOccurrences += effect.op.amount ?? 1;
    }
  }
  for (const ability of abilities) {
    if (ability.trigger.condition !== undefined) {
      const evalCtx: EvalContext = {
        defs: ctx.defs,
        rules: ctx.rules,
        source: unit,
        controller: card.controller,
        bindings: {},
      };
      if (!evaluateCondition(state, ability.trigger.condition, evalCtx)) continue;
    }
    for (let occurrence = 0; occurrence < 1 + extraOccurrences; occurrence += 1) {
      const id = `tr${draft.nextInstance}`;
      draft.nextInstance += 1;
      draft.pendingTriggers.push({
        id,
        controller: card.controller,
        sourceId: unit,
        defId: card.defId,
        abilityId: ability.id,
        ability,
        ...(sourceLocation === null ? {} : { sourceLocation }),
      } as Draft<GameState["pendingTriggers"][number]>);
    }
  }
};
