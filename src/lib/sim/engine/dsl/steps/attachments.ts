import { produce, type Draft } from "immer";
import { removePower, totalCost } from "../../costs";
import { isIllegalIntentError, rejecter } from "../../errors";
import { decisionPayment } from "../../payment";
import { playTiming } from "../../play";
import { activatePayWith } from "../../rune-abilities";
import { spendContext } from "../../runes";
import { keywordsOf } from "../../keywords";
import { markCleanup } from "../../cleanup";
import { addEffect } from "../../layers";
import {
  chainItemId,
  isUnitLike,
  type CardInstanceId,
  type ChainItem,
  type GameState,
} from "../../types";
import { detachCard, locateCard, moveCard } from "../../zones";
import { ATTACHED_DURATION, type CopyDuration } from "../duration";
import { equipAbilities } from "../equipment";
import { activeEffects, inactiveEquipCosts } from "../passives";
import { COST_EFFECTS } from "../../effect-filters";
import type { BoundRef } from "../amount";
import type { StepEnv, StepHandler } from "../interpreter";
import { boardObjects, type ObjectRef } from "./status";

type AttachmentRef = "self" | BoundRef;

interface AttachStep {
  readonly kind: "attach";
  readonly card: AttachmentRef;
  readonly to: AttachmentRef;
}

interface DetachStep {
  readonly kind: "detach";
  readonly card: AttachmentRef;
}

interface WeaponmasterStep {
  readonly kind: "weaponmaster";
  readonly card: BoundRef;
}

/**
 * Svellsongur: copy the rules text of unit `from` into the Effect Text of the
 * attached Equipment `target` for `duration` (default: while attached).
 */
export interface CopyRulesTextStep {
  readonly kind: "copyRulesText";
  readonly target: ObjectRef;
  readonly from: ObjectRef;
  readonly duration?: CopyDuration;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    attach: AttachStep;
    detach: DetachStep;
    weaponmaster: WeaponmasterStep;
    copyRulesText: CopyRulesTextStep;
  }
}

function idsOf(ref: AttachmentRef, { frame }: StepEnv): readonly CardInstanceId[] {
  if (ref === "self") return frame.source ? [frame.source] : [];
  const value = frame.bindings[ref.bound] ?? frame.targets[ref.bound];
  if (typeof value === "object") return value;
  // Effect Text linked to an Equipment (136, 395): `linkSource` is the gear that supplied it (#777).
  if (ref.bound === "linkSource" && frame.linkSource !== undefined) return [frame.linkSource];
  return [];
}

function attach(
  draft: Draft<GameState>,
  id: CardInstanceId,
  top: CardInstanceId,
  env: StepEnv,
): boolean {
  const card = draft.cards[id];
  const unit = draft.cards[top];
  if (!card || !unit || card.attachedTo === top || id === top) return false;
  if (
    env.ctx.defs[card.defId]?.type !== "gear" ||
    !isUnitLike(draft as GameState, env.ctx.defs[unit.defId], top)
  )
    return false;
  const from = locateCard(draft as GameState, id);
  const to = locateCard(draft as GameState, top);
  if (from?.zone !== "base" && from?.zone !== "battlefield") return false;
  if (to?.zone !== "base" && to?.zone !== "battlefield") return false;
  detachCard(draft, id);
  card.attachedTo = top;
  card.attachedTurn = draft.turn.number;
  (unit.attachments ??= []).push(id);
  if (to.zone === "base" && (from.zone !== "base" || from.seat !== to.seat)) {
    moveCard(draft, id, { zone: "base", seat: to.seat });
  }
  if (
    to.zone === "battlefield" &&
    (from.zone !== "battlefield" || from.battlefield !== to.battlefield)
  ) {
    moveCard(draft, id, { zone: "battlefield", battlefield: to.battlefield, slot: "gear" });
  }
  markCleanup(draft, "effectsChanged");
  env.ctx.events.push({
    kind: "attached",
    card: id,
    unit: top,
    seat: draft.cards[top]!.controller,
  });
  return true;
}

const attachHandler: StepHandler<AttachStep> = {
  run(draft, step, env) {
    const [top] = idsOf(step.to, env);
    if (!top) return { did: false };
    const changed = idsOf(step.card, env).filter((id) => attach(draft, id, top, env));
    return { did: changed.length > 0, value: changed };
  },
};

const detachHandler: StepHandler<DetachStep> = {
  run(draft, step, env) {
    const changed = idsOf(step.card, env).filter((id) => detachCard(draft, id));
    if (changed.length) markCleanup(draft, "effectsChanged");
    return { did: changed.length > 0, value: changed };
  },
};

/**
 * #787: whether `equipmentId` has an Equip cost that can be paid through
 * Weaponmaster for the source Unit of `env` (821.1.c): the legality of each
 * option of a Weaponmaster choice, asked when the trigger is finalized.
 */
export function weaponmasterEquipPayable(
  state: GameState,
  equipmentId: CardInstanceId,
  env: StepEnv,
  baseItem: ChainItem,
): boolean {
  return (weaponmasterCosts(state, equipmentId, env, baseItem)?.costs.length ?? 0) > 0;
}

/** 821.1.c: calculate Equip's cost without activating it or targeting the Unit. */
function weaponmasterPayment(state: GameState, step: WeaponmasterStep, env: StepEnv) {
  const [id] = idsOf(step.card, env);
  if (!id) return null;
  return weaponmasterCosts(state, id, env);
}

function weaponmasterCosts(
  state: GameState,
  id: CardInstanceId,
  env: StepEnv,
  baseItem?: ChainItem,
) {
  const top = env.frame.source;
  if (!top || id === top) return null;
  const card = state.cards[id];
  const unit = state.cards[top];
  const { defs, rules } = env.ctx;
  const payer = env.frame.controller;
  if (!card || card.attachedTo === top || card.controller !== payer || !unit) return null;
  if (!isUnitLike(state, defs[unit.defId], top) || defs[card.defId]?.type !== "gear") return null;
  const atLocation = (ref: CardInstanceId) => {
    const where = locateCard(state, ref);
    return where?.zone === "base" || where?.zone === "battlefield";
  };
  if (!atLocation(id) || !atLocation(top)) return null;

  const abilities = equipAbilities(keywordsOf(state, defs, id, rules.effectProviders));
  const effects = [
    ...activeEffects(state, defs, rules.effectProviders, COST_EFFECTS),
    ...inactiveEquipCosts(state, defs, id),
  ];
  const paymentEnv = {
    ...env,
    frame: { ...env.frame, source: id },
    evalCtx: { ...env.evalCtx, source: id },
  };
  const base =
    baseItem ?? state.chain.items.find((candidate) => candidate.id === state.chain.resolvingItem);
  const costs = abilities.flatMap((ability) => {
    const item: ChainItem = {
      ...(base ?? {
        id: chainItemId("weaponmaster"),
        kind: "ability" as const,
        controller: payer,
        status: "pending" as const,
        payload: { type: "ability" },
      }),
      kind: "ability",
      abilityId: ability.id,
      controller: payer,
      sourceId: id,
      frame: { ...paymentEnv.frame, targets: {} },
    };
    const total = totalCost(
      state,
      item,
      {
        baseCost: {
          energy: ability.cost.energy ?? 0,
          power: ability.cost.power ?? [],
        },
      },
      effects,
      { defs, providers: rules.effectProviders, equipTarget: top },
    );
    // 821.1.c, 821.1.c.3: Weaponmaster reduces the Equip cost by one Power of
    // any domain ([A]); an Equip cost with no Power is paid in full.
    const power = removePower(total.power, 1);
    if (
      ability.cost.payAny ||
      ability.cost.discard ||
      ability.cost.killSelf ||
      ability.cost.recycleSelf
    )
      return [];
    const cost = { ...ability.cost, energy: total.energy, power };
    if (rules.costPayer.canPay(state, cost, payer, paymentEnv)) return [{ cost, payWith: [] }];
    // The pool lacks it: the ready runes pay what is missing, as on a `playCard` (357.1.a, 430.3).
    const payWith = decisionPayment(
      state,
      payer,
      { energy: total.energy, power },
      defs,
      defs[card.defId]?.domains ?? [],
      rules,
      spendContext(state, { kind: "other" }),
    );
    if (payWith === null || payWith.length === 0) return [];
    const timing = playTiming(state, payer);
    try {
      const preview = produce(state, (copy) => {
        activatePayWith(copy, payer, payWith, timing, { defs, rules, reject: rejecter(null) });
      });
      return rules.costPayer.canPay(preview, cost, payer, paymentEnv) ? [{ cost, payWith }] : [];
    } catch (error) {
      if (isIllegalIntentError(error)) return [];
      throw error;
    }
  });
  return { id, top, payer, paymentEnv, costs };
}

function payAndAttach(
  draft: Draft<GameState>,
  step: WeaponmasterStep,
  env: StepEnv,
  index?: number,
) {
  const payment = weaponmasterPayment(draft as GameState, step, env);
  if (!payment?.costs.length) return { did: false } as const;
  if (index === undefined && payment.costs.length > 1) {
    return { ask: { kind: "chooseNumber", min: 1, max: payment.costs.length } } as const;
  }
  const option = payment.costs[(index ?? 1) - 1];
  if (!option) return { did: false } as const;
  const { cost, payWith } = option;
  const { defs, rules } = env.ctx;
  if (payWith.length > 0) {
    activatePayWith(draft, payment.payer, payWith, playTiming(draft as GameState, payment.payer), {
      defs,
      rules,
      reject: rejecter(null),
    });
  }
  rules.costPayer.pay(draft, cost, payment.payer, payment.paymentEnv);
  return { did: attach(draft, payment.id, payment.top, env) };
}

const weaponmasterHandler: StepHandler<WeaponmasterStep> = {
  run: payAndAttach,
  resume(draft, step, answer, env) {
    return payAndAttach(draft, step, env, Number(answer));
  },
};

const copyRulesText: StepHandler<CopyRulesTextStep> = {
  run(draft, step, env) {
    const state = draft as GameState;
    const models = boardObjects(state, step.from, env);
    const model = models.length === 1 ? models[0] : undefined;
    if (model === undefined) return { did: false, value: [] };
    const modelDef = env.ctx.defs[state.cards[model]!.defId];
    if (modelDef === undefined || !isUnitLike(state, modelDef, model)) {
      return { did: false, value: [] };
    }
    const abilities = modelDef.abilities ?? [];
    const copied: CardInstanceId[] = [];
    const sourceId = env.frame.source ?? undefined;
    const duration = step.duration ?? ATTACHED_DURATION;
    for (const target of boardObjects(state, step.target, env)) {
      const targetDef = env.ctx.defs[state.cards[target]!.defId];
      if (targetDef?.type !== "gear") continue;
      const effectSource = sourceId ?? target;
      if (duration === ATTACHED_DURATION) {
        const attachedTo = draft.cards[effectSource]?.attachedTo;
        if (attachedTo === undefined) continue;
        if (effectSource !== target && attachedTo !== target) continue;
      }
      addEffect(
        draft,
        env.ctx.defs,
        {
          sourceId: effectSource,
          target,
          op: { kind: "copyText", abilities },
          duration,
        },
        env.ctx.rules.effectProviders,
      );
      copied.push(target);
    }
    return { did: copied.length > 0, value: copied };
  },
};

export const ATTACHMENT_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  attach: attachHandler as StepHandler,
  detach: detachHandler as StepHandler,
  weaponmaster: weaponmasterHandler as StepHandler,
  copyRulesText: copyRulesText as StepHandler,
});
