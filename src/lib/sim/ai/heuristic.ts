import {
  allEffects,
  cardInstanceId,
  getMight,
  keywordsOf,
  ASSIGN_COMBAT_DAMAGE,
  nextInt,
  objectsMatching,
  opponentOf,
  type BattlefieldState,
  type CardDefinition,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type EvalContext,
  type IntentInput,
  type ObjectFilter,
  type ObjectRef,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { evaluateCondition } from "@/lib/sim/engine/dsl/evaluate";
import { MIGHT_EFFECTS } from "@/lib/sim/engine/effect-filters";
import { modeStepOf } from "@/lib/sim/engine/dsl/modes";
import { actionOfBound, effectOfItem } from "@/lib/sim/engine/dsl/targets";
import { canonicalPayment, runesOf } from "@/lib/sim/engine/payment";
import { hasRestriction } from "@/lib/sim/engine/restrictions";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { tokenDefinitionId } from "@/lib/sim/engine/dsl/token";
import type { Bot, BotInput } from "./bot";
import {
  bestCombatValue,
  candidatesFor,
  combatField,
  combatValue,
  mightSpell,
  playableInCombat,
  withPendingSpells,
  type MightSpell,
} from "./combat-spells";

export interface HeuristicWeights {
  readonly point: number;
  readonly conquer: number;
  readonly hold: number;
  readonly unit: number;
  readonly energy: number;
  readonly power: number;
  readonly damageTrade: number;
  readonly unusedEnergy: number;
  readonly reaction: number;
}

export const DEFAULT_HEURISTIC_WEIGHTS: HeuristicWeights = Object.freeze({
  point: 5,
  conquer: 5,
  hold: 5,
  unit: 1,
  energy: 0.35,
  power: 0.8,
  damageTrade: 1,
  unusedEnergy: 0.1,
  reaction: 2,
});

interface Unit {
  readonly id: CardInstanceId;
  readonly friendly: boolean;
  readonly might: number;
  readonly lethal: number;
}

function definition({ view, defs }: BotInput, id: string | undefined) {
  const card = id === undefined ? undefined : view.cards[cardInstanceId(id)];
  return card && defs[card.defId];
}

function readUnit(
  input: BotInput,
  id: CardInstanceId,
  effects?: readonly ContinuousEffect[],
): Unit {
  const card = input.view.cards[id]!;
  const might = getMight(input.view, input.defs, id, input.rules.effectProviders, effects);
  return {
    id,
    friendly: card.controller === input.seat,
    might: Math.max(0, might),
    lethal: Math.max(1, might - card.damage),
  };
}

function sumMight(units: readonly Unit[]): number {
  return units.reduce((total, unit) => total + unit.might, 0);
}

/** Estimate casualties with lethal-first damage, prioritizing cheap kills. */
function casualties(units: readonly Unit[], damage: number): Unit[] {
  const killed: Unit[] = [];
  for (const unit of [...units].sort((a, b) => a.lethal - b.lethal)) {
    if (damage < unit.lethal) break;
    killed.push(unit);
    damage -= unit.lethal;
  }
  return killed;
}

function holdValue(units: readonly Unit[], weights: HeuristicWeights): number {
  return units.length ? weights.hold + Math.min(sumMight(units), 10) * 0.2 : 0;
}

function captureValue(input: BotInput, field: BattlefieldState, weights: HeuristicWeights): number {
  const { view, seat } = input;
  const scored = view.scoredThisTurn[seat];
  if (scored.includes(field.card)) return weights.conquer;
  if (view.players[seat].points < view.victoryScore - 1) return weights.conquer + weights.point;
  const winning = view.battlefields.every(
    (other) => other === field || scored.includes(other.card),
  );
  return weights.conquer + (winning ? weights.point * 10 : 0);
}

function fieldDelta(
  input: BotInput,
  field: BattlefieldState,
  before: readonly Unit[],
  after: readonly Unit[],
  weights: HeuristicWeights,
): number {
  const friends = after.filter((unit) => unit.friendly);
  const enemies = after.filter((unit) => !unit.friendly);
  if (field.controller === input.seat) {
    return (
      holdValue(friends, weights) -
      holdValue(
        before.filter((unit) => unit.friendly),
        weights,
      )
    );
  }
  if (friends.length === 0) return 0;
  if (enemies.length === 0) return captureValue(input, field, weights);

  const losses = casualties(friends, sumMight(enemies));
  const kills = casualties(enemies, sumMight(friends));
  const trade =
    (sumMight(kills) + kills.length - sumMight(losses) - losses.length) * weights.damageTrade;
  const takesControl = kills.length === enemies.length && losses.length < friends.length;
  return trade + (takesControl ? captureValue(input, field, weights) : -weights.hold);
}

/**
 * Copy only the public unit layout for a placement or Standard Move. Estimates
 * stop at combat and control: a projection cannot execute engine transitions,
 * which can mint IDs, reveal cards or resume private continuations.
 */
function placement(
  input: BotInput,
  board: ReadonlyMap<CardInstanceId, readonly Unit[]>,
  arriving: readonly Unit[],
  destination: string | undefined,
  weights: HeuristicWeights,
): number {
  const moved = new Set(arriving.map((unit) => unit.id));
  let score = 0;
  for (const field of input.view.battlefields) {
    const before = board.get(field.card)!;
    const after = before.filter((unit) => !moved.has(unit.id));
    if (destination === field.card) after.push(...arriving);
    if (after.length !== before.length || destination === field.card) {
      score += fieldDelta(input, field, before, after, weights);
    }
  }
  return score;
}

/** Whether an amount is a known negative number (`-N` or `{ negate }`). */
function isNegativeAmount(amount: unknown): boolean {
  if (typeof amount === "number") return amount < 0;
  return typeof amount === "object" && amount !== null && "negate" in amount;
}

/** Whether `step` is a buff toward its target, chosen by its kind and the amount's sign. */
function buffsTarget(step: Step | undefined): boolean {
  if (step === undefined) return false;
  switch (step.kind) {
    case "buff":
    case "attach":
    case "heal":
    case "ready":
    case "prevent":
    case "grantKeyword":
    case "grantKeywordsFrom":
    case "raiseMightTo":
    case "double":
      return true;
    case "giveMight":
    case "addCounter":
      return !isNegativeAmount(step.amount);
    case "sequence":
      return step.steps.some(buffsTarget);
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      return buffsTarget(step.step);
    case "doThisWhen":
      return step.branches.some((branch) => buffsTarget(branch.step));
    case "if":
    case "ifYouDid":
      return buffsTarget(step.then) || buffsTarget(step.else);
    case "chooseMode":
      return step.modes.some(buffsTarget);
    case "doModes":
      return step.modes.some((mode) => mode.some(buffsTarget));
    default:
      return false;
  }
}

/** All the `kind` steps inside `step` have a non-negative amount (dynamic amounts included). */
function amountsNonNegative(step: Step | undefined, kind: "giveMight" | "addCounter"): boolean {
  if (step === undefined) return true;
  switch (step.kind) {
    case kind:
      return !isNegativeAmount(step.amount);
    case "sequence":
      return step.steps.every((part) => amountsNonNegative(part, kind));
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      return amountsNonNegative(step.step, kind);
    case "doThisWhen":
      return step.branches.every((branch) => amountsNonNegative(branch.step, kind));
    case "if":
    case "ifYouDid":
      return amountsNonNegative(step.then, kind) && amountsNonNegative(step.else, kind);
    case "chooseMode":
      return step.modes.every((mode) => amountsNonNegative(mode, kind));
    case "doModes":
      return step.modes.every((mode) => mode.every((part) => amountsNonNegative(part, kind)));
    default:
      return true;
  }
}

/** Action steps that benefit the target chosen for the pending decision (#825). */
const SUPPORT_ACTIONS: ReadonlySet<string> = new Set([
  "buff",
  "giveMight",
  "grantKeyword",
  "grantKeywordsFrom",
  "attach",
  "heal",
  "ready",
  "prevent",
  "double",
  "raiseMightTo",
  "addCounter",
  // #1405: a looked-at card revealed and drawn.
  "draw",
  // #1504: Tornado Warrior.
  "empower",
]);

/** #1504: escolher é abrir mão da carta. Fora disso, a carta própria fora do jogo vem. */
const GIVE_UP_ACTIONS: ReadonlySet<string> = new Set([
  "recycle",
  "discard",
  "kill",
  "banish",
  "putOnDeck",
]);

/** The first step of `kind` in an effect, to know what happens to what is chosen. */
function findStep<K extends Step["kind"]>(
  step: Step | undefined,
  kind: K,
): Extract<Step, { kind: K }> | undefined {
  if (step?.kind === kind) return step as Extract<Step, { kind: K }>;
  switch (step?.kind) {
    case "sequence":
      return step.steps.map((part) => findStep(part, kind)).find((found) => found !== undefined);
    case "may":
    case "eachPlayer":
    case "payToDo":
    case "doThis":
      return findStep(step.step, kind);
    case "if":
    case "ifYouDid":
      return findStep(step.then, kind) ?? findStep(step.else, kind);
    default:
      return undefined;
  }
}

/**
 * #1405: whether the card picked to be banished and played can be paid for,
 * with the discount of the step that plays it. An unpaid card stays banished.
 */
function canPayPlay(input: BotInput, def: CardDefinition): boolean {
  const { chain } = input.view;
  // Promising Future asks both players, so the item may be the opponent's.
  const item = chain.items.find((entry) => entry.id === chain.resolvingItem);
  const effect = item && effectOfItem(input.view, item, input.defs);
  const cost = findStep(effect, "playCardFrom")?.cost;
  if (cost?.ignore?.all) return true;
  const { discount } = cost ?? {};
  const off = typeof discount?.amount === "number" ? discount.amount : 0;
  const energy = cost?.ignore?.energy
    ? 0
    : Math.max(0, def.energyCost - (discount?.component === "power" ? 0 : off));
  const power = cost?.ignore?.power ? [] : def.powerCost;
  return (
    canonicalPayment(input.view, input.seat, { energy, power }, input.defs, def.domains) !== null
  );
}

function topEffect(input: BotInput): Step | undefined {
  const { chain } = input.view;
  const item = chain.resolvingItem
    ? chain.items.find((item) => item.id === chain.resolvingItem)
    : chain.items.at(-1);
  return item?.controller === input.seat ? effectOfItem(input.view, item, input.defs) : undefined;
}

type StepFilters = Readonly<Record<string, ObjectFilter>>;

function chooseFilters(step: Step | undefined): Record<string, ObjectFilter> {
  if (step === undefined) return {};
  switch (step.kind) {
    case "choose":
      return { [step.bind]: step.filter };
    case "split":
      return { [step.bind]: step.filter };
    case "sequence":
      return step.steps.reduce<Record<string, ObjectFilter>>(
        (total, part) => ({ ...total, ...chooseFilters(part) }),
        {},
      );
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      return chooseFilters(step.step);
    case "doThisWhen":
      return step.branches.reduce<Record<string, ObjectFilter>>(
        (total, branch) => ({ ...total, ...chooseFilters(branch.step) }),
        {},
      );
    case "if":
    case "ifYouDid":
      return {
        ...chooseFilters(step.then),
        ...(step.else ? chooseFilters(step.else) : {}),
      };
    case "chooseMode":
      return step.modes.reduce<Record<string, ObjectFilter>>(
        (total, mode) => ({ ...total, ...chooseFilters(mode) }),
        {},
      );
    case "doModes":
      return step.modes.reduce<Record<string, ObjectFilter>>(
        (total, mode) =>
          mode.reduce<Record<string, ObjectFilter>>(
            (inner, part) => ({ ...inner, ...chooseFilters(part) }),
            total,
          ),
        {},
      );
    default:
      return {};
  }
}

function targetFilter(target: ObjectRef, filters: StepFilters): ObjectFilter | undefined {
  if (target === "self") return undefined;
  if (typeof target === "object" && "bound" in target) return filters[target.bound];
  return target;
}

/** Contexto para ler filtros e condições do assento do bot. */
function ownContext(input: BotInput): EvalContext {
  return {
    defs: input.defs,
    rules: input.rules,
    source: null,
    sourceType: "spell",
    controller: input.seat,
    bindings: {},
  };
}

function targetPresence(
  filter: ObjectFilter | undefined,
  input: BotInput,
  among?: ReadonlySet<CardInstanceId>,
): { readonly friendly: boolean; readonly enemy: boolean } | undefined {
  if (filter === undefined) return undefined;
  try {
    const ids = objectsMatching(input.view, filter, ownContext(input));
    let friendly = false;
    let enemy = false;
    for (const id of ids) {
      const card = input.view.cards[id];
      if (!card || (among && !among.has(id))) continue;
      if (card.controller === input.seat) friendly = true;
      else enemy = true;
    }
    return { friendly, enemy };
  } catch {
    return undefined;
  }
}

/** Small intent-level estimates for effects that cannot be simulated from the view. */
function effectValue(
  step: Step | undefined,
  input: BotInput,
  weights: HeuristicWeights = DEFAULT_HEURISTIC_WEIGHTS,
  filters: StepFilters = {},
): number {
  const known = { ...chooseFilters(step), ...filters };
  switch (step?.kind) {
    case "draw": {
      const amount = typeof step.amount === "number" ? step.amount : 1;
      const drawing = step.who === "opponent" ? opponentOf(input.seat) : input.seat;
      const remaining = input.view.players[drawing].mainDeck.length;
      const value = amount > remaining ? -1 : Math.min(amount, 3) * 2;
      return drawing === input.seat ? value : -value;
    }
    case "buff":
    case "giveMight":
    case "exhaust":
    case "stun":
      return 2;
    case "counter": {
      // #1489: pelo que o filtro deixa anular, não pelo topo da Chain (que pode ser uma
      // habilidade, com só a própria mágica por baixo).
      // Filtro só de inimigo dispensa a leitura (habilidade não é carta na view). Sem alvo
      // inimigo o desconto passa o que o resto da carta vale (o +Might do Riposte).
      const filter = targetFilter(step.target, known);
      const enemy =
        filter?.controller === "enemy" ||
        (targetPresence(filter, input)?.enemy ??
          input.view.chain.items.at(-1)?.controller === opponentOf(input.seat));
      return enemy ? 4 : OWN_COUNTER;
    }
    case "may":
      return Math.max(0, effectValue(step.step, input, weights, known));
    case "sequence":
      return step.steps.reduce(
        (total, part) => total + effectValue(part, input, weights, known),
        0,
      );
    case "chooseMode": {
      const values = step.modes
        .map((mode) => effectValue(mode, input, weights, known))
        .sort((a, b) => b - a);
      const count = Math.max(1, Math.min(step.count, values.length));
      return values.slice(0, count).reduce((total, value) => total + value, 0);
    }
    case "eachPlayer":
      return effectValue(step.step, input, weights, known);
    case "repeat": {
      const times = typeof step.times === "number" ? step.times : 1;
      return effectValue(step.step, input, weights, known) * Math.max(1, Math.min(times, 5));
    }
    case "payToDo":
      return effectValue(step.step, input, weights, known) - 0.5;
    case "ifYouDid":
      return Math.max(
        0,
        effectValue(step.then, input, weights, known),
        step.else ? effectValue(step.else, input, weights, known) : 0,
      );
    case "doThis":
      return effectValue(step.step, input, weights, known);
    case "doThisWhen":
      return step.branches.reduce(
        (best, branch) => Math.max(best, effectValue(branch.step, input, weights, known)),
        0,
      );
    case "doModes": {
      const pick = typeof step.pick === "number" ? step.pick : step.pick.upTo;
      const values = step.modes
        .map((mode) =>
          mode.reduce((total, part) => total + effectValue(part, input, weights, known), 0),
        )
        .sort((a, b) => b - a);
      return values
        .slice(0, Math.max(1, Math.min(pick, values.length)))
        .reduce((total, value) => total + value, 0);
    }
    case "if":
      return Math.max(
        0,
        effectValue(step.then, input, weights, known),
        step.else ? effectValue(step.else, input, weights, known) : 0,
      );
    case "createDelayed": {
      const ability = step.delayed.ability;
      if (ability.kind === "activated" || ability.kind === "triggered") {
        return Math.max(1, effectValue(ability.effect, input, weights, known));
      }
      return 1;
    }
    case "discard":
      return step.who === "opponent" ? 2 : -2;
    case "returnToHand": {
      const filter = targetFilter(step.target, known);
      const presence = targetPresence(filter, input);
      if (presence === undefined) return 2.5;
      if (filter?.zone === "trash") return presence.friendly ? 2.5 : 0;
      if (filter?.zone !== undefined && filter.zone !== "board")
        return presence.friendly || presence.enemy ? 1 : 0;
      return presence.enemy ? 2.5 : 0;
    }
    case "kill": {
      const presence = targetPresence(targetFilter(step.target, known), input);
      return presence === undefined ? 3 : presence.enemy ? 3 : 0;
    }
    case "banish": {
      const presence = targetPresence(targetFilter(step.target, known), input);
      return presence === undefined ? 2.5 : presence.enemy ? 2.5 : 0;
    }
    case "ready":
      return 1.5;
    case "add": {
      const energy =
        typeof step.energy === "number" ? step.energy : step.energy === undefined ? 0 : 1;
      const universal =
        typeof step.universal === "number" ? step.universal : step.universal === undefined ? 0 : 1;
      const value = Math.min(4, energy * 0.5 + (step.power?.length ?? 0) + universal);
      return step.player === "opponent" ? -value : value;
    }
    case "prevent":
      return 1.5;
    case "heal":
    case "recall":
    case "empower":
    case "addCounter":
    case "removeCounter":
    case "channel":
    case "buffBonus":
    case "grantKeywordsFrom":
    case "restrictPlayer":
      return 1;
    case "raiseMightTo":
      return 1.5;
    case "double":
      return 2;
    case "swapMight":
      return 1;
    case "createToken":
      return 2;
    case "copyTraits":
      return 1;
    case "attach":
    case "copyRulesText":
    case "grantPlayFrom":
    case "playAgain":
      return 1;
    case "gainControl":
      return 3;
    case "gainPoint": {
      const amount = typeof step.amount === "number" ? step.amount : 1;
      const value = amount * 3;
      return step.player === "opponent" ? -value : value;
    }
    case "activateConquer":
    case "becomeUnitGear":
    case "addBattlefieldToken":
      return 1;
    case "returnToChampionZone":
      return 2;
    case "takeExtraTurn": {
      const value = 4;
      return step.who === "opponent" ? -value : value;
    }
    case "winTheGame":
      return step.player === "opponent" ? -100 : 100;
    case "moveLooked":
      return step.to === "hand" ? 1.5 : step.to === "trash" ? 1 : 0.5;
    case "putInTrash":
      return 1.5;
    case "burn":
      return step.who === "opponent" ? 1 : -1;
    case "look":
    case "predict":
    case "revealTopRune":
    case "revealUntil":
      return 0.5;
    default:
      return 0;
  }
}

/** #1489: anular o que é próprio. */
const OWN_COUNTER = -10;

/**
 * #1489: quantas unidades token o efeito cria, quando a conta sai do que há na mesa (Arise!:
 * uma por Equipment); `undefined` para os outros efeitos.
 */
function countedTokens(input: BotInput, effect: Step | undefined) {
  const step = findStep(effect, "playToken");
  const count = step?.count;
  if (typeof count !== "object" || !("countOf" in count)) return undefined;
  const token = TOKEN_DEFINITIONS[tokenDefinitionId(step!.token)];
  if (token?.type !== "unit") return undefined;
  return {
    count: objectsMatching(input.view, count.countOf, ownContext(input)).length,
    might: token.might ?? 0,
  };
}

type Activation = Extract<IntentInput, { type: "activateAbility" }>;

/** Runas novas por turno (431): o que o próximo turno tem a mais que este. */
const RUNES_PER_TURN = 2;

/**
 * #1489: a runa reciclada para pagar sai da mesa. `true` quando uma carta da mão que daria para
 * jogar no próximo turno deixa de dar.
 */
function delaysHand(input: BotInput, payWith: Activation["payWith"]): boolean {
  const { view, seat } = input;
  const recycled = (payWith ?? []).filter(
    (add) => "ability" in add && add.ability === "recycle",
  ).length;
  if (recycled === 0) return false;
  const next = runesOf(view, seat, input.defs).length + RUNES_PER_TURN;
  return view.players[seat].hand.some((id) => {
    const cost = definition(input, id)?.energyCost ?? 0;
    return cost <= next && cost > next - recycled;
  });
}

/**
 * Há unidade própria que ganha com mais um Equipment: num campo, pronta na Base, ou exausta na
 * Base e ainda sem nenhum (empilhar numa parada não serve).
 */
function hasUsableWielder(input: BotInput): boolean {
  const { view, seat } = input;
  const mine = (id: CardInstanceId) =>
    view.cards[id]!.controller === seat && definition(input, id)?.type === "unit";
  const loaded = (id: CardInstanceId) =>
    Object.values(view.cards).some((card) => card.attachedTo === id);
  return (
    view.battlefields.some((field) => field.units.some(mine)) ||
    view.players[seat].base.some((id) => mine(id) && (!view.cards[id]!.exhausted || !loaded(id)))
  );
}

/** O que custa descartar uma carta da mão para pagar uma habilidade (#710). */
const DISCARD_COST = 1.5;

/**
 * Valor de uma habilidade ativada paga com Energy, Power ou descarte. "Banish me, then play me"
 * (Ekko - Revolutionary) vale o que a unidade ganha ao reentrar pronta e sem dano; os outros
 * efeitos valem `stepValue`.
 */
function abilityValue(
  step: Step | undefined,
  sourceId: string,
  input: BotInput,
  weights: HeuristicWeights = DEFAULT_HEURISTIC_WEIGHTS,
): number {
  const replays =
    step?.kind === "sequence" &&
    step.steps.some((part) => part.kind === "banish" && part.target === "self") &&
    step.steps.some((part) => part.kind === "playCardFrom");
  if (!replays) return stepValue(step, input, weights);
  const card = input.view.cards[cardInstanceId(sourceId)];
  if (!card) return 0;
  return (card.exhausted ? 2 : 0) + Math.min(card.damage, 4) * 0.5;
}

/** Quanto vale entrar pronta ([Accelerate]): a unidade já pode se mover e defender neste turno. */
const ACCELERATE_VALUE = 2;

/**
 * Valor de um efeito que o bot executa (gatilho opcional "you may", magia jogada ou escondida):
 * `effectValue` mais os passos que ele não estima (jogar carta/token, XP, keyword, mover, dano).
 */
function stepValue(
  step: Step | undefined,
  input: BotInput,
  weights: HeuristicWeights = DEFAULT_HEURISTIC_WEIGHTS,
  filters: StepFilters = {},
): number {
  const known = { ...chooseFilters(step), ...filters };
  switch (step?.kind) {
    case "playCardFrom":
      return 3;
    case "playToken":
      return 2;
    case "gainXp":
    case "grantKeyword":
      return 1;
    case "move":
      return 1;
    case "deal":
      return 2;
    case "if":
      return Math.max(
        stepValue(step.then, input, weights, known),
        stepValue(step.else, input, weights, known),
      );
    case "may":
      return Math.max(0, stepValue(step.step, input, weights, known));
    case "sequence":
      return step.steps.reduce((total, part) => total + stepValue(part, input, weights, known), 0);
    default:
      return effectValue(step, input, weights, known);
  }
}

/**
 * Valor de um Gear/Equipment na mão (#822): vale o permanente que fica na Base, o
 * Might bônus, o Effect Text e as keywords que dá à unidade equipada, e o Equip que
 * habilita. Sem isso, Equipment sem `effect` imediato pontuava -1 e perdia do passe.
 */
function gearValue(def: CardDefinition, scoring: HeuristicWeights): number {
  const keywords = def.keywords ?? [];
  const equip = keywords.some((keyword) => keyword.id === "equip") ? 0.5 : 0;
  const bonus = (def.mightBonus ?? 0) * scoring.unit;
  const text = (def.effectText?.length ?? 0) * 0.5;
  const otherKeywords = keywords.filter((keyword) => keyword.id !== "equip").length * 0.5;
  return 1 + equip + bonus + text + otherKeywords;
}

/** Below choosing nothing, above choosing a friendly unit to hurt. */
const DOOMED_CHOICE = 0.5;

/** The fixed amounts of the `deal` steps of `step`, by the name of what they are dealt to. */
function dealtByBind(step: unknown, out: Map<string, number> = new Map()): Map<string, number> {
  if (Array.isArray(step)) step.forEach((child) => dealtByBind(child, out));
  else if (typeof step === "object" && step !== null) {
    const record = step as Readonly<Record<string, unknown>>;
    const target = record.target as { readonly bound?: unknown } | undefined;
    if (record.kind === "deal" && typeof record.amount === "number" && target?.bound) {
      out.set(String(target.bound), record.amount);
    }
    Object.values(record).forEach((child) => dealtByBind(child, out));
  }
  return out;
}

/**
 * The units a choice for an additional execution of a [Repeat] would waste:
 * those the executions before it already kill (a kill, or enough damage).
 */
function doomedByEarlier(input: BotInput): ReadonlySet<string> {
  const decision = input.view.pendingDecision;
  const earlier = decision?.params.earlier;
  const source = decision?.params.source;
  const doomed = new Set<string>();
  if (!Array.isArray(earlier) || typeof source !== "string") return doomed;
  const action = decision!.params.action;
  if (action !== "deal" && action !== "kill") return doomed;
  const amounts = [...dealtByBind(definition(input, source)?.effect).values()];
  const amount = amounts.length === 0 ? 0 : Math.max(...amounts);
  const times = new Map<string, number>();
  for (const id of earlier) times.set(String(id), (times.get(String(id)) ?? 0) + 1);
  for (const [id, chosen] of times) {
    const card = input.view.cards[cardInstanceId(id)];
    if (!card) continue;
    if (action === "kill") doomed.add(id);
    else if (definition(input, id)?.type === "unit") {
      const might = readUnit(input, card.id).might;
      if (card.damage + chosen * amount >= might) doomed.add(id);
    }
  }
  return doomed;
}

/**
 * #1389: where to play a token. The battlefield when the Might there, the new token included,
 * stands up to what threatens it (the enemy units there; with none, those in the opponent's
 * Base); otherwise it would be lost, and the token stays in the Base (0).
 */
function tokenLocationScore(input: BotInput, answer: unknown): number {
  const { view, seat, defs } = input;
  const field = view.battlefields.find((candidate) => candidate.card === answer);
  const token = view.pendingDecision?.params.token;
  if (!field || typeof token !== "string") return 0;
  const might = (ids: readonly CardInstanceId[], friendly: boolean) =>
    sumMight(
      ids
        .filter((id) => definition(input, id)?.type === "unit")
        .map((id) => readUnit(input, id))
        .filter((unit) => unit.friendly === friendly),
    );
  // The tokens of this same effect already on their way there are still on the Chain.
  const arriving = view.chain.items.reduce((total, item) => {
    const location = item.payload.location as { readonly id?: unknown } | undefined;
    const card = item.sourceId === undefined ? undefined : view.cards[item.sourceId];
    return card?.token && card.controller === seat && location?.id === field.card
      ? total + (defs[card.defId]?.might ?? 0)
      : total;
  }, 0);
  const held = might(field.units, true) + arriving + (defs[token]?.might ?? 0);
  const here = might(field.units, false);
  const threat = here > 0 ? here : might(view.players[seat === "p1" ? "p2" : "p1"].base, false);
  return held >= threat ? 1 : -1;
}

/**
 * #1437: o que um campo vale para o bot com estas unidades nele, pelo Might dos dois lados e
 * por quem o controla. Perder o campo que controla pesa mais do que tomar outro (o `hold` a
 * mais), e uma luta vale a troca de unidades mais quem fica com o campo.
 */
function fieldWorth(
  input: BotInput,
  field: BattlefieldState,
  units: readonly Unit[],
  weights: HeuristicWeights,
): number {
  const friends = units.filter((unit) => unit.friendly);
  const enemies = units.filter((unit) => !unit.friendly);
  const held = field.controller === input.seat;
  const mine = (holding: readonly Unit[]) =>
    (held ? weights.hold + weights.conquer + weights.point : captureValue(input, field, weights)) +
    Math.min(sumMight(holding), 10) * 0.2;
  const theirs = (holding: readonly Unit[]) =>
    -(weights.hold + weights.conquer + Math.min(sumMight(holding), 10) * 0.2);
  if (enemies.length === 0) return friends.length === 0 ? 0 : mine(friends);
  if (friends.length === 0) return theirs(enemies);

  const losses = casualties(friends, sumMight(enemies));
  const kills = casualties(enemies, sumMight(friends));
  const trade =
    (sumMight(kills) + kills.length - sumMight(losses) - losses.length) * weights.damageTrade;
  const survivors = friends.filter((unit) => !losses.includes(unit));
  const defenders = enemies.filter((unit) => !kills.includes(unit));
  if (survivors.length === 0) return trade + (defenders.length === 0 ? 0 : theirs(defenders));
  if (defenders.length === 0) return trade + mine(survivors);
  // Ninguém é eliminado: quem controla continua com o campo.
  if (held) return trade + mine(survivors);
  return trade + (field.controller === null ? 0 : theirs(defenders));
}

/**
 * #1437: o destino de um movimento, comparado a não mover (0). Uma unidade que não pode ir
 * (Vilemaw's Lair e a Base) fica onde está. A pergunta não diz os destinos que a mesma jogada
 * já escolheu (outro movimento ou outra execução do [Repeat]): a nota lê o tabuleiro atual.
 */
function moveLocationScore(
  input: BotInput,
  answer: unknown,
  board: ReadonlyMap<CardInstanceId, readonly Unit[]>,
  unitAt: (id: string) => Unit,
  weights: HeuristicWeights,
): number {
  const { view, defs, rules } = input;
  const decision = view.pendingDecision!;
  const moving = decision.params.units;
  if (!Array.isArray(moving) || typeof answer !== "string") return 0;
  const context = { sourceType: "spell" as const, sourceSeat: decision.seat };
  const restricted = (id: CardInstanceId, action: "move" | "moveToBase") =>
    hasRestriction(view, defs, id, action, rules.effectProviders, context);
  const arriving = moving
    .map((id) => String(id))
    .filter((id) => definition(input, id)?.type === "unit")
    .map(unitAt)
    .filter(
      (unit) =>
        !restricted(unit.id, "move") && !(answer === "base" && restricted(unit.id, "moveToBase")),
    );
  const moved = new Set(arriving.map((unit) => unit.id));
  return view.battlefields.reduce((total, field) => {
    const before = board.get(field.card)!;
    const after = before.filter((unit) => !moved.has(unit.id));
    if (field.card === answer) after.push(...arriving);
    else if (after.length === before.length) return total;
    return (
      total + fieldWorth(input, field, after, weights) - fieldWorth(input, field, before, weights)
    );
  }, 0);
}

/*
 * #1473: regras lidas da carta, da Legend ou do efeito (nunca do nome do deck).
 */

/** Jogar a carta que libera a habilidade da Legend sem gastar a energia dela. */
const LEGEND_SETUP_BONUS = 6;
/** Acima das jogadas que gastariam a energia da habilidade antes de ela ser ativada. */
const LEGEND_ABILITY_SCORE = 20;
/** Baixar unidade antes de gastar a energia com outra carta. */
const UNIT_FIRST = 6;
/** Qualquer unidade num campo recebe o Equipment antes das que estão na Base. */
const FIELD_FIRST = 100;
/** E entre as da Base, a que ainda está pronta. */
const READY_FIRST = 50;
/**
 * #1474: mágica segurada. Fica fora da escolha, mas gasta o sorteio do ruído como antes, para as
 * outras jogadas não mudarem de nota.
 */
const HELD = "held";
/** #1474: o alvo que muda o combate vem antes de qualquer outra preferência. */
const COMBAT_CHOICE = 100;

/**
 * A habilidade ativada da própria Legend, pronta, que pede uma carta jogada no turno
 * ("Use only if you've played an Equipment this turn").
 */
function gatedLegend(input: BotInput) {
  const legend = input.view.players[input.seat].legendZone[0];
  const card = legend === undefined ? undefined : input.view.cards[legend];
  if (!card || card.exhausted) return undefined;
  for (const ability of input.defs[card.defId]?.abilities ?? []) {
    if (ability.kind !== "activated") continue;
    const condition = ability.condition;
    if (condition?.kind !== "playedThisTurn" || condition.whose !== "you") continue;
    return {
      id: card.id,
      abilityId: ability.id,
      energy: ability.cost.energy ?? 0,
      condition,
      met: evaluateCondition(input.view, condition, ownContext(input)),
    };
  }
  return undefined;
}

/** O item da Chain que pergunta: o nomeado, o que resolve ou o Pending mais antigo (a ordem do motor). */
function askingItem({ view }: BotInput): ChainItem | undefined {
  const id = view.pendingDecision?.params.chainItem ?? view.chain.resolvingItem;
  return view.chain.items.find((item) =>
    typeof id === "string" ? item.id === id : item.status === "pending",
  );
}

/**
 * Para quem vai um Equipment: no Equip e no [Quick-Draw], a melhor unidade própria (a de um
 * campo primeiro); no [Weaponmaster], um Equipment solto vale e tirar um já anexado não.
 */
function attachChoiceScore(
  input: BotInput,
  answer: readonly unknown[],
  unitAt: (id: string) => Unit,
): number | undefined {
  const { view, seat } = input;
  const params = view.pendingDecision!.params;
  if (params.action !== undefined) return undefined;
  const source = typeof params.source === "string" ? params.source : undefined;
  const abilityId = source === undefined ? askingItem(input)?.abilityId : undefined;
  const chosen = answer.flatMap((id) => {
    const card = typeof id === "string" ? view.cards[cardInstanceId(id)] : undefined;
    return card ? [card] : [];
  });
  if (abilityId?.startsWith("kw:weaponmaster")) {
    return chosen.reduce(
      (total, card) =>
        total +
        (card.attachedTo === undefined ? 1 + (definition(input, card.id)?.mightBonus ?? 0) : -1),
      0,
    );
  }
  // Ativar o [Equip] pergunta antes de o item entrar na Chain: a fonte é o gear já na mesa.
  const equipping =
    source !== undefined &&
    definition(input, source)?.keywords?.some((keyword) => keyword.id === "equip") === true &&
    view.players[seat].base.includes(cardInstanceId(source));
  if (!equipping && !abilityId?.startsWith("kw:quickDraw")) return undefined;
  return chosen.reduce((total, card) => {
    const unit = unitAt(card.id);
    if (!unit.friendly) return total - unit.might - 1;
    const fielded = view.battlefields.some((field) => field.units.includes(card.id));
    // #1489: na Base, a unidade pronta vem antes da exausta.
    const place = fielded ? FIELD_FIRST : card.exhausted ? 0 : READY_FIRST;
    return total + unit.might + 1 + place + (card.token ? 0 : 0.5);
  }, 0);
}

/** As escolhas que recebem Might num efeito, na ordem em que ele as pede, com o sinal de cada. */
function mightChoices(step: Step | undefined) {
  const parts = step?.kind === "sequence" ? step.steps : [];
  return parts.flatMap((part) => {
    if (part.kind !== "choose") return [];
    const give = parts.find(
      (other) =>
        other.kind === "giveMight" &&
        typeof other.target === "object" &&
        "bound" in other.target &&
        other.target.bound === part.bind,
    );
    if (give?.kind !== "giveMight") return [];
    return [{ ...part, sign: isNegativeAmount(give.amount) ? -1 : 1 }];
  });
}

/**
 * Carta com bônus e penalidade de Might (Defiant Dance): o bônus vai na unidade própria e a
 * penalidade na inimiga. Devolve o sinal da escolha pendente, uma vez por decisão. A visão não
 * numera a escolha (a jogada ainda não está na Chain): é a segunda quando uma candidata da
 * primeira já não é opção. O [Deflect] de uma inimiga também tira a opção (o das próprias não se
 * aplica), por isso ela não conta.
 */
function mightSwingSign(input: BotInput): number | undefined {
  const { view } = input;
  if (view.pendingDecision?.params.action !== "giveMight") return undefined;
  const { source } = view.pendingDecision.params;
  const item = source === undefined ? askingItem(input) : undefined;
  const card = typeof source === "string" ? source : item?.sourceId;
  const choices = mightChoices(definition(input, card)?.effect);
  const first = choices[0];
  if (!first || !choices.some((c) => c.sign < 0) || !choices.some((c) => c.sign > 0)) {
    return undefined;
  }
  const second =
    item?.frame?.targets[first.bind] !== undefined ||
    taken(input, objectsMatching(view, first.filter, ownContext(input), { targeting: true }))
      .length > 0;
  return choices[second ? 1 : 0]?.sign ?? 1;
}

/**
 * Das candidatas da primeira escolha, as que a pendente já não oferece: foram escolhidas. O
 * [Deflect] de uma inimiga também tira a opção (o das próprias não se aplica), por isso ela não
 * conta.
 */
function taken(input: BotInput, first: readonly CardInstanceId[]): CardInstanceId[] {
  const { view, defs, rules } = input;
  const options = new Set<unknown>(view.pendingDecision!.options);
  return first.filter(
    (id) =>
      !options.has(id) &&
      (view.cards[id]!.controller === input.seat ||
        !keywordsOf(view, defs, id, rules.effectProviders).some((k) => k.id === "deflect")),
  );
}

/** O valor de dar a uma unidade o bônus (sinal 1) ou a penalidade (-1) de Might. */
function mightSwingScore(
  input: BotInput,
  answer: readonly unknown[],
  unitAt: (id: string) => Unit,
  sign: number,
): number {
  return answer.reduce<number>((total, id) => {
    if (typeof id !== "string" || !input.view.cards[cardInstanceId(id)]) return total;
    const unit = unitAt(id);
    return total + (unit.friendly === sign > 0 ? unit.might + 1 : -unit.might - 1);
  }, 0);
}

/** De que lado um passo quer o alvo: ferir pede inimigo (-1), reforçar pede aliado (1). */
function sideOf(step: Step): -1 | 1 | undefined {
  switch (step.kind) {
    case "kill":
    case "banish":
    case "stun":
    case "deal":
      return -1;
    case "buff":
      return 1;
    case "giveMight":
      return isNegativeAmount(step.amount) ? -1 : 1;
    default:
      return undefined;
  }
}

/** Os passos de um efeito que sempre rodam ou só dependem de uma condição (sem "may" e modos). */
function plainSteps(step: Step | undefined): Step[] {
  switch (step?.kind) {
    case undefined:
      return [];
    case "sequence":
      return step.steps.flatMap(plainSteps);
    case "if":
    case "ifYouDid":
      return [...plainSteps(step.then), ...plainSteps(step.else)];
    default:
      return [step!];
  }
}

/** Uma carta virada para baixo só escolhe no campo onde está: as unidades dele. */
function hiddenUnits(input: BotInput, cardId: CardInstanceId) {
  const field = input.view.battlefields.find(
    (other) => other.facedown === cardId || other.facedownExtra?.includes(cardId),
  );
  return field && new Set(field.units);
}

/**
 * Remoção, atordoamento ou bônus cujo alvo obrigatório só existe do lado errado. Filtro que já
 * fixa o lado ("kill a friendly unit") é a carta que manda.
 */
function onlyWrongSide(input: BotInput, effect: Step | undefined, cardId: CardInstanceId) {
  const steps = plainSteps(effect);
  const among = hiddenUnits(input, cardId);
  return steps.some((step) => {
    const side = sideOf(step);
    const target = "target" in step ? (step.target as ObjectRef) : undefined;
    if (side === undefined || typeof target !== "object" || !("bound" in target)) return false;
    const choice = steps.find((other) => other.kind === "choose" && other.bind === target.bound);
    if (choice?.kind !== "choose" || typeof choice.count !== "object") return false;
    if (!("exact" in choice.count) || choice.filter.controller !== undefined) return false;
    if (choice.filter.zone !== undefined && choice.filter.zone !== "board") return false;
    const presence = targetPresence(choice.filter, input, among);
    return presence !== undefined && !(side > 0 ? presence.friendly : presence.enemy);
  });
}

/**
 * "When you play me, ready another unit" (First Mate): o texto não diz "friendly", então sem
 * unidade própria na mesa o único alvo é do oponente (#1499).
 */
function readiesAnother(def: CardDefinition): boolean {
  return (def.abilities ?? []).some((ability) => {
    if (ability.kind !== "triggered" || ability.trigger.event !== "cardPlayed") return false;
    if (ability.trigger.filter?.self !== true) return false;
    const steps = plainSteps(ability.effect);
    return (
      steps.some((step) => step.kind === "ready") &&
      steps.some(
        (step) =>
          step.kind === "choose" &&
          step.filter.type === "unit" &&
          step.filter.self === false &&
          step.filter.controller === undefined,
      )
    );
  });
}

/** Uma Legend que desvira, sem nada virado para desvirar. */
function wastedReady(input: BotInput): boolean {
  const item = askingItem(input);
  if (item?.sourceId === undefined) return false;
  if (definition(input, item.sourceId)?.type !== "legend") return false;
  const effect = effectOfItem(input.view, item, input.defs);
  if (effect?.kind !== "ready") return false;
  const { target } = effect;
  const ids =
    target === "self"
      ? [item.sourceId]
      : typeof target === "object" && "bound" in target
        ? item.frame?.bindings[target.bound]
        : undefined;
  return Array.isArray(ids) && !ids.some((id) => input.view.cards[cardInstanceId(id)]?.exhausted);
}

/**
 * #1504: o destino das cartas que a decisão pendente escolhe fora do jogo (Main Deck olhado,
 * Trash, banimento, coleção, ou a mão quando o efeito joga de lá): jogá-las, ficar com elas ou
 * abrir mão. A ação nomeada manda; sem ela, o efeito diz se joga a carta, e em "look" o passo que
 * lê a escolha.
 */
function pickedFate(input: BotInput, effect: Step | undefined): "play" | "keep" | "giveUp" {
  const named = input.view.pendingDecision!.params.action;
  if (named === "play") return "play";
  if (typeof named === "string") return GIVE_UP_ACTIONS.has(named) ? "giveUp" : "keep";
  if (findStep(effect, "playCardFrom") !== undefined) return "play";
  const looked = findStep(effect, "chooseFromLooked");
  const action = looked && actionOfBound(effect, looked.bind);
  return action !== undefined && GIVE_UP_ACTIONS.has(action) ? "giveUp" : "keep";
}

/** #1504: a carta que vai para a mão vale o que dá para pagar logo; fora de alcance, o mínimo. */
function keptWorth(input: BotInput, def: CardDefinition): number {
  // Neste turno ou no próximo, com as duas Runes que ele traz.
  const reach = runesOf(input.view, input.seat, input.defs).length + 2;
  const cost = def.energyCost <= reach ? 2 + def.energyCost : 1;
  return cost + (def.type === "unit" ? 0.5 : 0);
}

function isOffBoard(input: BotInput, seat: Seat, id: CardInstanceId, withHand: boolean): boolean {
  const { mainDeck, trash, banishment, collection, hand } = input.view.players[seat];
  const zones = [mainDeck, trash, banishment, collection, withHand ? hand : undefined];
  return zones.some((zone) => zone?.includes(id));
}

function decisionScore(
  input: BotInput,
  answer: unknown,
  weights: HeuristicWeights,
  board: ReadonlyMap<CardInstanceId, readonly Unit[]>,
  unitAt: (id: string) => Unit,
  swing: number | undefined,
): number | null {
  const decision = input.view.pendingDecision;
  switch (decision?.kind) {
    case "yesNo": {
      // #1473: não é candidata, para o ruído do nível não a sortear (como no #824).
      if (answer === true && decision.params.keyword === undefined && wastedReady(input)) {
        return null;
      }
      const effect = topEffect(input);
      const step = effect?.kind === "may" || effect?.kind === "payToDo" ? effect.step : effect;
      const cost = decision.params.cost;
      const payment = cost && typeof cost === "object" && !Array.isArray(cost) ? cost : {};
      const energy = "energy" in payment && typeof payment.energy === "number" ? payment.energy : 0;
      const power = "power" in payment && Array.isArray(payment.power) ? payment.power.length : 0;
      const value =
        decision.params.keyword === "accelerate"
          ? ACCELERATE_VALUE
          : stepValue(step, input, weights);
      return answer === true ? value - energy * weights.energy - power * weights.power - 0.01 : 0;
    }
    case "chooseObjects": {
      if (!Array.isArray(answer)) return 0;
      const attach = attachChoiceScore(input, answer, unitAt);
      if (attach !== undefined) return attach;
      if (swing !== undefined) return mightSwingScore(input, answer, unitAt, swing);
      const effect = topEffect(input);
      const action = decision.params.action;
      const support =
        typeof action === "string"
          ? SUPPORT_ACTIONS.has(action) &&
            (action === "giveMight" || action === "addCounter"
              ? amountsNonNegative(effect, action)
              : true)
          : buffsTarget(effect);
      const doomed = doomedByEarlier(input);
      // #1405: "attach up to one Equipment", chosen as the spell is played (355.5).
      const source = decision.params.source;
      const played = typeof source === "string" ? definition(input, source) : undefined;
      const attaches = findStep(played?.effect, "attach") !== undefined;
      const fate = pickedFate(input, effect);
      return answer.reduce<number>((total, id) => {
        if (typeof id !== "string") return total;
        const card = input.view.cards[cardInstanceId(id)];
        const def = definition(input, id);
        if (!card || !def) return total;
        // 820.2: what an earlier execution already kills is a wasted choice, below any other.
        if (doomed.has(id)) return total - DOOMED_CHOICE;
        const strength = def.type === "unit" ? readUnit(input, card.id).might + 1 : 0.5;
        const mine = isOffBoard(input, input.seat, card.id, fate === "play");
        const theirs = isOffBoard(input, opponentOf(input.seat), card.id, false);
        if (fate !== "giveUp" && (mine || theirs)) {
          // Trazer uma carta do oponente é dar a ele.
          if (!mine) return total - strength;
          if (fate === "keep") return total + keptWorth(input, def);
          const worth = def.type === "unit" ? strength : strength + def.energyCost / 10;
          return total + (canPayPlay(input, def) ? worth : -worth);
        }
        const wanted = support || (attaches && def.type === "gear");
        return total + ((card.controller === input.seat) === wanted ? strength : -strength);
      }, 0);
    }
    case ASSIGN_COMBAT_DAMAGE: {
      const option = decision.options[0];
      if (
        typeof answer !== "object" ||
        answer === null ||
        typeof option !== "object" ||
        option === null ||
        !("targets" in option) ||
        !Array.isArray(option.targets)
      )
        return 0;
      const damage = answer as Readonly<Record<string, number>>;
      return option.targets.reduce<number>((total, target) => {
        if (target.lethalRemaining === null || !input.view.cards[cardInstanceId(target.id)])
          return total;
        const amount = damage[target.id] ?? 0;
        return (
          total +
          (amount >= target.lethalRemaining
            ? 1 + readUnit(input, cardInstanceId(target.id)).might
            : amount * 0.1)
        );
      }, 0);
    }
    case "chooseMode": {
      const step = modeStepOf(topEffect(input));
      if (!step || !Array.isArray(answer)) return 0;
      return answer.reduce<number>(
        (total, index) => total + effectValue(step.modes[Number(index)], input, weights),
        0,
      );
    }
    case "chooseNumber":
      return typeof answer === "number" ? -answer : 0;
    case "chooseLocation":
      if (decision.params.play === true) return tokenLocationScore(input, answer);
      return decision.params.move === true
        ? moveLocationScore(input, answer, board, unitAt, weights)
        : 0;
    default:
      return 0;
  }
}

/**
 * #1489: a parte da nota da melhor jogada que uma outra precisa valer para o ruído escolhê-la.
 */
const PLAUSIBLE_SHARE = 0.4;

/**
 * #1489: o erro do ruído é humano, não absurdo. Havendo jogada que vale mais que não fazer
 * nada (passar, recusar ou não escolher valem 0 ou menos), só erra entre as que também valem e
 * chegam perto da melhor: nunca recusa um benefício de graça, mira a própria carta com um
 * efeito ruim ou responde sem alvo que preste. Sem nenhuma, joga a melhor.
 */
function plausibleMistake(score: number, top: number): boolean {
  return top > 0 ? score >= top * PLAUSIBLE_SHARE && score > 0 : score === top;
}

export interface HeuristicBotOptions {
  /**
   * Amplitude do ruído: cada nota ganha um sorteio uniforme em [0, noise)
   * (do `input.rng`). 0 (padrão) não consome o rng e mantém o bot guloso e
   * determinista de sempre; um valor alto aproxima a escolha do acaso.
   */
  readonly noise?: number;
  readonly name?: string;
}

export function createHeuristicBot(
  weights: HeuristicWeights = DEFAULT_HEURISTIC_WEIGHTS,
  options: HeuristicBotOptions = {},
): Bot {
  const scoring = { ...weights };
  const noise = options.noise ?? 0;
  if (!Number.isFinite(noise) || noise < 0) {
    throw new Error("createHeuristicBot: noise must be a finite number >= 0");
  }
  return {
    name: options.name ?? "heuristic",
    choose(input) {
      const choices = input.legal.filter((intent) => intent.type !== "concede");
      if (!choices.length) throw new Error("No legal action for the heuristic bot.");
      // #743: paying a cost already activates the Runes it needs (`payWith`), so a
      // standalone Rune Add between plays only burns the Rune for nothing. Never
      // pick one while another action exists; the noise must not pull the bot into it.
      const actionable = choices.filter((intent) => intent.type !== "activateRune");
      const candidates = actionable.length > 0 ? actionable : choices;
      if (candidates.length === 1) return candidates[0]!;
      const { view, seat } = input;
      const knownUnits = new Map<string, Unit>();
      let mightEffects: readonly ContinuousEffect[] | undefined;
      const effectsOfView = () =>
        (mightEffects ??= allEffects(
          input.view,
          input.defs,
          input.rules.effectProviders,
          MIGHT_EFFECTS,
        ));
      const unitAt = (id: string): Unit => {
        const known = knownUnits.get(id);
        if (known) return known;
        const unit = readUnit(input, cardInstanceId(id), effectsOfView());
        knownUnits.set(id, unit);
        return unit;
      };
      const board = new Map(
        view.battlefields.map((field) => [field.card, field.units.map(unitAt)]),
      );
      const readyEnergy = runesOf(view, seat, input.defs).filter((rune) => !rune.exhausted).length;
      const spareEnergy = view.runePools[seat].energy + readyEnergy;
      const passing = -Math.min(0.9, spareEnergy * scoring.unusedEnergy);
      // #709: a spell it can Hide is played later from the Facedown Zone at no cost, so it waits.
      const hideable = new Set(
        candidates.flatMap((intent) => (intent.type === "hide" ? [intent.cardId] : [])),
      );
      const facingOpponent = view.chain.items.at(-1)?.controller === opponentOf(seat);
      const legend = gatedLegend(input);
      const swing = mightSwingSign(input);
      /** Quem prepara "another unit" espera ter uma própria para preparar. */
      function waitsForAlly(def: CardDefinition, cardId: string): boolean {
        if (!readiesAnother(def) || targetPresence({ type: "unit" }, input)?.friendly !== false) {
          return false;
        }
        return candidates.some(
          (other) =>
            other.type === "playCard" &&
            other.cardId !== cardId &&
            definition(input, other.cardId)?.type === "unit",
        );
      }

      /** Bônus da carta que libera a habilidade da Legend e deixa a energia dela. */
      function legendSetup(def: CardDefinition): number {
        if (!legend || legend.met) return 0;
        const { type, tag } = legend.condition;
        const matches =
          (type === undefined || def.type === type) &&
          (tag === undefined || def.tags.includes(tag));
        return matches && spareEnergy - def.energyCost >= legend.energy ? LEGEND_SETUP_BONUS : 0;
      }
      /**
       * #1474: quanto a mágica de Might muda o combate em andamento, pelas escolhas já feitas
       * (`fixed`); undefined sem combate.
       */
      function combatGain(spell: MightSpell, cardId: CardInstanceId) {
        // Um alvo que deixou de existir (token) chega como "?" e não soma nada.
        const mightOutside = (id: CardInstanceId) => (view.cards[id] ? unitAt(id).might : 0);
        const ongoing = combatField(input, mightOutside);
        if (!ongoing) return undefined;
        const combat = withPendingSpells(input, ongoing, cardId, mightOutside);
        const field = view.battlefields.find((other) => other.card === combat.field)!;
        const worth = {
          trade: scoring.damageTrade,
          capture: captureValue(input, field, scoring),
          keep: scoring.hold + scoring.conquer + scoring.point,
          lose: scoring.hold + scoring.conquer,
        };
        const value = (after: typeof combat) => combatValue(after, seat, worth);
        const among = hiddenUnits(input, cardId);
        const candidates = new Map(
          spell.choices.map((choice) => [
            choice.bind,
            candidatesFor(choice, ownContext(input), input, among),
          ]),
        );
        const before = value(combat);
        const gain = (fixed: ReadonlyMap<string, readonly CardInstanceId[]> = new Map()) => {
          const after = bestCombatValue(spell, combat, candidates, fixed, value, mightOutside);
          return Number.isFinite(after) ? after - before : 0;
        };
        return { field: combat.field, candidates, gain };
      }
      /** O que uma escolha de alvo de uma mágica de Might própria muda no combate. */
      let choiceSpell: ReturnType<typeof readChoiceSpell> | null = null;
      function readChoiceSpell() {
        const decision = view.pendingDecision;
        const source = decision?.params.source;
        if (decision?.kind !== "chooseObjects" || typeof source !== "string") return undefined;
        const card = view.cards[cardInstanceId(source)];
        if (card?.controller !== seat) return undefined;
        const spell = mightSpell(input.defs[card.defId]);
        const combat = spell && combatGain(spell, card.id);
        if (!combat) return undefined;
        const [first, second] = spell.choices;
        const fixed = new Map<string, readonly CardInstanceId[]>();
        let current = first;
        const chosen = first && second ? taken(input, combat.candidates.get(first.bind)!) : [];
        if (chosen.length > 0) {
          fixed.set(first!.bind, chosen);
          current = second;
        }
        return { combat, current, fixed };
      }
      function choiceGain(answer: unknown): number {
        if (choiceSpell === null) choiceSpell = readChoiceSpell();
        if (!choiceSpell || !Array.isArray(answer)) return 0;
        const { combat, current, fixed } = choiceSpell;
        const ids = answer.map((id) => cardInstanceId(String(id)));
        // A escolha de um campo (Switcheroo) vem antes das unidades dele.
        if (view.battlefields.some((field) => field.card === ids[0])) {
          return ids[0] === combat.field ? combat.gain() : 0;
        }
        const allowed = current && combat.candidates.get(current.bind);
        if (!allowed || !ids.every((id) => allowed.includes(id))) return 0;
        return combat.gain(new Map([...fixed, [current.bind, ids]]));
      }
      /** O que a mágica de Might vale fora do combate: só o que não depende dele. */
      function outsideValue(spell: MightSpell, cardId: CardInstanceId): number {
        // Matar uma unidade própria para comprar uma carta não compensa.
        if (spell.ops.some((op) => op.kind === "kill")) return 0;
        const fromHand = view.players[seat].hand.includes(cardId);
        return spell.extras
          .filter((extra) => fromHand || !extra.fromHandOnly)
          .reduce((total, extra) => total + effectValue(extra.step, input, scoring), 0);
      }
      let unitCosts: readonly number[] | undefined;
      /** #1474: a mágica gastaria a energia de uma unidade que dá para jogar neste turno. */
      function takesUnitEnergy(def: CardDefinition, cardId: CardInstanceId): boolean {
        if (view.turn.turnPlayer !== seat || !playableInCombat(def)) return false;
        // Virada para baixo, sai de graça.
        if (hiddenUnits(input, cardId)) return false;
        const { hand, championZone } = view.players[seat];
        unitCosts ??= [...hand, ...championZone].flatMap((id) => {
          const unit = definition(input, id);
          if (unit?.type !== "unit") return [];
          const cost = { energy: unit.energyCost, power: unit.powerCost };
          return canonicalPayment(view, seat, cost, input.defs, unit.domains) === null
            ? []
            : [unit.energyCost];
        });
        const left = spareEnergy - def.energyCost;
        return unitCosts.some((cost) => cost <= spareEnergy && cost > left);
      }
      // Uma mágica tem uma jogada legal por pagamento: os alvos são lidos uma vez por carta.
      const wrongSide = new Map<string, boolean>();
      function wrongSideOnly(def: CardDefinition, cardId: string): boolean {
        let known = wrongSide.get(cardId);
        if (known === undefined) {
          known = onlyWrongSide(input, def.effect, cardInstanceId(cardId));
          wrongSide.set(cardId, known);
        }
        return known;
      }
      /** #1474: no combate, o que a mágica muda nele; fora, o que ela faz além disso. */
      const mightScores = new Map<string, number | null>();
      function mightScore(spell: MightSpell, cardId: CardInstanceId, spent: number) {
        let known = mightScores.get(cardId);
        if (known !== undefined) return known;
        const combat = combatGain(spell, cardId);
        const gain = combat?.gain();
        const extra = outsideValue(spell, cardId);
        if (gain === undefined) known = extra > 0 ? extra + spent : null;
        else if (gain > 0) {
          known = gain + extra + spent + (facingOpponent ? scoring.reaction : 0);
        } else known = null;
        mightScores.set(cardId, known);
        return known;
      }
      function score(intent: IntentInput): number | null | typeof HELD {
        switch (intent.type) {
          case "standardMove": {
            const gain =
              placement(
                input,
                board,
                intent.unitIds.map(unitAt),
                intent.destination.kind === "battlefield" ? intent.destination.id : undefined,
                scoring,
              ) -
              0.05 * intent.unitIds.length;
            // #824: a move with no gain (a negative trade, or leaving a hold for nothing)
            // is not a candidate; the pass is better even with the level's noise.
            return gain > 0 ? gain : null;
          }
          case "playCard": {
            const def = definition(input, intent.cardId);
            if (!def) return -1;
            const spent = def.energyCost * scoring.energy - def.powerCost.length * scoring.power;
            const value = stepValue(def.effect, input, scoring);
            if (def.type === "unit") {
              const might = def.might ?? 0;
              const unit = {
                id: cardInstanceId(intent.cardId),
                friendly: true,
                might,
                lethal: Math.max(1, might),
              };
              const destination =
                intent.location?.kind === "battlefield" ? intent.location.id : undefined;
              const rank =
                UNIT_FIRST +
                legendSetup(def) +
                (1 + might) * scoring.unit +
                spent +
                value +
                placement(input, board, [unit], destination, scoring);
              // #1499: havendo outra unidade para baixar, ela vai antes e é ela a preparada.
              return waitsForAlly(def, intent.cardId) ? rank - UNIT_FIRST : rank;
            }
            const cardId = cardInstanceId(intent.cardId);
            const tokens = countedTokens(input, def.effect);
            // #1489: criar unidades vale como baixar unidades; sem nada para contar, espera.
            if (tokens) {
              if (tokens.count === 0) return HELD;
              return UNIT_FIRST + tokens.count * (1 + tokens.might) * scoring.unit + spent + value;
            }
            const hideFirst = hideable.has(intent.cardId) && !facingOpponent;
            // #1473: não é candidata, para o ruído do nível não a sortear (como no #824).
            if (def.type === "spell" && !hideFirst && wrongSideOnly(def, cardId)) return null;
            // #1474: idem para a energia guardada e a mágica que não muda o combate. Vem antes do
            // #605 para a mágica segurada não virar um -1 que o ruído sorteia.
            if (def.type === "spell" && takesUnitEnergy(def, cardId)) return HELD;
            const spell = def.type === "spell" ? mightSpell(def) : undefined;
            const rated = spell && mightScore(spell, cardId, spent);
            if (rated === null) return HELD;
            if (hideFirst) return -1;
            if (def.type === "gear") return gearValue(def, scoring) + spent + legendSetup(def);
            if (rated !== undefined) return rated;
            return value > 0
              ? value +
                  spent +
                  (facingOpponent && (view.showdown || def.effect?.kind === "counter")
                    ? scoring.reaction
                    : 0)
              : -1;
          }
          case "activateAbility": {
            const def = definition(input, intent.sourceId);
            if (!def) return -1;
            if (intent.sourceId === legend?.id && intent.abilityId === legend.abilityId) {
              return LEGEND_ABILITY_SCORE;
            }
            if (intent.abilityId.startsWith("kw:equip:")) {
              const card = input.view.cards[cardInstanceId(intent.sourceId)];
              // Re-attaching an attached Equipment every turn just burns runes.
              if (!card || card.attachedTo !== undefined) return -1;
              // #1489: nem carregar uma unidade parada na Base, nem gastar a runa que falta
              // para uma carta da mão.
              if (!hasUsableWielder(input) || delaysHand(input, intent.payWith)) return -1;
              const keyword = def.keywords?.find((keyword) => keyword.id === "equip");
              const value =
                keyword !== undefined &&
                typeof keyword.value === "object" &&
                keyword.value !== null &&
                !Array.isArray(keyword.value)
                  ? (keyword.value as { energy?: number; power?: readonly unknown[] })
                  : {};
              const energy = typeof value.energy === "number" ? value.energy : 0;
              const power = Array.isArray(value.power) ? value.power.length : 0;
              const bonus = (def.mightBonus ?? 0) * scoring.unit;
              const text = (def.effectText?.length ?? 0) * 0.5;
              const keywords =
                (def.keywords ?? []).filter(
                  (keyword) => !["equip", "quickDraw", "weaponmaster"].includes(keyword.id),
                ).length * 0.5;
              return 1 + bonus + text + keywords - energy * scoring.energy - power * scoring.power;
            }
            const ability = def.abilities?.find((ability) => ability.id === intent.abilityId);
            if (ability?.kind !== "activated") return -1;
            const cost = intent.costChoice
              ? ability.alternativeCosts?.[intent.costChoice - 1]
              : ability.cost;
            if (!cost) return -1;
            const selfCost = cost.exhaustSelf || cost.killSelf || cost.recycleSelf;
            if (selfCost) {
              const price =
                (cost.energy ?? 0) * scoring.energy + (cost.power?.length ?? 0) * scoring.power;
              return abilityValue(ability.effect, intent.sourceId, input, scoring) - price - 0.1;
            }
            // #710: a cost paid only with Energy, Power and cards in hand (Ekko - Revolutionary) is
            // worth it when the effect beats what it takes; any other cost stays out of reach.
            const paysWith = Object.keys(cost).every((key) =>
              ["energy", "power", "discard"].includes(key),
            );
            const discards = cost.discard?.count ?? 0;
            const price =
              (cost.energy ?? 0) * scoring.energy +
              (cost.power?.length ?? 0) * scoring.power +
              discards * DISCARD_COST;
            if (!paysWith || price === 0 || discards > view.players[input.seat].hand.length - 1) {
              return -1;
            }
            return abilityValue(ability.effect, intent.sourceId, input, scoring) - price - 0.1;
          }
          case "activateRune":
            // Canonical payments already include the required Add abilities; only
            // reached when it is the sole legal action (#743).
            return -2;
          case "endTurn":
          case "passFocus":
          case "passPriority":
            return passing;
          case "mulligan":
            return intent.cardIds.reduce((total, id) => {
              const def = definition(input, id);
              return total + (def?.type === "unit" && def.energyCost <= 2 ? -1 : 1);
            }, 0);
          case "chooseBattlefield":
            // Todas as opções valem o mesmo: o desempate sorteia pelo rng do bot.
            return 0;
          case "chooseTurnOrder":
            // Conservador: quem ganha o sorteio abre a partida.
            return intent.order === "first" ? 1 : 0;
          case "hide": {
            // #605: hide a card only when playing it from the Facedown Zone will pay off
            // (a unit, or a spell with an effect the bot values). Playing it in the open
            // scores higher, so the bot hides what it cannot (or should not) play now.
            const def = definition(input, intent.cardId);
            if (!def) return -1;
            const worthPlaying =
              def.type === "unit" ||
              (def.type === "spell" && stepValue(def.effect, input, scoring) > 0);
            if (!worthPlaying) return -1;
            const field = view.battlefields.find((other) => other.card === intent.battlefieldId);
            const defended = (field?.units ?? []).some((id) => unitAt(id).friendly);
            return 0.5 + (defended ? 0.25 : 0);
          }
          case "decide": {
            const rating = decisionScore(input, intent.answer, scoring, board, unitAt, swing);
            return rating === null ? null : rating + COMBAT_CHOICE * choiceGain(intent.answer);
          }
          default:
            return 0;
        }
      }
      const rated: { choice: IntentInput; base: number; jitter: number }[] = [];
      let top = Number.NEGATIVE_INFINITY;
      let rng = input.rng;
      for (const choice of candidates) {
        const base = score(choice);
        if (base === null) continue;
        let jitter = 0;
        if (noise > 0) {
          const draw = nextInt(rng, 1_000_000);
          rng = draw.rng;
          jitter = (draw.value / 1_000_000) * noise;
        }
        if (base === HELD) continue;
        rated.push({ choice, base, jitter });
        top = Math.max(top, base);
      }
      let best = Number.NEGATIVE_INFINITY;
      const tied: IntentInput[] = [];
      for (const { choice, base, jitter } of rated) {
        if (noise > 0 && !plausibleMistake(base, top)) continue;
        const rating = base + jitter;
        if (rating > best) {
          best = rating;
          tied.length = 0;
        }
        if (rating === best) tied.push(choice);
      }
      if (tied.length === 0) return candidates[0]!;
      return tied[nextInt(rng, tied.length).value]!;
    },
  };
}

export const heuristicBot = createHeuristicBot();
