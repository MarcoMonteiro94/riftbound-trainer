import {
  cardInstanceId,
  getMight,
  ASSIGN_COMBAT_DAMAGE,
  activatedAbilitiesOf,
  keywordsOf,
  locateCard,
  nextInt,
  objectsMatching,
  opponentOf,
  type Ability,
  type BattlefieldState,
  type CardDefinition,
  type CardInstanceId,
  type CostExpr,
  type EvalContext,
  type IntentInput,
  type KeywordId,
  type KeywordInstance,
  type ObjectFilter,
  type ObjectRef,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { dependentKeywordAbilities } from "@/lib/sim/engine/dsl/dependent-keywords";
import { modeStepOf } from "@/lib/sim/engine/dsl/modes";
import { effectOfItem, targetSpecsOf } from "@/lib/sim/engine/dsl/targets";
import { tokenDefinitionId } from "@/lib/sim/engine/dsl/token";
import { runesOf } from "@/lib/sim/engine/payment";
import type { Bot, BotInput } from "./bot";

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
  readonly controller: Seat;
  readonly friendly: boolean;
  readonly might: number;
  readonly lethal: number;
  readonly assault: number;
  readonly shield: number;
  readonly tank: boolean;
  readonly backline: boolean;
  readonly stunned: boolean;
  readonly exhausted: boolean;
  readonly damage: number;
  readonly token: boolean;
  readonly onBoard: boolean;
}

interface TargetInfo {
  readonly id: CardInstanceId;
  readonly friendly: boolean;
  readonly unit: boolean;
  readonly might: number;
  readonly worth: number;
  readonly exhausted: boolean;
  readonly stunned: boolean;
  readonly damage: number;
  readonly token: boolean;
  readonly onBoard: boolean;
  readonly atBattlefield: boolean;
  readonly atBase: boolean;
  readonly atShowdown: boolean;
}

interface TargetStats {
  readonly infos: readonly TargetInfo[];
  readonly friends: readonly TargetInfo[];
  readonly enemies: readonly TargetInfo[];
}

interface ChooseSpec {
  readonly bind: string;
  readonly filter: ObjectFilter;
  readonly count: number | "anyNumber" | { readonly exact: number } | { readonly upTo: number };
}

interface StepEnv {
  readonly known: Readonly<Record<string, ObjectFilter>>;
  readonly chooses: ReadonlyMap<string, ChooseSpec>;
  readonly sourceId: CardInstanceId | null;
  readonly sourceDef: CardDefinition | undefined;
  readonly sourceType: "spell" | "ability" | undefined;
}

interface ChooseDecisionCache {
  readonly effect: Step | undefined;
  readonly chosenStep: Step | undefined;
  readonly env: StepEnv;
  readonly action: string | undefined;
  readonly blink: boolean;
  giveMightBeneficial?: boolean | null;
}

interface EvalContextBot {
  readonly input: BotInput;
  readonly weights: HeuristicWeights;
  readonly seat: Seat;
  readonly units: Map<CardInstanceId, Unit | null>;
  readonly board: Map<CardInstanceId, readonly Unit[]>;
  readonly stats: Map<ObjectFilter, Map<string, TargetStats | null>>;
  readonly decisionCache: Map<string, ChooseDecisionCache>;
  readonly depth: number;
}

interface StepEnvInput {
  readonly effect: Step | undefined;
  readonly sourceId: CardInstanceId | null;
  readonly sourceDef: CardDefinition | undefined;
  readonly sourceType: "spell" | "ability" | undefined;
}

function definition({ view, defs }: BotInput, id: string | undefined) {
  const card = id === undefined ? undefined : view.cards[cardInstanceId(id)];
  return card && defs[card.defId];
}

function makeContext(
  input: BotInput,
  weights: HeuristicWeights,
  seat: Seat = input.seat,
  depth = 0,
): EvalContextBot {
  return {
    input,
    weights,
    seat,
    units: new Map(),
    board: new Map(),
    stats: new Map(),
    decisionCache: new Map(),
    depth,
  };
}

function withSeat(ctx: EvalContextBot, seat: Seat): EvalContextBot {
  return {
    input: ctx.input,
    weights: ctx.weights,
    seat,
    units: new Map(),
    board: new Map(),
    stats: new Map(),
    decisionCache: new Map(),
    depth: ctx.depth,
  };
}

function numericKeyword(instance: KeywordInstance): number {
  return typeof instance.value === "number" ? instance.value : 1;
}

function readUnit(ctx: EvalContextBot, id: CardInstanceId): Unit | null {
  if (ctx.units.has(id)) return ctx.units.get(id) ?? null;
  const { view, defs } = ctx.input;
  const card = view.cards[id];
  if (!card) {
    ctx.units.set(id, null);
    return null;
  }
  const def = defs[card.defId];
  const isUnit = def?.type === "unit" || def?.unitGear === true;
  if (!isUnit) {
    ctx.units.set(id, null);
    return null;
  }
  let might = 0;
  try {
    might = getMight(view, defs, id, ctx.input.rules.effectProviders);
  } catch {
    might = def?.might ?? 0;
  }
  let assault = 0;
  let shield = 0;
  let tank = false;
  let backline = false;
  try {
    const keywords = keywordsOf(view, defs, id, ctx.input.rules.effectProviders);
    for (const keyword of keywords) {
      if (keyword.id === "assault")
        assault += typeof keyword.value === "number" ? keyword.value : 1;
      else if (keyword.id === "shield")
        shield += typeof keyword.value === "number" ? keyword.value : 1;
      else if (keyword.id === "tank") tank = true;
      else if (keyword.id === "backline") backline = true;
    }
  } catch {
    // A projected placeholder or a card outside the map's definitions.
  }
  const where = locateCard(view, id);
  const onBoard =
    where?.zone === "base" ||
    (where?.zone === "battlefield" && (where.slot === "units" || where.slot === "gear"));
  const unit: Unit = {
    id,
    controller: card.controller,
    friendly: card.controller === ctx.seat,
    might: Math.max(0, might),
    lethal: Math.max(1, Math.max(0, might) - card.damage),
    assault,
    shield,
    tank,
    backline,
    stunned: card.stunned === true,
    exhausted: card.exhausted === true,
    damage: card.damage,
    token: card.token === true,
    onBoard,
  };
  ctx.units.set(id, unit);
  return unit;
}

/** Estimate casualties with Tank first, Backline last, then cheaper lethal. */
function casualties(units: readonly Unit[], damage: number): Unit[] {
  const killed: Unit[] = [];
  const ordered = [...units].sort((a, b) => {
    const priority = (unit: Unit) => (unit.tank ? 0 : unit.backline ? 2 : 1);
    return priority(a) - priority(b) || a.lethal - b.lethal;
  });
  for (const unit of ordered) {
    if (damage < unit.lethal) continue;
    killed.push(unit);
    damage -= unit.lethal;
  }
  return killed;
}

function captureValue(
  ctx: EvalContextBot,
  field: BattlefieldState,
  weights: HeuristicWeights,
): number {
  const { view } = ctx.input;
  const scored = view.scoredThisTurn[ctx.seat];
  if (scored.includes(field.card)) return weights.conquer;
  if (view.players[ctx.seat].points < view.victoryScore - 1) {
    return weights.conquer + weights.point;
  }
  const winning = view.battlefields.every(
    (other) => other === field || scored.includes(other.card),
  );
  return weights.conquer + (winning ? weights.point * 10 : 0);
}

function fieldDelta(
  ctx: EvalContextBot,
  field: BattlefieldState,
  before: readonly Unit[],
  after: readonly Unit[],
  weights: HeuristicWeights,
): number {
  const friends = after.filter((unit) => unit.friendly);
  const enemies = after.filter((unit) => !unit.friendly);
  const beforeFriends = before.filter((unit) => unit.friendly);
  const hold = (units: readonly Unit[]) =>
    units.length
      ? weights.hold +
        Math.min(
          units.reduce((total, unit) => total + unit.might, 0),
          10,
        ) *
          0.2
      : 0;
  if (field.controller === ctx.seat) {
    if (enemies.length === 0) {
      // Control is lost when the last unit leaves: abandoning a held field
      // gives up the next Hold and exposes it to a free Conquer.
      if (beforeFriends.length > 0 && friends.length === 0) {
        return -(weights.conquer + weights.point);
      }
      return hold(friends) - hold(beforeFriends);
    }
    if (friends.length === 0) {
      return -(captureValue(ctx, field, weights) + weights.hold);
    }
    const defenders = friends
      .filter((unit) => !unit.stunned)
      .reduce((total, unit) => total + unit.might + unit.shield, 0);
    const attackers = enemies
      .filter((unit) => !unit.stunned)
      .reduce((total, unit) => total + unit.might + unit.assault, 0);
    const defendersLost = casualties(friends, attackers);
    const attackersLost = casualties(enemies, defenders);
    const tradeValue = (unit: Unit) => 1 + unit.might + unit.assault + unit.shield;
    const trade =
      (attackersLost.reduce((total, unit) => total + tradeValue(unit), 0) -
        defendersLost.reduce((total, unit) => total + tradeValue(unit), 0)) *
      weights.damageTrade;
    const lostControl =
      beforeFriends.length > 0 && friends.length === 0 ? -(weights.conquer + weights.point) : 0;
    return trade + lostControl;
  }
  if (friends.length === 0) return 0;
  if (enemies.length === 0) return captureValue(ctx, field, weights);

  const attackerMight = friends
    .filter((unit) => !unit.stunned)
    .reduce((total, unit) => total + unit.might + unit.assault, 0);
  const defenderMight = enemies
    .filter((unit) => !unit.stunned)
    .reduce((total, unit) => total + unit.might + unit.shield, 0);
  const losses = casualties(friends, defenderMight);
  const kills = casualties(enemies, attackerMight);
  const tradeValue = (unit: Unit) => 1 + unit.might + unit.assault + unit.shield;
  const trade =
    (kills.reduce((total, unit) => total + tradeValue(unit), 0) -
      losses.reduce((total, unit) => total + tradeValue(unit), 0)) *
    weights.damageTrade;
  const takesControl = kills.length === enemies.length && losses.length < friends.length;
  if (takesControl) return trade + captureValue(ctx, field, weights);
  // Even trades and chipping defenders contest a field the opponent holds; only
  // clearly losing attacks are worse than staying home.
  return trade + 0.25 + 0.15 * kills.length;
}

function boardOf(ctx: EvalContextBot): Map<CardInstanceId, readonly Unit[]> {
  if (ctx.board.size > 0) return ctx.board;
  for (const field of ctx.input.view.battlefields) {
    const units = field.units
      .map((id) => readUnit(ctx, id))
      .filter((unit): unit is Unit => unit !== null);
    ctx.board.set(field.card, units);
  }
  return ctx.board;
}

/**
 * Copy only the public unit layout for a placement or Standard Move. Estimates
 * stop at combat and control: a projection cannot execute engine transitions,
 * which can mint IDs, reveal cards or resume private continuations.
 */
function placement(
  ctx: EvalContextBot,
  board: ReadonlyMap<CardInstanceId, readonly Unit[]>,
  arriving: readonly Unit[],
  destination: string | undefined,
  weights: HeuristicWeights,
): number {
  const moved = new Set(arriving.map((unit) => unit.id));
  let score = 0;
  for (const field of ctx.input.view.battlefields) {
    const before = board.get(field.card) ?? [];
    const after = before.filter((unit) => !moved.has(unit.id));
    if (destination === field.card) after.push(...arriving);
    if (after.length !== before.length || destination === field.card) {
      score += fieldDelta(ctx, field, before, after, weights);
    }
  }
  return score;
}

function hasBoundRef(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasBoundRef);
  if (value === null || typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value)) {
    if (key === "bound" && typeof child === "string") return true;
    if (hasBoundRef(child)) return true;
  }
  return false;
}

function stripBoundRefs(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripBoundRefs).filter((item) => item !== undefined);
  }
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if (typeof record.bound === "string") return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    const stripped = stripBoundRefs(child);
    if (stripped !== undefined) out[key] = stripped;
  }
  return out;
}

function targetInfo(ctx: EvalContextBot, id: CardInstanceId): TargetInfo | null {
  const card = ctx.input.view.cards[id];
  if (!card) return null;
  const def = ctx.input.defs[card.defId];
  const unit = readUnit(ctx, id);
  const where = locateCard(ctx.input.view, id);
  const onBoard =
    where?.zone === "base" ||
    (where?.zone === "battlefield" && (where.slot === "units" || where.slot === "gear"));
  const atBattlefield = where?.zone === "battlefield";
  const atBase = where?.zone === "base";
  const showdown = ctx.input.view.showdown;
  const atShowdown =
    atBattlefield &&
    where?.zone === "battlefield" &&
    showdown !== null &&
    ctx.input.view.battlefields[where.battlefield]?.card === showdown.battlefield;
  const isUnit = unit !== null;
  const mayBeUnit = isUnit || def?.type === "unit" || def?.unitGear === true;
  const might = unit?.might ?? (mayBeUnit ? Math.max(0, def?.might ?? 0) : 0);
  const worth = isUnit
    ? 1.4 + might * 0.8
    : def?.type === "gear"
      ? 1 + (def.mightBonus ?? 0) * 0.4
      : 0.8;
  return {
    id,
    friendly: card.controller === ctx.seat,
    unit: mayBeUnit,
    might,
    worth,
    exhausted: unit?.exhausted ?? card.exhausted === true,
    stunned: card.stunned === true,
    damage: card.damage,
    token: card.token === true,
    onBoard,
    atBattlefield,
    atBase,
    atShowdown,
  };
}

function statsFromInfos(infos: readonly TargetInfo[]): TargetStats {
  return {
    infos,
    friends: infos.filter((info) => info.friendly),
    enemies: infos.filter((info) => !info.friendly),
  };
}

function sourceInfo(ctx: EvalContextBot, env: StepEnv): TargetInfo | null {
  if (env.sourceId !== null) {
    const info = targetInfo(ctx, env.sourceId);
    if (info) return info;
  }
  const def = env.sourceDef;
  if (!def) return null;
  const unit = def.type === "unit" || def.unitGear === true;
  const might = unit ? Math.max(0, def.might ?? 0) : 0;
  return {
    id: cardInstanceId("self"),
    friendly: true,
    unit,
    might,
    worth: unit ? 1.4 + might * 0.8 : 1,
    exhausted: false,
    stunned: false,
    damage: 0,
    token: false,
    onBoard: true,
    atBattlefield: false,
    atBase: false,
    atShowdown: false,
  };
}

function statsForFilter(
  ctx: EvalContextBot,
  filter: ObjectFilter,
  env: StepEnv,
): TargetStats | null {
  if (filter.self === true) {
    const info = sourceInfo(ctx, env);
    return info ? statsFromInfos([info]) : null;
  }
  let bySource = ctx.stats.get(filter);
  if (bySource === undefined) {
    bySource = new Map();
    ctx.stats.set(filter, bySource);
  }
  const key = `${env.sourceId ?? ""}:${env.sourceType ?? ""}`;
  if (bySource.has(key)) return bySource.get(key) ?? null;

  const evalCtx: EvalContext = {
    defs: ctx.input.defs,
    rules: ctx.input.rules,
    source: env.sourceId,
    ...(env.sourceType === undefined ? {} : { sourceType: env.sourceType }),
    controller: ctx.seat,
    bindings: {},
  };
  const match = (candidate: ObjectFilter): CardInstanceId[] | null => {
    try {
      return objectsMatching(ctx.input.view, candidate, evalCtx);
    } catch {
      return null;
    }
  };
  let ids = match(filter);
  if ((ids === null || ids.length === 0) && hasBoundRef(filter)) {
    const stripped = stripBoundRefs(filter);
    if (stripped !== null && typeof stripped === "object" && !Array.isArray(stripped)) {
      ids = match(stripped as ObjectFilter) ?? ids;
    }
  }
  if (ids === null) {
    bySource.set(key, null);
    return null;
  }
  const infos = ids
    .map((id) => targetInfo(ctx, id))
    .filter((info): info is TargetInfo => info !== null);
  const result = statsFromInfos(infos);
  bySource.set(key, result);
  return result;
}

function collectChooses(step: Step | undefined, out: Map<string, ChooseSpec>): void {
  if (step === undefined) return;
  switch (step.kind) {
    case "choose":
      out.set(step.bind, { bind: step.bind, filter: step.filter, count: step.count });
      return;
    case "split":
      out.set(step.bind, {
        bind: step.bind,
        filter: step.filter,
        count: { upTo: step.upTo ?? 3 },
      });
      return;
    case "sequence":
      for (const part of step.steps) collectChooses(part, out);
      return;
    case "if":
    case "ifYouDid":
      collectChooses(step.then, out);
      collectChooses(step.else, out);
      return;
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      collectChooses(step.step, out);
      return;
    case "doThisWhen":
      for (const branch of step.branches) collectChooses(branch.step, out);
      return;
    case "chooseMode":
      for (const mode of step.modes) collectChooses(mode, out);
      return;
    case "doModes":
      for (const mode of step.modes) for (const part of mode) collectChooses(part, out);
      return;
    case "createDelayed": {
      const ability = step.delayed.ability;
      if (ability.kind === "activated" || ability.kind === "triggered") {
        collectChooses(ability.effect, out);
      }
      return;
    }
    default:
      return;
  }
}

function makeEnv(ctx: EvalContextBot, input: StepEnvInput): StepEnv {
  const chooses = new Map<string, ChooseSpec>();
  collectChooses(input.effect, chooses);
  const known: Record<string, ObjectFilter> = {};
  for (const [bind, spec] of chooses) known[bind] = spec.filter;
  return {
    known,
    chooses,
    sourceId: input.sourceId,
    sourceDef: input.sourceDef,
    sourceType: input.sourceType,
  };
}

function chooseCount(count: ChooseSpec["count"] | undefined): number {
  if (count === undefined) return 1;
  if (typeof count === "number") return count;
  if (count === "anyNumber") return 3;
  if ("exact" in count) return count.exact;
  return count.upTo;
}

function frameBindingIds(ctx: EvalContextBot, bind: string): readonly CardInstanceId[] {
  const items = [...ctx.input.view.chain.items].reverse();
  for (const item of items) {
    const target = item.frame?.targets?.[bind];
    if (Array.isArray(target)) return target;
    const value = item.frame?.bindings?.[bind];
    if (Array.isArray(value)) {
      return value.filter((entry): entry is CardInstanceId => typeof entry === "string");
    }
  }
  return [];
}

function resolveTarget(
  ctx: EvalContextBot,
  env: StepEnv,
  ref: ObjectRef | undefined,
): { stats: TargetStats | null; count: number } | null {
  if (ref === undefined) return null;
  if (ref === "self") {
    const info = sourceInfo(ctx, env);
    return { stats: info ? statsFromInfos([info]) : null, count: 1 };
  }
  if (typeof ref === "object" && "bound" in ref) {
    const spec = env.chooses.get(ref.bound);
    if (spec) {
      return {
        stats: statsForFilter(ctx, spec.filter, env),
        count: chooseCount(spec.count),
      };
    }
    const filter = env.known[ref.bound];
    if (filter) {
      return {
        stats: statsForFilter(ctx, filter, env),
        count: 1,
      };
    }
    const bound = frameBindingIds(ctx, ref.bound);
    if (bound.length > 0) {
      const infos = bound
        .map((id) => targetInfo(ctx, id))
        .filter((info): info is TargetInfo => info !== null);
      return {
        stats: statsFromInfos(infos),
        count: Math.max(1, infos.length),
      };
    }
    return { stats: null, count: 1 };
  }
  if (typeof ref === "object") {
    return { stats: statsForFilter(ctx, ref, env), count: Number.POSITIVE_INFINITY };
  }
  return null;
}

function sumTop(values: readonly number[], count: number): number {
  const sorted = [...values].sort((a, b) => b - a);
  const limit = Number.isFinite(count)
    ? Math.min(sorted.length, Math.max(0, Math.trunc(count)))
    : sorted.length;
  let total = 0;
  for (let index = 0; index < limit; index += 1) total += sorted[index]!;
  return total;
}

function outcome(
  resolved: { stats: TargetStats | null; count: number } | null,
  beneficial: boolean,
  per: (info: TargetInfo) => number,
  fallback: number,
): number {
  if (resolved === null || resolved.stats === null) return fallback;
  const { stats, count } = resolved;
  const friends = stats.friends.map(per);
  const enemies = stats.enemies.map(per);
  if (beneficial) {
    if (friends.length > 0) return sumTop(friends, count);
    if (enemies.length > 0) return -sumTop(enemies, count);
    return 0;
  }
  if (enemies.length > 0) return sumTop(enemies, count);
  if (friends.length > 0) return -sumTop(friends, count);
  return 0;
}

function estimateAmount(
  ctx: EvalContextBot,
  amount: unknown,
  fallback: number,
  env: StepEnv,
): number {
  if (typeof amount === "number") return amount;
  if (amount === "any") return 3;
  if (amount === undefined || amount === null) return fallback;
  if (typeof amount !== "object") return fallback;
  const record = amount as Record<string, unknown>;
  if (typeof record.upTo === "number") return record.upTo;
  if (typeof record.bound === "string") return fallback;
  if ("live" in record) return estimateAmount(ctx, record.live, fallback, env);
  if ("negate" in record) return -estimateAmount(ctx, record.negate, fallback, env);
  if ("multiply" in record) {
    const product = record.multiply as { factor?: number; amount?: unknown };
    return (product.factor ?? 1) * estimateAmount(ctx, product.amount, fallback, env);
  }
  if ("mightOf" in record) {
    const ref = record.mightOf as ObjectRef;
    if (ref === "self") return env.sourceDef?.might ?? fallback;
    const resolved = resolveTarget(ctx, env, ref);
    const infos = resolved?.stats?.infos ?? [];
    return infos.reduce((max, info) => Math.max(max, info.might), fallback);
  }
  if ("highestMightOf" in record) {
    const stats = statsForFilter(ctx, record.highestMightOf as ObjectFilter, env);
    return (stats?.infos ?? []).reduce((max, info) => Math.max(max, info.might), 0);
  }
  if ("countOf" in record) {
    const stats = statsForFilter(ctx, record.countOf as ObjectFilter, env);
    return stats?.infos.length ?? fallback;
  }
  if ("costOf" in record) {
    const ref = record.costOf as ObjectRef;
    const def = ref === "self" ? env.sourceDef : undefined;
    const part = record.part as string | undefined;
    if (def && part === "power") return def.powerCost.length;
    return def?.energyCost ?? fallback;
  }
  if ("damageOn" in record) {
    const ref = record.damageOn as ObjectRef;
    if (ref === "self" && env.sourceId !== null) {
      return ctx.input.view.cards[env.sourceId]?.damage ?? 0;
    }
    const resolved = resolveTarget(ctx, env, ref);
    return (resolved?.stats?.infos ?? []).reduce((max, info) => Math.max(max, info.damage), 0);
  }
  if ("assaultOf" in record) {
    const ref = record.assaultOf as ObjectRef;
    if (ref === "self" && env.sourceDef) {
      return (
        env.sourceDef.keywords
          ?.filter((keyword) => keyword.id === "assault")
          .reduce((total, keyword) => total + numericKeyword(keyword), 0) ?? 0
      );
    }
    const resolved = resolveTarget(ctx, env, ref);
    const info = resolved?.stats?.infos[0];
    if (!info) return 0;
    const unit = readUnit(ctx, info.id);
    return unit?.assault ?? 0;
  }
  if ("shieldOf" in record) {
    const ref = record.shieldOf as ObjectRef;
    if (ref === "self" && env.sourceDef) {
      return (
        env.sourceDef.keywords
          ?.filter((keyword) => keyword.id === "shield")
          .reduce((total, keyword) => total + numericKeyword(keyword), 0) ?? 0
      );
    }
    const resolved = resolveTarget(ctx, env, ref);
    const info = resolved?.stats?.infos[0];
    if (!info) return 0;
    const unit = readUnit(ctx, info.id);
    return unit?.shield ?? 0;
  }
  if ("points" in record) {
    const whose = record.points === "opponent" ? opponentOf(ctx.seat) : ctx.seat;
    return ctx.input.view.players[whose].points;
  }
  if ("countersOn" in record) {
    const ref = record.countersOn as ObjectRef;
    if (ref === "self" && env.sourceId !== null) {
      const counters = ctx.input.view.cards[env.sourceId]?.counters ?? {};
      if (typeof record.counter === "string") return counters[record.counter] ?? 0;
      return Object.values(counters).reduce((total, n) => total + n, 0);
    }
    return fallback;
  }
  if ("attachmentMightOf" in record) {
    return fallback;
  }
  if ("empowerTimesOf" in record) return 1;
  if ("dealtDamageThisTurn" in record) return 0;
  if ("excessDamage" in record) return 0;
  if ("tagsAmong" in record) return 1;
  if ("playedThisTurn" in record) return 1;
  if ("turnCount" in record) return 1;
  if ("heldPointsThisTurn" in record) return 0;
  if ("countOfSeats" in record) return 1;
  return fallback;
}

const KEYWORD_VALUE: Readonly<Record<KeywordId, number>> = Object.freeze({
  accelerate: 0.45,
  action: 0.15,
  assault: 0.45,
  deathknell: 0.2,
  deflect: 0.3,
  ganking: 0.5,
  hidden: 0.4,
  legion: 0.25,
  reaction: 0.2,
  shield: 0.4,
  tank: 0.5,
  temporary: 0.1,
  vision: 0.1,
  equip: 0.3,
  quickDraw: 0.25,
  repeat: 0.25,
  weaponmaster: 0.35,
  ambush: 0.5,
  hunt: 0.2,
  level: 0.1,
  unique: 0,
  backline: 0.3,
  empower: 0.15,
  empowered: 0.15,
  flow: 0.25,
  deploy: 0.2,
  disarm: 0.2,
  showOff: 0.15,
});

function keywordValueEstimate(id: KeywordId, value: KeywordInstance["value"]): number {
  const base = KEYWORD_VALUE[id] ?? 0.15;
  switch (id) {
    case "assault":
    case "shield":
    case "deflect":
    case "hunt":
    case "disarm": {
      const amount = typeof value === "number" ? value : 1;
      return base * Math.max(0, amount);
    }
    default:
      return base;
  }
}

function keywordInstanceEstimate(keyword: KeywordInstance): number {
  return keywordValueEstimate(keyword.id, keyword.value);
}

function keywordsValue(keywords: readonly KeywordInstance[] | undefined): number {
  return (keywords ?? []).reduce((total, keyword) => total + keywordInstanceEstimate(keyword), 0);
}

function costValue(ctx: EvalContextBot, cost: CostExpr | undefined, factor = 1): number {
  if (!cost) return 0;
  let value =
    (cost.energy ?? 0) * ctx.weights.energy + (cost.power?.length ?? 0) * ctx.weights.power;
  value += (cost.discard?.count ?? 0) * 0.8;
  value += (cost.recycleFromTrash?.count ?? 0) * 0.25;
  value += (cost.spendXp ?? 0) * 0.25;
  if (cost.exhaustSelf) value += 0.1;
  if (cost.recycleSelf) value += 0.2;
  if (cost.banishSelf) value += 0.35;
  if (cost.killSelf) value += 0.45;
  if (cost.disempowerSelf) value += 0.1;
  for (const key of [
    "kill",
    "exhaust",
    "recycle",
    "returnToHand",
    "banish",
    "spendBuff",
  ] as const) {
    const part = cost[key];
    if (!part) continue;
    const count = part.count === "anyNumber" ? 2 : (part.count ?? 1);
    value += count * 0.35;
  }
  return value * factor;
}

function passiveEffectValue(
  ctx: EvalContextBot,
  ability: Ability,
  env: StepEnv,
  ignoreCondition = false,
): number {
  if (ability.kind !== "passive") return 0;
  let total = 0;
  for (const effect of ability.effects) {
    const op = effect.op;
    if (op.kind === "modifyMight") {
      const amount =
        typeof op.amount === "number" ? op.amount : estimateAmount(ctx, op.amount, 1, env);
      total += Math.max(-1, Math.min(3, amount * 0.8));
    } else if (op.kind === "grantKeyword") {
      total += keywordInstanceEstimate(op.keyword) * 0.8;
    } else if (op.kind === "removeKeyword") {
      total -= 0.15;
    } else if (op.kind === "restriction") {
      total -= 0.25;
    } else if (op.kind === "setBaseMight") {
      total += (typeof op.value === "number" ? op.value : 0) * 0.6;
    } else if (op.kind === "modifyCost") {
      total += op.discount !== undefined ? 0.4 : 0.15;
    } else if (op.kind === "untargetable" || op.kind === "permission") {
      total += 0.3;
    } else {
      total += 0.15;
    }
  }
  const condition = ability.condition;
  if (ignoreCondition || condition === undefined) return Math.min(3, total);
  return Math.min(3, total * 0.5 + 0.1);
}

function triggerFactor(ability: Extract<Ability, { kind: "triggered" }>): number {
  const trigger = ability.trigger;
  if (trigger.event === "cardPlayed") {
    return trigger.filter?.self === true ? 1 : 0.35;
  }
  if (trigger.event === "unitMoved") return 0.5;
  if (trigger.event === "combatStarted") return 0.5;
  if (trigger.event === "scored") {
    if (trigger.method === "conquer") return 0.45;
    if (trigger.method === "hold") return 0.3;
    return 0.35;
  }
  if (trigger.event === "unitKilled") return 0.3;
  if (trigger.event === "phaseStarted" || trigger.event === "stepStarted") return 0.35;
  if (trigger.event === "exhausted") return 0.35;
  if (trigger.event === "readied") return 0.25;
  if (trigger.event === "targeted") return 0.25;
  if (trigger.event === "showdownStarted") return 0.25;
  if (trigger.event === "combatEnded") return 0.25;
  if (trigger.event === "becameMighty") return 0.2;
  if (trigger.event === "returnedToHand") return 0.25;
  if (trigger.event === "abilityActivated") return 0.2;
  return 0.25;
}

/** "Banish me, then play me" (Ekko - Revolutionary): value re-entering ready and undamaged. */
function replayValue(
  ctx: EvalContextBot,
  step: Step | undefined,
  sourceId: CardInstanceId | null,
): number | null {
  if (step?.kind !== "sequence") return null;
  const replays =
    step.steps.some((part) => part.kind === "banish" && part.target === "self") &&
    step.steps.some((part) => part.kind === "playCardFrom");
  if (!replays) return null;
  const card = sourceId === null ? undefined : ctx.input.view.cards[sourceId];
  if (!card) return 0;
  return (card.exhausted ? 2 : 0) + Math.min(card.damage, 4) * 0.5;
}

function abilityEffectValue(
  ctx: EvalContextBot,
  effect: Step,
  sourceId: CardInstanceId | null,
  sourceDef: CardDefinition | undefined,
  sourceType: "spell" | "ability",
): number {
  const replay = replayValue(ctx, effect, sourceId);
  if (replay !== null) return replay;
  return stepValue(
    ctx,
    effect,
    makeEnv(ctx, {
      effect,
      sourceId,
      sourceDef,
      sourceType,
    }),
  );
}

function abilityEstimate(ctx: EvalContextBot, ability: Ability, env: StepEnv): number {
  if (ability.kind === "passive") {
    return passiveEffectValue(ctx, ability, env);
  }
  if (ability.kind === "replacement") {
    return 0.35;
  }
  if (ability.kind === "activated") {
    const effect = abilityEffectValue(ctx, ability.effect, env.sourceId, env.sourceDef, "ability");
    const net = effect - costValue(ctx, ability.cost);
    return net > 0 ? Math.min(1.5, net * 0.3) : 0;
  }
  const effect = abilityEffectValue(ctx, ability.effect, env.sourceId, env.sourceDef, "ability");
  if (!Number.isFinite(effect) || effect <= 0) return 0;
  const net = Math.max(0, effect - costValue(ctx, ability.cost) * 0.8);
  const conditionFactor = ability.trigger.condition === undefined ? 1 : 0.6;
  return Math.min(4, net * triggerFactor(ability) * conditionFactor);
}

function abilitiesValue(
  ctx: EvalContextBot,
  abilities: readonly Ability[] | undefined,
  env: StepEnv,
): number {
  if (!abilities?.length) return 0;
  let total = 0;
  for (const ability of abilities) total += abilityEstimate(ctx, ability, env);
  return Math.min(6, total);
}

function hasKeywordNamed(keywords: readonly KeywordInstance[] | undefined, id: KeywordId): boolean {
  return keywords?.some((keyword) => keyword.id === id) ?? false;
}

function isUnitDef(def: CardDefinition): boolean {
  return def.type === "unit" || def.unitGear === true;
}

function tokenUnitValue(ctx: EvalContextBot, tokenName: string): number {
  const def = ctx.input.defs[tokenDefinitionId(tokenName)];
  if (def) {
    if (isUnitDef(def)) {
      return (
        (1 + Math.max(0, def.might ?? 0)) * ctx.weights.unit +
        keywordsValue(def.keywords) +
        abilitiesValue(
          ctx,
          def.abilities,
          makeEnv(ctx, {
            effect: undefined,
            sourceId: null,
            sourceDef: def,
            sourceType: "ability",
          }),
        )
      );
    }
    return 1 + keywordValueEstimate("deploy", undefined) + keywordsValue(def.keywords);
  }
  return 3;
}

function tokenStepValue(
  ctx: EvalContextBot,
  step: Extract<Step, { kind: "playToken" | "createToken" }>,
  env: StepEnv,
): number {
  const count = Math.max(0, Math.min(5, estimateAmount(ctx, step.count, 1, env)));
  if (count === 0) return 0;
  const unitValue = tokenUnitValue(ctx, step.token);
  const stepKeywords = keywordsValue(step.keywords);
  return (unitValue + stepKeywords) * count;
}

const keyedMovements = (destination: unknown): "base" | "other" => {
  if (destination === "base") return "base";
  if (typeof destination === "object" && destination !== null) {
    const record = destination as Record<string, unknown>;
    if ("baseOf" in record) return "base";
  }
  return "other";
};

function moveStepValue(
  ctx: EvalContextBot,
  step: Extract<Step, { kind: "move" }>,
  env: StepEnv,
): number {
  const resolved = resolveTarget(ctx, env, step.units);
  const destination = keyedMovements(step.to);
  const per = (info: TargetInfo) => 0.4 + info.might * 0.2;
  if (destination === "base") {
    if (
      ctx.seat === ctx.input.seat &&
      env.sourceType !== "ability" &&
      ctx.input.view.showdown === null
    ) {
      return outcome(resolved, false, per, 0);
    }
    if (env.sourceType === "ability") return outcome(resolved, true, per, 0.25);
    return outcome(resolved, true, per, 0.4);
  }
  if (resolved === null || resolved.stats === null) return 0.5 * temporaryFactor(ctx);
  if (resolved.stats.friends.length > 0 && resolved.stats.enemies.length === 0) {
    return sumTop(resolved.stats.friends.map(per), resolved.count) * temporaryFactor(ctx);
  }
  if (resolved.stats.enemies.length > 0 && resolved.stats.friends.length === 0) {
    return sumTop(resolved.stats.enemies.map(per), resolved.count);
  }
  const friendGain = sumTop(resolved.stats.friends.map(per), resolved.count);
  const enemyGain = sumTop(resolved.stats.enemies.map(per), resolved.count);
  return Math.max(friendGain, enemyGain) * temporaryFactor(ctx);
}

function currentCounterValue(ctx: EvalContextBot): number {
  if (ctx.depth >= 3) return 1;
  const { view } = ctx.input;
  let best = 0;
  for (const item of view.chain.items) {
    if (item.controller === ctx.seat) continue;
    if (item.id === view.chain.resolvingItem) continue;
    const effect = effectOfItem(view, item, ctx.input.defs);
    if (effect === undefined) {
      best = Math.max(best, 0.5);
      continue;
    }
    const itemDef =
      item.sourceId === undefined
        ? undefined
        : (() => {
            const card = view.cards[item.sourceId];
            return card ? ctx.input.defs[card.defId] : undefined;
          })();
    const otherCtx = { ...withSeat(ctx, item.controller), depth: ctx.depth + 1 };
    const itemEnv = makeEnv(otherCtx, {
      effect,
      sourceId: item.sourceId ?? null,
      sourceDef: itemDef,
      sourceType: item.kind === "card" ? "spell" : "ability",
    });
    const value = Math.max(0, stepValue(otherCtx, effect, itemEnv));
    const adjusted = item.kind === "card" ? value + 0.5 : value - 1;
    best = Math.max(best, adjusted);
  }
  return best;
}

function counterTargetValue(ctx: EvalContextBot, candidate: string): number {
  if (ctx.depth >= 3) return 0.5;
  const { view } = ctx.input;
  const item = view.chain.items.find(
    (candidateItem) =>
      candidateItem.sourceId === candidate ||
      (candidateItem.kind === "ability" && String(candidateItem.id) === candidate),
  );
  if (!item) {
    const card = view.cards[cardInstanceId(candidate)];
    if (!card) return 0.5;
    return card.controller === ctx.seat ? -0.5 : 0.5;
  }
  if (item.controller === ctx.seat) return -1;
  const effect = effectOfItem(view, item, ctx.input.defs);
  if (effect === undefined) return 0.5;
  const itemDef =
    item.sourceId === undefined
      ? undefined
      : (() => {
          const card = view.cards[item.sourceId];
          return card ? ctx.input.defs[card.defId] : undefined;
        })();
  const otherCtx: EvalContextBot = {
    ...withSeat(ctx, item.controller),
    depth: ctx.depth + 1,
  };
  const itemEnv = makeEnv(otherCtx, {
    effect,
    sourceId: item.sourceId ?? null,
    sourceDef: itemDef,
    sourceType: item.kind === "card" ? "spell" : "ability",
  });
  const value = Math.max(0, stepValue(otherCtx, effect, itemEnv));
  return item.kind === "card" ? value + 0.5 : value - 1;
}

function temporaryFactor(ctx: EvalContextBot): number {
  const { view } = ctx.input;
  const active =
    view.showdown !== null ||
    view.chain.items.length > 0 ||
    view.turn.turnPlayer !== ctx.seat ||
    view.turn.phase !== "main";
  return active ? 1 : 0.25;
}

function isTemporary(duration: string | undefined): boolean {
  return duration !== undefined && duration !== "permanent" && duration !== "whileSourceOnBoard";
}

function containsStepKind(step: Step | undefined, kinds: ReadonlySet<string>): boolean {
  if (step === undefined) return false;
  if (kinds.has(step.kind)) return true;
  switch (step.kind) {
    case "sequence":
      return step.steps.some((part) => containsStepKind(part, kinds));
    case "if":
    case "ifYouDid":
      return containsStepKind(step.then, kinds) || containsStepKind(step.else, kinds);
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      return containsStepKind(step.step, kinds);
    case "doThisWhen":
      return step.branches.some((branch) => containsStepKind(branch.step, kinds));
    case "chooseMode":
      return step.modes.some((mode) => containsStepKind(mode, kinds));
    case "doModes":
      return step.modes.some((mode) => mode.some((part) => containsStepKind(part, kinds)));
    default:
      return false;
  }
}

function blinkEffect(step: Step | undefined): boolean {
  return (
    containsStepKind(step, new Set(["banish"])) && containsStepKind(step, new Set(["playCardFrom"]))
  );
}

function onPlayValue(
  ctx: EvalContextBot,
  def: CardDefinition,
  sourceId: CardInstanceId | null,
): number {
  let total = 0;
  for (const ability of definitionAbilities(def)) {
    if (ability.kind !== "triggered") continue;
    if (ability.trigger.event !== "cardPlayed" || ability.trigger.filter?.self !== true) continue;
    const innerEnv = makeEnv(ctx, {
      effect: ability.effect,
      sourceId,
      sourceDef: def,
      sourceType: "ability",
    });
    const effect = Math.max(-2, Math.min(8, stepValue(ctx, ability.effect, innerEnv)));
    total += Math.max(0, effect - costValue(ctx, ability.cost));
  }
  return total;
}

function blinkUtility(ctx: EvalContextBot, info: TargetInfo): number {
  const card = ctx.input.view.cards[info.id];
  const def = card ? ctx.input.defs[card.defId] : undefined;
  if (!def) return 0;
  const onPlay = onPlayValue(ctx, def, info.id);
  if (info.friendly) return onPlay + (info.damage > 0 ? 0.25 : 0);
  return -onPlay - 0.1;
}

function cardKeepValue(ctx: EvalContextBot, id: CardInstanceId, weights: HeuristicWeights): number {
  const card = ctx.input.view.cards[id];
  const def = card ? ctx.input.defs[card.defId] : undefined;
  if (!def) return 0.5;
  const cost = def.energyCost * weights.energy + def.powerCost.length * weights.power;
  return Math.max(0.2, intrinsicCardValue(ctx, def, id) - cost + 1.2);
}

function stepValue(ctx: EvalContextBot, step: Step | undefined, env: StepEnv): number {
  if (step === undefined) return 0;
  switch (step.kind) {
    case "sequence": {
      if (blinkEffect(step)) {
        let total = 0;
        for (const part of step.steps) {
          if (part.kind === "banish") {
            const stats = resolveTarget(ctx, env, part.target)?.stats;
            if (stats) {
              let best = Number.NEGATIVE_INFINITY;
              for (const info of stats.infos) best = Math.max(best, blinkUtility(ctx, info));
              if (Number.isFinite(best)) total += best;
            }
          } else if (part.kind === "playCardFrom") {
            continue;
          } else if (part.kind === "if" && containsStepKind(part, new Set(["playCardFrom"]))) {
            continue;
          } else {
            total += stepValue(ctx, part, env);
          }
        }
        return total;
      }
      return step.steps.reduce((total, part) => total + stepValue(ctx, part, env), 0);
    }
    case "choose":
    case "split":
    case "chooseFromLooked":
    case "chooseOption":
    case "chooseEachLocation":
    case "choosePlayer":
    case "chooseFromHand":
    case "chooseName":
    case "remakeChoices":
    case "readLinked":
    case "skip":
      return 0;
    case "if":
    case "ifYouDid":
      return Math.max(
        0,
        stepValue(ctx, step.then, env),
        step.else ? stepValue(ctx, step.else, env) : 0,
      );
    case "may":
      return Math.max(0, stepValue(ctx, step.step, env));
    case "chooseMode": {
      const values = step.modes.map((mode) => stepValue(ctx, mode, env)).sort((a, b) => b - a);
      const count = Math.max(1, Math.min(step.count, values.length));
      return values.slice(0, count).reduce((total, value) => total + value, 0);
    }
    case "eachPlayer":
      return stepValue(ctx, step.step, env);
    case "repeat": {
      const times = estimateAmount(ctx, step.times, 1, env);
      return stepValue(ctx, step.step, env) * Math.max(1, Math.min(times, 5));
    }
    case "payToDo":
      return Math.max(0, stepValue(ctx, step.step, env) - costValue(ctx, step.cost) * 0.8);
    case "doThis":
      return stepValue(ctx, step.step, env);
    case "doThisWhen":
      return step.branches.reduce(
        (best, branch) => Math.max(best, stepValue(ctx, branch.step, env)),
        0,
      );
    case "doModes": {
      const pick = typeof step.pick === "number" ? step.pick : step.pick.upTo;
      const values = step.modes
        .map((mode) => mode.reduce((total, part) => total + stepValue(ctx, part, env), 0))
        .sort((a, b) => b - a);
      return values
        .slice(0, Math.max(1, Math.min(pick, values.length)))
        .reduce((total, value) => total + value, 0);
    }
    case "createDelayed": {
      const ability = step.delayed.ability;
      if (ability.kind === "activated" || ability.kind === "triggered") {
        const inner = stepValue(
          ctx,
          ability.effect,
          makeEnv(ctx, {
            effect: ability.effect,
            sourceId: env.sourceId,
            sourceDef: env.sourceDef,
            sourceType: "ability",
          }),
        );
        return Math.max(0.5, inner * 0.5);
      }
      if (ability.kind === "passive") {
        const passive = passiveEffectValue(ctx, ability, env);
        return passive >= 0 ? Math.max(0.3, passive * 0.5) : passive * 0.5;
      }
      return 0.3;
    }
    case "draw": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      if (amount === 0) return 0;
      const drawing = step.who === "opponent" ? opponentOf(ctx.seat) : ctx.seat;
      const remaining = ctx.input.view.players[drawing].mainDeck.length;
      const value =
        amount > remaining ? (drawing === ctx.seat ? -1.5 : 1.5) : Math.min(amount, 3) * 1.5;
      return drawing === ctx.seat ? value : -value;
    }
    case "discard": {
      const who = step.who;
      const amount = step.allHand
        ? Math.max(
            1,
            who === "opponent"
              ? ctx.input.view.players[opponentOf(ctx.seat)].hand.length
              : ctx.input.view.players[ctx.seat].hand.length,
          )
        : estimateAmount(ctx, step.amount, 1, env);
      const value = amount * 0.9;
      return who === "opponent" ? value : -value;
    }
    case "recycle":
      return 0.2;
    case "banish": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, (info) => info.worth * 0.9, 2.2);
    }
    case "returnToHand": {
      const resolved = resolveTarget(ctx, env, step.target);
      if (resolved === null || resolved.stats === null) return 2.0;
      const onBoard = resolved.stats.infos.filter((info) => info.onBoard);
      const offBoard = resolved.stats.infos.filter((info) => !info.onBoard);
      const onBoardValue = outcome(
        { stats: statsFromInfos(onBoard), count: resolved.count },
        false,
        (info) => (info.token ? 1.5 : 1) + info.might * 0.6,
        0,
      );
      const offBoardValue = outcome(
        { stats: statsFromInfos(offBoard), count: resolved.count },
        true,
        () => 0.8,
        0,
      );
      return onBoardValue + offBoardValue;
    }
    case "reveal":
      return 0.1;
    case "look":
      return 0.5;
    case "revealTopRune":
      return 0.2;
    case "predict":
      return 0.4;
    case "burn": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const value = amount * 0.5;
      return step.who === "opponent" ? value : -value;
    }
    case "moveLooked":
      return step.to === "hand" ? 1.4 : step.to === "trash" ? 0.7 : 0.3;
    case "putOnDeck":
      return 0.15;
    case "putInTrash":
      return 0.3;
    case "revealUntil":
      return 0.25;
    case "exhaust": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(
        resolved,
        false,
        (info) => (!info.unit || info.exhausted ? 0 : 0.4 + info.might * 0.2),
        1,
      );
    }
    case "ready": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, (info) => (info.exhausted ? 0.4 + info.might * 0.25 : 0), 1.2);
    }
    case "stun": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, (info) => (info.stunned ? 0 : 0.5 + info.might * 0.3), 1.2);
    }
    case "empower": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, () => 0.4, 0.4);
    }
    case "disempower": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, () => 0.4, 0.3);
    }
    case "buff": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, () => 0.9, 0.9);
    }
    case "addCounter": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, () => amount * 0.4, amount * 0.4);
    }
    case "removeCounter": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, () => amount * 0.3, amount * 0.3);
    }
    case "spendCounter": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, () => amount * 0.2, 0);
    }
    case "gainXp": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const value = amount * 0.35;
      return step.player === "opponent" ? -value : value;
    }
    case "spendXp": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      return -amount * 0.3;
    }
    case "channel": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      const value = amount * 0.5;
      return step.player === "opponent" ? -value : value;
    }
    case "giveMight": {
      const amount = estimateAmount(ctx, step.amount, 2, env);
      if (amount === 0) return 0;
      const resolved = resolveTarget(ctx, env, step.target);
      const temporary = isTemporary(step.duration) ? temporaryFactor(ctx) : 1;
      const magnitude = Math.abs(amount) * (step.duration === "permanent" ? 0.8 : 0.65) * temporary;
      return outcome(resolved, amount > 0, () => magnitude, magnitude);
    }
    case "buffBonus":
      return 0.3 * temporaryFactor(ctx);
    case "grantKeyword": {
      const keyword = step.keyword;
      const factor = isTemporary(step.duration) ? temporaryFactor(ctx) : 1;
      const value = keywordValueEstimate(keyword, step.value) * factor;
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, () => value, value);
    }
    case "grantKeywordsFrom": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, true, () => 0.5, 0.5);
    }
    case "raiseMightTo": {
      const resolved = resolveTarget(ctx, env, step.target);
      const reference = resolveTarget(ctx, env, step.to);
      const referenceMight =
        reference?.stats?.infos.reduce((max, info) => Math.max(max, info.might), 0) ?? 3;
      const factor = isTemporary(step.duration) ? temporaryFactor(ctx) : 1;
      return outcome(
        resolved,
        true,
        (info) => Math.max(0, referenceMight - info.might) * 0.65 * factor,
        1,
      );
    }
    case "double": {
      const resolved = resolveTarget(ctx, env, step.target);
      const factor = isTemporary(step.duration) ? temporaryFactor(ctx) : 1;
      if (step.attribute === "shield") {
        return outcome(resolved, true, () => 0.8 * factor, factor);
      }
      return outcome(resolved, true, (info) => info.might * 0.45 * factor, 1.5 * factor);
    }
    case "swapMight": {
      const resolved = resolveTarget(ctx, env, step.target);
      const factor = isTemporary(step.duration) ? temporaryFactor(ctx) : 1;
      if (resolved?.stats && resolved.stats.friends.length && resolved.stats.enemies.length) {
        const friendMax = Math.max(...resolved.stats.friends.map((info) => info.might));
        const enemyMax = Math.max(...resolved.stats.enemies.map((info) => info.might));
        return Math.min(4, (Math.abs(friendMax - enemyMax) * 0.4 + 0.5) * factor);
      }
      return 1 * factor;
    }
    case "restrictPlayer": {
      const value = 0.8;
      return step.player === "you" ? -value : value;
    }
    case "kill": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, (info) => info.worth + 0.5, 2.5);
    }
    case "heal": {
      const resolved = resolveTarget(ctx, env, step.target);
      const amount = estimateAmount(ctx, step.target === "self" ? 4 : 2, 2, env);
      return outcome(
        resolved,
        true,
        (info) => (info.damage > 0 ? Math.min(amount, info.damage) * 0.3 : 0),
        0.5,
      );
    }
    case "recall": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(
        resolved,
        false,
        (info) => 0.6 + info.might * 0.25,
        env.sourceType === "ability" ? 0.25 : 0,
      );
    }
    case "deal": {
      const amount = Math.max(0, estimateAmount(ctx, step.amount, 1, env));
      if (amount === 0) return 0;
      const resolved = step.split !== undefined ? null : resolveTarget(ctx, env, step.target);
      return outcome(
        resolved,
        false,
        (info) => {
          if (!info.unit) return amount * 0.3;
          const remaining = Math.max(1, info.might - info.damage);
          if (amount >= remaining) return 1.2 + info.might * 0.7;
          return amount * 0.45;
        },
        amount * 0.5,
      );
    }
    case "prevent": {
      const resolved = resolveTarget(ctx, env, step.target);
      const factor = temporaryFactor(ctx);
      const magnitude =
        (step.all === true || step.amount === "all"
          ? 1.2
          : Math.min(4, Math.max(0, typeof step.amount === "number" ? step.amount : 1)) * 0.25) *
        factor;
      if (step.all === true) return magnitude;
      return outcome(resolved, true, () => magnitude, magnitude);
    }
    case "move":
      return moveStepValue(ctx, step, env);
    case "gainControl": {
      const resolved = resolveTarget(ctx, env, step.target);
      return outcome(resolved, false, (info) => 1.5 + info.might * 0.7, 2.5);
    }
    case "gainPoint": {
      const amount = estimateAmount(ctx, step.amount, 1, env);
      const value = Math.max(0, amount) * ctx.weights.point;
      return step.player === "opponent" ? -value : value;
    }
    case "activateConquer":
      return 1;
    case "becomeUnitGear":
      return 0.8;
    case "addBattlefieldToken":
      return 0.8;
    case "replaceBattlefield":
    case "restoreBattlefield":
    case "borrowLegend":
      return 0.5;
    case "returnToChampionZone":
      return 2;
    case "takeExtraTurn": {
      const value = 12;
      return step.who === "opponent" ? -value : value;
    }
    case "winTheGame":
      return step.player === "opponent" ? -100 : 100;
    case "counter":
      return currentCounterValue(ctx);
    case "playAgain":
      return 0.8;
    case "newChoices":
      return 0;
    case "playCardFrom":
      return 3;
    case "grantPlayFrom":
      return 1;
    case "playToken":
    case "createToken":
      return tokenStepValue(ctx, step, env);
    case "copyTraits":
      return 1;
    case "copyRulesText":
      return 0.6;
    case "attach": {
      const resolved = resolveTarget(ctx, env, step.to);
      return outcome(resolved, true, () => 0.9, 0.9);
    }
    case "detach":
      return 0;
    case "weaponmaster":
      return 0.4;
    case "revealHand":
      return 0.1;
    case "seeFacedown":
      return 0.1;
    case "linkObjects":
      return 0;
    case "add": {
      const energy = Math.max(0, estimateAmount(ctx, step.energy, 0, env));
      const universal = Math.max(0, estimateAmount(ctx, step.universal, 0, env));
      const power = step.power?.length ?? 0;
      const value = Math.min(4, energy * 0.35 + power * 0.6 + universal * 0.6);
      return step.player === "opponent" ? -value : value;
    }
    default:
      return 0;
  }
}

function stepValueForDef(
  ctx: EvalContextBot,
  def: CardDefinition,
  effect: Step | undefined,
  sourceId: CardInstanceId | null,
  sourceType: "spell" | "ability",
): number {
  if (effect === undefined) return 0;
  const env = makeEnv(ctx, {
    effect,
    sourceId,
    sourceDef: def,
    sourceType,
  });
  return stepValue(ctx, effect, env);
}

function definitionAbilities(def: CardDefinition): readonly Ability[] {
  const keywords = def.keywords ?? [];
  const dependent = dependentKeywordAbilities(keywords, def.empowerLimit).filter(
    (ability) => !ability.id.startsWith("kw:empower"),
  );
  const handled = new Set(["legion", "level", "empowered", "empower"]);
  const other = keywords.flatMap((keyword) =>
    keyword.ability !== undefined && !handled.has(keyword.id) ? [keyword.ability] : [],
  );
  return [...(def.abilities ?? []), ...dependent, ...other];
}

function empowerGain(ctx: EvalContextBot, def: CardDefinition, env: StepEnv): number {
  const keywords = def.keywords ?? [];
  const empowered = dependentKeywordAbilities(keywords, def.empowerLimit).filter((ability) =>
    ability.id.startsWith("kw:empowered:"),
  );
  let total = 0;
  for (const ability of empowered) {
    if (ability.kind === "passive") {
      total += passiveEffectValue(ctx, ability, env, true);
    } else if (ability.kind === "triggered") {
      const effect = stepValue(
        ctx,
        ability.effect,
        makeEnv(ctx, {
          effect: ability.effect,
          sourceId: env.sourceId,
          sourceDef: def,
          sourceType: "ability",
        }),
      );
      total += Math.max(0, effect - costValue(ctx, ability.cost)) * triggerFactor(ability);
    } else if (ability.kind === "replacement") {
      total += 0.5;
    }
  }
  return Math.min(6, total);
}

function intrinsicCardValue(
  ctx: EvalContextBot,
  def: CardDefinition,
  cardId: CardInstanceId | null,
): number {
  const spellEffect =
    def.type === "spell" ? stepValueForDef(ctx, def, def.effect, cardId, "spell") : 0;
  const keywords = keywordsValue(def.keywords);
  const env = makeEnv(ctx, {
    effect: def.effect,
    sourceId: cardId,
    sourceDef: def,
    sourceType: def.type === "spell" ? "spell" : "ability",
  });
  const abilities = abilitiesValue(ctx, definitionAbilities(def), env);
  if (isUnitDef(def)) {
    const might = Math.max(0, def.might ?? 0);
    const unitValue = (1 + might) * ctx.weights.unit;
    const text = def.effectText ? abilitiesValue(ctx, def.effectText, env) : 0;
    return unitValue + spellEffect + keywords + abilities + text;
  }
  if (def.type === "gear") {
    const bonus = (def.mightBonus ?? 0) * ctx.weights.unit;
    const text = def.effectText ? abilitiesValue(ctx, def.effectText, env) : 0;
    return 0.5 + bonus + spellEffect + keywords + abilities + text;
  }
  const text = def.effectText ? abilitiesValue(ctx, def.effectText, env) : 0;
  return spellEffect + keywords + abilities + text;
}

function synthUnit(ctx: EvalContextBot, def: CardDefinition, id: CardInstanceId): Unit {
  const keywords = def.keywords ?? [];
  const assault = keywords
    .filter((keyword) => keyword.id === "assault")
    .reduce((total, keyword) => total + numericKeyword(keyword), 0);
  const shield = keywords
    .filter((keyword) => keyword.id === "shield")
    .reduce((total, keyword) => total + numericKeyword(keyword), 0);
  const might = Math.max(0, def.might ?? 0);
  return {
    id,
    controller: ctx.seat,
    friendly: true,
    might,
    lethal: Math.max(1, might),
    assault,
    shield,
    tank: hasKeywordNamed(keywords, "tank"),
    backline: hasKeywordNamed(keywords, "backline"),
    stunned: false,
    exhausted: !hasKeywordNamed(keywords, "accelerate"),
    damage: 0,
    token: false,
    onBoard: true,
  };
}

function activeBoundStep(effect: Step | undefined, bind: string): Step | undefined {
  if (effect === undefined) return undefined;
  const search = (node: unknown): Step | undefined => {
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = search(child);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (node === null || typeof node !== "object") return undefined;
    const record = node as Record<string, unknown>;
    const refs = [record.target, record.units, record.to, record.card, record.from] as (
      { bound?: unknown } | undefined
    )[];
    if (
      typeof record.kind === "string" &&
      refs.some((ref) => typeof ref === "object" && ref !== null && ref.bound === bind)
    ) {
      return record as unknown as Step;
    }
    for (const child of Object.values(record)) {
      const found = search(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return search(effect);
}

function sourceEffectForDecision(
  ctx: EvalContextBot,
  sourceCard: string | undefined,
): {
  effect: Step | undefined;
  sourceId: CardInstanceId | null;
  sourceDef: CardDefinition | undefined;
  sourceType: "spell" | "ability";
} {
  const { view, defs } = ctx.input;
  if (sourceCard !== undefined) {
    const card = view.cards[cardInstanceId(sourceCard)];
    const def = card ? defs[card.defId] : undefined;
    if (def?.effect) {
      return {
        effect: def.effect,
        sourceId: card!.id,
        sourceDef: def,
        sourceType: "spell",
      };
    }
    if (def) {
      const ability = def.abilities?.find(
        (candidate) => candidate.kind === "activated" && candidate.effect !== undefined,
      );
      if (ability && ability.kind === "activated") {
        return {
          effect: ability.effect,
          sourceId: card!.id,
          sourceDef: def,
          sourceType: "ability",
        };
      }
      return { effect: def.effect, sourceId: card!.id, sourceDef: def, sourceType: "ability" };
    }
  }
  const item =
    view.chain.items.find((candidate) => candidate.id === view.chain.resolvingItem) ??
    view.chain.items.at(-1);
  if (item) {
    const effect = effectOfItem(view, item, defs);
    const def =
      item.sourceId === undefined
        ? undefined
        : (() => {
            const card = view.cards[item.sourceId];
            return card ? defs[card.defId] : undefined;
          })();
    return {
      effect,
      sourceId: item.sourceId ?? null,
      sourceDef: def,
      sourceType: item.kind === "card" ? "spell" : "ability",
    };
  }
  return { effect: undefined, sourceId: null, sourceDef: undefined, sourceType: "ability" };
}

function targetFocus(info: TargetInfo): number {
  return (
    1 +
    (info.atShowdown ? 0.8 : 0) +
    (info.atBattlefield ? 0.2 : 0) +
    Math.min(info.might, 10) * 0.12
  );
}

function singleTargetUtility(
  ctx: EvalContextBot,
  step: Step | undefined,
  action: string | undefined,
  info: TargetInfo,
): number {
  const side = (beneficial: boolean, magnitude: number): number => {
    if (magnitude <= 0) return 0;
    return (info.friendly === beneficial ? 1 : -1) * magnitude;
  };
  const focus = targetFocus(info);
  const focusHarm = 1 + (info.atShowdown ? 0.25 : 0) + (info.atBattlefield ? 0.1 : 0);
  if (step) {
    switch (step.kind) {
      case "giveMight": {
        const amount = typeof step.amount === "number" ? step.amount : 2;
        const magnitude = Math.abs(amount) * 0.65 * focus;
        return side(amount > 0, magnitude);
      }
      case "buff":
        return side(true, 0.9 * focus);
      case "deal": {
        const amount = typeof step.amount === "number" ? step.amount : 1;
        const remaining = Math.max(1, info.might - info.damage);
        const magnitude = info.unit
          ? amount >= remaining
            ? (1.2 + info.might * 0.7) * focusHarm
            : amount * 0.45 * focusHarm * focus
          : amount * 0.3 * focusHarm;
        return side(false, magnitude);
      }
      case "kill":
        return side(false, (info.worth + 0.5) * focusHarm);
      case "banish":
        return side(false, info.worth * 0.9 * focusHarm);
      case "returnToHand":
        if (!info.onBoard) return side(true, 0.8 * focus);
        return side(false, ((info.token ? 1.5 : 1) + info.might * 0.6) * focusHarm);
      case "exhaust":
        return side(false, !info.unit || info.exhausted ? 0 : (0.4 + info.might * 0.2) * focus);
      case "stun":
        return side(false, info.stunned ? 0 : (0.5 + info.might * 0.3) * focus);
      case "ready":
        return side(true, info.exhausted ? (0.4 + info.might * 0.25) * focus : 0);
      case "heal":
        return side(true, info.damage > 0 ? info.damage * 0.3 * focus : 0);
      case "prevent":
        return side(true, 0.6 * focus);
      case "grantKeyword": {
        const value =
          typeof step.keyword === "string" ? keywordValueEstimate(step.keyword, step.value) : 0.3;
        return side(true, value * focus);
      }
      case "grantKeywordsFrom":
        return side(true, 0.6 * focus);
      case "attach":
        return side(true, (0.4 + info.might * 0.1) * focus);
      case "raiseMightTo":
        return side(true, 0.8 * focus);
      case "double":
        return side(true, (step.attribute === "shield" ? 0.8 : info.might * 0.45) * focus);
      case "addCounter": {
        const amount = typeof step.amount === "number" ? step.amount : 1;
        return side(true, amount * 0.4 * focus);
      }
      case "removeCounter":
      case "spendCounter": {
        const amount = typeof step.amount === "number" ? step.amount : 1;
        return side(false, amount * 0.3 * focus);
      }
      case "gainControl":
        return side(false, (1.5 + info.might * 0.7) * focus);
      case "move": {
        const destination = keyedMovements(step.to);
        const magnitude = (0.4 + info.might * 0.2) * focus;
        if (destination === "base") return side(false, magnitude);
        return magnitude;
      }
      case "counter":
        return 0;
      case "discard":
        return side(false, 0.9 * focus);
      default:
        break;
    }
  }
  switch (action) {
    case "deal":
    case "kill":
    case "banish":
      return side(false, info.worth * focusHarm);
    case "returnToHand":
      return side(false, info.onBoard ? info.worth * focusHarm : 0.8 * focus);
    case "exhaust":
    case "stun":
      return side(false, (0.6 + info.might * 0.2) * focus);
    case "giveMight":
      return side(true, 1.3 * focus);
    case "buff":
    case "ready":
    case "heal":
    case "grantKeyword":
    case "grantKeywordsFrom":
    case "attach":
    case "prevent":
    case "double":
    case "raiseMightTo":
    case "addCounter":
      return side(true, 0.9 * focus);
    case "removeCounter":
    case "spendCounter":
    case "gainControl":
      return side(false, 0.8 * focus);
    case "discard":
      return side(false, 0.9 * focus);
    default:
      return side(true, 0.5 * focus);
  }
}

function findMoveStep(step: Step | undefined): Extract<Step, { kind: "move" }> | undefined {
  if (step === undefined) return undefined;
  if (step.kind === "move") return step;
  switch (step.kind) {
    case "sequence": {
      for (const part of step.steps) {
        const found = findMoveStep(part);
        if (found) return found;
      }
      return undefined;
    }
    case "if":
    case "ifYouDid":
      return findMoveStep(step.then) ?? findMoveStep(step.else);
    case "may":
    case "eachPlayer":
    case "repeat":
    case "payToDo":
    case "doThis":
      return findMoveStep(step.step);
    case "doThisWhen": {
      for (const branch of step.branches) {
        const found = findMoveStep(branch.step);
        if (found) return found;
      }
      return undefined;
    }
    case "chooseMode": {
      for (const mode of step.modes) {
        const found = findMoveStep(mode);
        if (found) return found;
      }
      return undefined;
    }
    case "doModes": {
      for (const mode of step.modes) {
        for (const part of mode) {
          const found = findMoveStep(part);
          if (found) return found;
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

function chosenMoveUnits(
  ctx: EvalContextBot,
  env: StepEnv,
  step: Extract<Step, { kind: "move" }>,
): Unit[] {
  const ref = step.units;
  const fromIds = (ids: readonly CardInstanceId[]): Unit[] =>
    ids.map((id) => readUnit(ctx, id)).filter((unit): unit is Unit => unit !== null);
  if (ref === "self") {
    return env.sourceId === null ? [] : fromIds([env.sourceId]);
  }
  if (typeof ref === "object" && "bound" in ref) {
    const item = viewChainItem(ctx);
    const chosen = item?.frame?.targets?.[ref.bound];
    if (Array.isArray(chosen) && chosen.length > 0) return fromIds(chosen);
    const spec = env.chooses.get(ref.bound);
    if (spec) {
      const stats = statsForFilter(ctx, spec.filter, env);
      if (stats) return fromIds(stats.friends.map((info) => info.id));
    }
    return [];
  }
  if (typeof ref === "object") {
    const stats = statsForFilter(ctx, ref, env);
    if (stats) return fromIds(stats.friends.map((info) => info.id));
  }
  return [];
}

function chooseLocationOptionScore(
  ctx: EvalContextBot,
  option: string,
  weights: HeuristicWeights,
): number {
  const item = viewChainItem(ctx);
  const effect = item ? effectOfItem(ctx.input.view, item, ctx.input.defs) : undefined;
  const move = findMoveStep(effect);
  if (!move) return 0;
  const def =
    item?.sourceId === undefined
      ? undefined
      : (() => {
          const card = ctx.input.view.cards[item.sourceId];
          return card ? ctx.input.defs[card.defId] : undefined;
        })();
  const env = makeEnv(ctx, {
    effect,
    sourceId: item?.sourceId ?? null,
    sourceDef: def,
    sourceType: item?.kind === "card" ? "spell" : "ability",
  });
  const resolved = resolveTarget(ctx, env, move.units);
  const friendlyUnits = (resolved?.stats?.friends ?? []).length > 0;
  const enemyUnits = (resolved?.stats?.enemies ?? []).length > 0;
  const moving = chosenMoveUnits(ctx, env, move);
  if (option === "base") {
    // Moving an enemy to its Base disrupts it; moving our own back is only a retreat.
    if (enemyUnits && !friendlyUnits) return 1.2;
    if (moving.length > 0 && moving.every((unit) => unit.friendly)) {
      return placement(ctx, boardOf(ctx), moving, undefined, weights);
    }
    return 0;
  }
  const field = ctx.input.view.battlefields.find((bf) => bf.card === option);
  if (!field) return 0;
  if (enemyUnits && !friendlyUnits) return 0.2;
  if (moving.length === 0) {
    if (field.controller !== ctx.seat && field.units.length === 0) return 4;
    return field.controller === ctx.seat ? 0.3 : 0.5;
  }
  const friendlyMoving = moving.filter((unit) => unit.friendly);
  if (friendlyMoving.length !== moving.length) return 0.3;
  return placement(ctx, boardOf(ctx), friendlyMoving, option, weights);
}

function decisionChainItem(ctx: EvalContextBot) {
  const { view } = ctx.input;
  const decision = view.pendingDecision;
  const named =
    typeof decision?.params.chainItem === "string" ? decision.params.chainItem : undefined;
  if (named !== undefined) {
    const found = view.chain.items.find((item) => item.id === named);
    if (found) return found;
  }
  return (
    view.chain.items.find((candidate) => candidate.id === view.chain.resolvingItem) ??
    view.chain.items.at(-1) ??
    null
  );
}

function itemAbility(
  ctx: EvalContextBot,
  item: ReturnType<typeof decisionChainItem>,
): Ability | undefined {
  if (
    !item ||
    item.kind !== "ability" ||
    item.sourceId === undefined ||
    item.abilityId === undefined
  ) {
    return undefined;
  }
  const card = ctx.input.view.cards[item.sourceId];
  const def = card ? ctx.input.defs[card.defId] : undefined;
  if (!def) return undefined;
  const printed = def.abilities?.find((ability) => ability.id === item.abilityId);
  if (printed) return printed;
  return dependentKeywordAbilities(def.keywords ?? [], def.empowerLimit).find(
    (ability) => ability.id === item.abilityId,
  );
}

function decisionScore(ctx: EvalContextBot, answer: unknown, weights: HeuristicWeights): number {
  const decision = ctx.input.view.pendingDecision;
  switch (decision?.kind) {
    case "yesNo": {
      const item = decisionChainItem(ctx);
      const effect = topEffect(ctx);
      const step = effect?.kind === "may" || effect?.kind === "payToDo" ? effect.step : effect;
      const cost = decision.params.cost;
      const payment = cost && typeof cost === "object" && !Array.isArray(cost) ? cost : {};
      const energy = "energy" in payment && typeof payment.energy === "number" ? payment.energy : 0;
      const power = "power" in payment && Array.isArray(payment.power) ? payment.power.length : 0;
      const ability = itemAbility(ctx, item);
      const abilityCost =
        ability?.kind === "triggered" || ability?.kind === "activated" ? ability.cost : undefined;
      const price =
        abilityCost !== undefined
          ? costValue(ctx, abilityCost)
          : energy * weights.energy + power * weights.power;
      const env = envForEffectAt(ctx, effect);
      const value =
        decision.params.keyword === "accelerate" ? ACCELERATE_VALUE : stepValue(ctx, step, env);
      return answer === true ? value - price - 0.01 : 0;
    }
    case "chooseObjects": {
      if (!Array.isArray(answer)) return 0;
      const params = decision.params;
      const action = typeof params.action === "string" ? params.action : undefined;
      let info = ctx.decisionCache.get(decision.id);
      if (info === undefined) {
        const sourceCard = typeof params.source === "string" ? params.source : undefined;
        const source = sourceEffectForDecision(ctx, sourceCard);
        let effect = source.effect;
        let sourceId = source.sourceId;
        let sourceDef = source.sourceDef;
        let sourceType = source.sourceType;
        if (effect === undefined && viewChainItem(ctx)) {
          const item = viewChainItem(ctx)!;
          effect = effectOfItem(ctx.input.view, item, ctx.input.defs);
          const def =
            item.sourceId === undefined
              ? undefined
              : (() => {
                  const card = ctx.input.view.cards[item.sourceId];
                  return card ? ctx.input.defs[card.defId] : undefined;
                })();
          sourceId = item.sourceId ?? null;
          sourceDef = def;
          sourceType = item.kind === "card" ? "spell" : "ability";
        }
        if (effect === undefined && sourceCard !== undefined) {
          const card = ctx.input.view.cards[cardInstanceId(sourceCard)];
          const def = card ? ctx.input.defs[card.defId] : undefined;
          if (def?.effect) {
            effect = def.effect;
            sourceId = card!.id;
            sourceDef = def;
            sourceType = "spell";
          }
        }
        let chosenStep: Step | undefined;
        if (effect !== undefined) {
          const specs = targetSpecsOf(effect, [], undefined, undefined);
          const optionIds = decision.options.filter(
            (option): option is string => typeof option === "string",
          );
          if (specs.length > 0) {
            const evalCtx = {
              defs: ctx.input.defs,
              rules: ctx.input.rules,
              source: sourceId,
              controller: ctx.seat,
              bindings: {},
            } as unknown as EvalContext;
            const broad = (filter: ObjectFilter): Set<string> | null => {
              const match = (candidate: ObjectFilter): CardInstanceId[] | null => {
                try {
                  return objectsMatching(ctx.input.view, candidate, evalCtx);
                } catch {
                  return null;
                }
              };
              let ids = match(filter);
              if ((ids === null || ids.length === 0) && hasBoundRef(filter)) {
                const stripped = stripBoundRefs(filter);
                if (stripped !== null && typeof stripped === "object" && !Array.isArray(stripped)) {
                  ids = match(stripped as ObjectFilter) ?? ids;
                }
              }
              return ids === null ? null : new Set(ids as string[]);
            };
            const exact = specs.find((spec) => {
              const ids = broad(spec.filter);
              return (
                ids !== null &&
                ids.size === optionIds.length &&
                optionIds.every((id) => ids.has(id))
              );
            });
            let spec = exact;
            if (spec === undefined) {
              const plausible = specs.filter((specCandidate) => {
                const ids = broad(specCandidate.filter);
                return ids === null || optionIds.every((id) => ids.has(id));
              });
              spec = plausible.at(-1) ?? specs.at(-1);
            }
            if (spec !== undefined) chosenStep = activeBoundStep(effect, spec.bind);
          }
        }
        const env = makeEnv(ctx, {
          effect,
          sourceId,
          sourceDef,
          sourceType,
        });
        info = {
          effect,
          chosenStep,
          env,
          action,
          blink: blinkEffect(effect),
          giveMightBeneficial: undefined,
        };
        ctx.decisionCache.set(decision.id, info);
      }
      const { effect, chosenStep, blink } = info;
      let total = 0;
      for (const id of answer) {
        if (typeof id !== "string") continue;
        if (action === "counter" || chosenStep?.kind === "counter") {
          total += counterTargetValue(ctx, id);
          continue;
        }
        const infoTarget = targetInfo(ctx, cardInstanceId(id));
        if (!infoTarget) {
          total += 0.4;
          continue;
        }
        if (blink && chosenStep?.kind === "banish") {
          total += blinkUtility(ctx, infoTarget);
          continue;
        }
        if (
          action === "discard" ||
          action === "recycle" ||
          action === "putOnDeck" ||
          action === "putInTrash"
        ) {
          total += -cardKeepValue(ctx, infoTarget.id, weights);
          continue;
        }
        if (chosenStep?.kind === "weaponmaster" || action === "weaponmaster") {
          const card = ctx.input.view.cards[infoTarget.id];
          const def = card ? ctx.input.defs[card.defId] : undefined;
          total += 0.5 + Math.max(0, def?.mightBonus ?? 0) * 0.5 + keywordsValue(def?.keywords);
          continue;
        }
        if (action === "moveLooked" || (chosenStep?.kind === "moveLooked" && !infoTarget.onBoard)) {
          const keep = cardKeepValue(ctx, infoTarget.id, weights);
          const to = chosenStep?.kind === "moveLooked" ? chosenStep.to : "hand";
          total +=
            to === "hand" ? keep : to === "trash" ? -keep : to === "top" ? keep * 0.3 : -keep * 0.2;
          continue;
        }
        total += singleTargetUtility(ctx, chosenStep, action, infoTarget);
      }
      if (chosenStep === undefined && action === "giveMight" && effect !== undefined) {
        if (info.giveMightBeneficial === undefined) {
          const signs = new Set<"pos" | "neg">();
          const walk = (step: Step | undefined) => {
            if (!step) return;
            if (step.kind === "giveMight") {
              const amount = typeof step.amount === "number" ? step.amount : 1;
              signs.add(amount < 0 ? "neg" : "pos");
            }
            if (step.kind === "sequence") for (const part of step.steps) walk(part);
            else if (step.kind === "if" || step.kind === "ifYouDid") {
              walk(step.then);
              walk(step.else);
            } else if (
              step.kind === "may" ||
              step.kind === "eachPlayer" ||
              step.kind === "repeat" ||
              step.kind === "payToDo" ||
              step.kind === "doThis"
            ) {
              walk(step.step);
            } else if (step.kind === "doThisWhen") {
              for (const branch of step.branches) walk(branch.step);
            } else if (step.kind === "chooseMode") {
              for (const mode of step.modes) walk(mode);
            } else if (step.kind === "doModes") {
              for (const mode of step.modes) for (const part of mode) walk(part);
            }
          };
          walk(effect);
          info.giveMightBeneficial = signs.size === 1 ? signs.has("pos") : null;
        }
        if (info.giveMightBeneficial !== null) {
          const beneficial = info.giveMightBeneficial;
          total = 0;
          for (const id of answer) {
            if (typeof id !== "string") continue;
            const target = targetInfo(ctx, cardInstanceId(id));
            if (!target) continue;
            total += (target.friendly === beneficial ? 1 : -1) * 1.3;
          }
        }
      }
      return total;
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
        if (target.lethalRemaining === null || !ctx.input.view.cards[cardInstanceId(target.id)])
          return total;
        const amount = damage[target.id] ?? 0;
        return (
          total +
          (amount >= target.lethalRemaining
            ? 1 + (readUnit(ctx, cardInstanceId(target.id))?.might ?? 0)
            : amount * 0.1)
        );
      }, 0);
    }
    case "chooseMode": {
      const effect = topEffect(ctx);
      const step = modeStepOf(effect);
      if (!step || !Array.isArray(answer)) return 0;
      const env = envForEffectAt(ctx, effect);
      return answer.reduce<number>(
        (total, index) => total + stepValue(ctx, step.modes[Number(index)], env),
        0,
      );
    }
    case "chooseLocation":
      if (typeof answer !== "string") return -100;
      return chooseLocationOptionScore(ctx, answer, weights);
    case "chooseNumber":
      return typeof answer === "number" ? -answer : 0;
    default:
      return 0;
  }
}

function viewChainItem(ctx: EvalContextBot) {
  const { view } = ctx.input;
  return (
    view.chain.items.find((candidate) => candidate.id === view.chain.resolvingItem) ??
    view.chain.items.at(-1) ??
    null
  );
}

function topEffect(ctx: EvalContextBot): Step | undefined {
  const { view } = ctx.input;
  const item =
    view.chain.items.find((candidate) => candidate.id === view.chain.resolvingItem) ??
    view.chain.items.at(-1);
  if (!item || item.controller !== ctx.seat) return undefined;
  return effectOfItem(view, item, ctx.input.defs);
}

function envForEffectAt(ctx: EvalContextBot, effect: Step | undefined): StepEnv {
  const item = viewChainItem(ctx);
  if (!item) {
    return makeEnv(ctx, {
      effect,
      sourceId: null,
      sourceDef: undefined,
      sourceType: undefined,
    });
  }
  const def =
    item.sourceId === undefined
      ? undefined
      : (() => {
          const card = ctx.input.view.cards[item.sourceId];
          return card ? ctx.input.defs[card.defId] : undefined;
        })();
  return makeEnv(ctx, {
    effect,
    sourceId: item.sourceId ?? null,
    sourceDef: def,
    sourceType: item.kind === "card" ? "spell" : "ability",
  });
}

const ACCELERATE_VALUE = 2;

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
      const ctx = makeContext(input, scoring);
      const { view, seat } = input;
      const readyEnergy = runesOf(view, seat, input.defs).filter((rune) => !rune.exhausted).length;
      const spareEnergy = view.runePools[seat].energy + readyEnergy;
      const ownMain =
        view.turn.turnPlayer === seat &&
        view.turn.phase === "main" &&
        view.chain.items.length === 0 &&
        view.showdown === null;
      let reactionReserve = 0;
      if (ownMain) {
        for (const cardId of view.players[seat].hand) {
          const card = view.cards[cardId];
          const def = card ? input.defs[card.defId] : undefined;
          if (!def || def.type !== "spell") continue;
          const reaction =
            def.timing === "reaction" ||
            def.keywords?.some(
              (keyword) => keyword.id === "reaction" || keyword.id === "quickDraw",
            ) === true;
          if (reaction) reactionReserve += 1;
        }
      }
      const reserveBonus =
        reactionReserve > 0
          ? Math.min(1.2, spareEnergy * 0.6) * Math.min(1, reactionReserve / 2)
          : 0;
      const passing = -Math.min(0.9, spareEnergy * scoring.unusedEnergy) + reserveBonus;
      const facedown = new Set<CardInstanceId>();
      for (const field of view.battlefields) {
        if (field.facedown !== null) facedown.add(field.facedown);
        for (const extra of field.facedownExtra ?? []) facedown.add(extra);
      }
      const hideable = new Set(
        candidates.flatMap((intent) => (intent.type === "hide" ? [intent.cardId] : [])),
      );
      function score(intent: IntentInput): number | null {
        switch (intent.type) {
          case "standardMove": {
            const units = intent.unitIds
              .map((id) => readUnit(ctx, cardInstanceId(id)))
              .filter((unit): unit is Unit => unit !== null);
            if (units.length !== intent.unitIds.length) return null;
            const gain =
              placement(
                ctx,
                boardOf(ctx),
                units,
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
            if (!def) return null;
            const cardId = cardInstanceId(intent.cardId);
            const fromFacedown = facedown.has(cardId);
            const env = makeEnv(ctx, {
              effect: def.effect,
              sourceId: cardId,
              sourceDef: def,
              sourceType: def.type === "spell" ? "spell" : "ability",
            });
            const spellEffect = def.type === "spell" ? stepValue(ctx, def.effect, env) : 0;
            const abilityValues = abilitiesValue(ctx, definitionAbilities(def), env);
            if (def.type === "spell" && spellEffect + abilityValues <= 0) return null;
            const facingOpponent = view.chain.items.at(-1)?.controller === opponentOf(seat);
            // #709: a Hidden card that can be hidden waits for the Facedown Zone (free play).
            if (hideable.has(intent.cardId) && !facingOpponent) return null;
            const keywordValues = keywordsValue(def.keywords);
            const bonusPower = def.powerCost.length * scoring.power;
            const energyCost = fromFacedown ? 0 : def.energyCost;
            const spent = -energyCost * scoring.energy - (fromFacedown ? 0 : bonusPower);
            if (isUnitDef(def)) {
              const might = Math.max(0, def.might ?? 0);
              const unit = synthUnit(ctx, def, cardId);
              const destination =
                intent.location?.kind === "battlefield" ? intent.location.id : undefined;
              const placementValue = placement(ctx, boardOf(ctx), [unit], destination, scoring);
              // Units in the Base can Move to any battlefield next turn; a unit
              // played onto a controlled field is stuck there without Ganking.
              const baseMobility = destination === undefined ? 0.25 + 0.1 * Math.min(might, 5) : 0;
              return (
                (1 + might) * scoring.unit +
                spellEffect +
                keywordValues +
                abilityValues +
                (def.effectText ? abilitiesValue(ctx, def.effectText, env) : 0) +
                spent +
                placementValue +
                baseMobility
              );
            }
            if (def.type === "gear") {
              return intrinsicCardValue(ctx, def, cardId) + spent;
            }
            return (
              spellEffect +
              keywordValues +
              abilityValues +
              spent +
              (facingOpponent && (view.showdown || def.effect?.kind === "counter")
                ? scoring.reaction
                : 0)
            );
          }
          case "activateAbility": {
            const def = definition(input, intent.sourceId);
            if (!def) return null;
            if (intent.abilityId.startsWith("kw:equip:")) {
              const card = input.view.cards[cardInstanceId(intent.sourceId)];
              // Re-attaching an attached Equipment every turn just burns runes.
              if (!card || card.attachedTo !== undefined) return null;
              const keyword = def.keywords?.find((candidate) => candidate.id === "equip");
              const equipCost =
                keyword !== undefined &&
                typeof keyword.value === "object" &&
                keyword.value !== null &&
                !Array.isArray(keyword.value)
                  ? (keyword.value as CostExpr)
                  : {};
              const bonus = (def.mightBonus ?? 0) * scoring.unit;
              const otherKeywords = keywordsValue(
                def.keywords?.filter((candidate) => candidate.id !== "equip"),
              );
              const text = def.effectText
                ? abilitiesValue(
                    ctx,
                    def.effectText,
                    makeEnv(ctx, {
                      effect: undefined,
                      sourceId: card.id,
                      sourceDef: def,
                      sourceType: "ability",
                    }),
                  )
                : 0;
              const value = 0.6 + bonus + otherKeywords + text - costValue(ctx, equipCost);
              return value > 0 ? value : null;
            }
            let ability: Ability | undefined = def.abilities?.find(
              (candidate) => candidate.id === intent.abilityId,
            );
            if (!ability) {
              ability = dependentKeywordAbilities(def.keywords ?? [], def.empowerLimit).find(
                (candidate) => candidate.id === intent.abilityId,
              );
            }
            if (!ability) {
              try {
                ability = activatedAbilitiesOf(
                  ctx.input.view,
                  ctx.input.defs,
                  cardInstanceId(intent.sourceId),
                  ctx.input.rules.effectProviders,
                ).find((candidate) => candidate.id === intent.abilityId);
              } catch {
                ability = undefined;
              }
            }
            if (ability?.kind !== "activated") return null;
            const cost = intent.costChoice
              ? ability.alternativeCosts?.[intent.costChoice - 1]
              : ability.cost;
            if (!cost) return null;
            const selfCost =
              cost.exhaustSelf === true ||
              cost.killSelf === true ||
              cost.recycleSelf === true ||
              cost.banishSelf === true;
            const paysWith = Object.keys(cost).every((key) =>
              [
                "energy",
                "power",
                "discard",
                "exhaustSelf",
                "killSelf",
                "recycleSelf",
                "banishSelf",
              ].includes(key),
            );
            const discards = cost.discard?.count ?? 0;
            if (discards > 0 && discards > view.players[seat].hand.length - 1) return null;
            if (!selfCost && !paysWith) return null;
            const effectEnv = makeEnv(ctx, {
              effect: ability.effect,
              sourceId: cardInstanceId(intent.sourceId),
              sourceDef: def,
              sourceType: "ability",
            });
            const effectValue =
              ability.effect.kind === "empower" && ability.effect.target === "self"
                ? empowerGain(ctx, def, effectEnv)
                : abilityEffectValue(
                    ctx,
                    ability.effect,
                    cardInstanceId(intent.sourceId),
                    def,
                    "ability",
                  );
            const price = costValue(ctx, cost);
            const value = effectValue - price - 0.05;
            return value > 0 ? value : null;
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
              const cardId = cardInstanceId(id);
              if (!def) return total + 1;
              const intrinsic = intrinsicCardValue(ctx, def, cardId);
              const keep = isUnitDef(def) && def.energyCost <= 3 && intrinsic > 0.8;
              return total + (keep ? -1 : 1);
            }, 0);
          case "chooseBattlefield":
            // Todas as opções valem o mesmo: o desempate sorteia pelo rng do bot.
            return 0;
          case "chooseTurnOrder":
            // Conservador: quem ganha o sorteio abre a partida.
            return intent.order === "first" ? 1 : 0;
          case "hide": {
            const def = definition(input, intent.cardId);
            if (!def) return null;
            if (!hasKeywordNamed(def.keywords, "hidden")) return null;
            const body = intrinsicCardValue(ctx, def, cardInstanceId(intent.cardId));
            if (body <= 0) return null;
            const value = body * 0.9 - scoring.power;
            return value > 0 ? value : null;
          }
          case "decide":
            return decisionScore(ctx, intent.answer, scoring);
          default:
            return 0;
        }
      }
      let best = Number.NEGATIVE_INFINITY;
      const tied: IntentInput[] = [];
      let rng = input.rng;
      for (const choice of candidates) {
        const base = score(choice);
        if (base === null) continue;
        let rating = base;
        if (noise > 0) {
          const draw = nextInt(rng, 1_000_000);
          rng = draw.rng;
          rating += (draw.value / 1_000_000) * noise;
        }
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
