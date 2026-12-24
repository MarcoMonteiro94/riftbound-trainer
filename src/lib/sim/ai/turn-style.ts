/**
 * #1476: a parte da nota do planejador que dá estilo ao bot. São trocas contra os
 * pontos e o campo (guardar Energy, não se expor, defender, arriscar), não um
 * reforço do que a nota já paga. Todo peso é 0 por padrão: a nota não muda.
 *
 * Lê só o que é público para o assento (tabuleiro, Bases, a própria mão).
 */
import {
  cardInstanceId,
  getMight,
  opponentOf,
  timingOf,
  type BattlefieldState,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { canonicalPayment, runesOf } from "@/lib/sim/engine/payment";

export interface StyleWeights {
  /** Por Energy guardada para uma carta [Action]/[Reaction] da mão. */
  readonly reserve: number;
  /** Penalidade por Might nossa num campo que o oponente consegue tomar. */
  readonly caution: number;
  /** Por Might inimiga que um campo nosso consegue segurar. */
  readonly guard: number;
  /** Por Might nossa levada para lutar num campo com unidades inimigas. */
  readonly risk: number;
}

export const NEUTRAL_STYLE_WEIGHTS: StyleWeights = Object.freeze({
  reserve: 0,
  caution: 0,
  guard: 0,
  risk: 0,
});

function unitsOf(
  state: GameState,
  defs: CardDefinitionMap,
  ids: readonly CardInstanceId[],
  seat: Seat,
): CardInstanceId[] {
  return ids.filter((id) => {
    const card = state.cards[id];
    if (!card || card.controller !== seat) return false;
    return card.token === true || defs[card.defId]?.type === "unit";
  });
}

/** Energy que ainda pode pagar uma carta fora do timing normal, limitada ao custo dela. */
function heldEnergy(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number {
  let best = 0;
  for (const id of state.players[seat].hand) {
    const card = state.cards[id];
    const def = card === undefined ? undefined : defs[card.defId];
    if (def === undefined || def.energyCost <= best) continue;
    if (timingOf(state, defs, id, rules.effectProviders) === "normal") continue;
    const cost = { energy: def.energyCost, power: def.powerCost };
    if (canonicalPayment(state, seat, cost, defs, def.domains) === null) continue;
    best = def.energyCost;
  }
  if (best === 0) return 0;
  const ready = runesOf(state, seat, defs).filter((rune) => !rune.exhausted).length;
  return Math.min(best, ready + (state.runePools[seat]?.energy ?? 0));
}

/** Nota de estilo da posição no fim do turno de `seat`. */
export function styleValue(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
  weights: StyleWeights,
): number {
  if (state.status.kind === "finished") return 0;
  let value = 0;
  if (weights.reserve !== 0) value += weights.reserve * heldEnergy(state, seat, defs, rules);
  if (weights.caution === 0 && weights.guard === 0) return value;
  const foe = opponentOf(seat);
  const might = (ids: readonly CardInstanceId[]) =>
    ids.reduce((sum, id) => sum + Math.max(0, getMight(state, defs, id, rules.effectProviders)), 0);
  const reach = might(unitsOf(state, defs, state.players[foe].base, foe));
  for (const field of state.battlefields) {
    const mine = unitsOf(state, defs, field.units, seat);
    if (mine.length === 0) continue;
    const threat = reach + might(unitsOf(state, defs, field.units, foe));
    if (threat === 0) continue;
    const held = might(mine);
    const toll = mine.reduce((sum, id) => {
      const damage = state.cards[id]!.damage;
      return sum + Math.max(1, might([id]) - damage);
    }, 0);
    if (threat >= toll) value -= weights.caution * held;
    else if (field.controller === seat) value += weights.guard * threat;
  }
  return value;
}

/** Might de um Standard Move para um campo que `wanted` aceita; 0 para o resto. */
function movedMight(
  view: GameState,
  intent: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
  wanted: (field: BattlefieldState) => boolean,
): number {
  if (intent.type !== "standardMove" || intent.destination.kind !== "battlefield") return 0;
  const { id } = intent.destination;
  const field = view.battlefields.find((candidate) => candidate.card === id);
  if (field === undefined || !wanted(field)) return 0;
  return intent.unitIds.reduce(
    (sum, unit) =>
      sum + Math.max(0, getMight(view, defs, cardInstanceId(unit), rules.effectProviders)),
    0,
  );
}

/** Might levada para lutar num campo com unidades inimigas. */
export function riskMight(
  view: GameState,
  intent: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number {
  const foe = opponentOf(intent.seat);
  return movedMight(
    view,
    intent,
    defs,
    rules,
    (field) => unitsOf(view, defs, field.units, foe).length > 0,
  );
}

/** Might levada para um campo nosso (reforço). */
export function guardMight(
  view: GameState,
  intent: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number {
  return movedMight(view, intent, defs, rules, (field) => field.controller === intent.seat);
}
