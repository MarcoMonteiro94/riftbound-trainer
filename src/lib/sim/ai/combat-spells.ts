/**
 * #1474: a mágica de Might vale pelo que muda no combate em andamento.
 *
 * Tudo é lido do efeito da carta (nunca do nome) e da view: quem morre dos dois lados e quem
 * fica com o campo, com e sem a mágica. É uma estimativa: ignora Prevent, gatilhos e a resposta
 * do oponente.
 */
import {
  cardInstanceId,
  keywordsOf,
  objectsMatching,
  opponentOf,
  type CardDefinition,
  type CardInstanceId,
  type EvalContext,
  type ObjectFilter,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { hasRestriction } from "@/lib/sim/engine/restrictions";
import type { BotInput } from "./bot";

type ChooseStep = Extract<Step, { kind: "choose" }>;

/** O que a mágica faz no combate a quem ela escolheu em `bind`. */
type CombatOp =
  | {
      readonly kind: "might";
      readonly bind: string;
      readonly amount: number;
      readonly min?: number;
    }
  | { readonly kind: "mightOf"; readonly bind: string; readonly of: string }
  | {
      readonly kind: "keyword";
      readonly bind: string;
      readonly role: "attacker" | "defender";
      readonly value: number;
    }
  /** [Tank] (-1) ou [Backline] (1): muda quem recebe o dano primeiro. */
  | { readonly kind: "order"; readonly bind: string; readonly value: number }
  | { readonly kind: "stun"; readonly bind: string }
  | { readonly kind: "swap"; readonly bind: string }
  | { readonly kind: "kill"; readonly bind: string };

export interface MightSpell {
  /** As escolhas de unidade, na ordem em que o efeito as pede. */
  readonly choices: readonly ChooseStep[];
  readonly ops: readonly CombatOp[];
  /** Passos que valem fora de combate (comprar, canalizar, desvirar uma unidade). */
  readonly extras: readonly { readonly step: Step; readonly fromHandOnly: boolean }[];
}

/** Uma mágica que pode ser jogada no meio do combate e que só mexe no combate (e nos extras). */
export function mightSpell(def: CardDefinition | undefined): MightSpell | undefined {
  if (def?.type !== "spell" || def.effect === undefined) return undefined;
  if (!playableInCombat(def)) return undefined;
  const chooses = new Map<string, ChooseStep>();
  const ops: CombatOp[] = [];
  const extras: { step: Step; fromHandOnly: boolean }[] = [];
  const bound = (target: unknown): string | undefined =>
    typeof target === "object" && target !== null && "bound" in target
      ? String(target.bound)
      : undefined;

  /** false: o efeito faz outra coisa (anular, ferir, mover…), e a mágica segue a nota de sempre. */
  function read(step: Step, fromHandOnly: boolean): boolean {
    switch (step.kind) {
      case "sequence":
        return step.steps.every((part) => read(part, fromHandOnly));
      case "if":
      case "ifYouDid": {
        const hand =
          fromHandOnly ||
          (step.kind === "if" &&
            step.condition.kind === "playOrigin" &&
            step.condition.origin === "hand");
        return (
          (step.then === undefined || read(step.then, hand)) &&
          (step.else === undefined || read(step.else, fromHandOnly))
        );
      }
      case "choose":
        chooses.set(step.bind, step);
        return true;
      case "giveMight": {
        const bind = bound(step.target);
        if (bind === undefined) return false;
        if (typeof step.amount === "number") {
          ops.push({ kind: "might", bind, amount: step.amount, min: step.min });
          return true;
        }
        const of =
          typeof step.amount === "object" && "mightOf" in step.amount
            ? bound(step.amount.mightOf)
            : undefined;
        if (of === undefined) return false;
        ops.push({ kind: "mightOf", bind, of });
        return true;
      }
      case "grantKeyword": {
        const bind = bound(step.target);
        if (bind !== undefined && (step.keyword === "tank" || step.keyword === "backline")) {
          ops.push({ kind: "order", bind, value: step.keyword === "tank" ? -1 : 1 });
          return true;
        }
        const role =
          step.keyword === "assault"
            ? "attacker"
            : step.keyword === "shield"
              ? "defender"
              : undefined;
        if (bind === undefined || role === undefined) return false;
        ops.push({
          kind: "keyword",
          bind,
          role,
          value: typeof step.value === "number" ? step.value : 1,
        });
        return true;
      }
      case "stun":
      case "swapMight":
      case "kill": {
        const bind = bound(step.target);
        if (bind === undefined) return false;
        // Matar só entra aqui quando é o preço: a unidade é própria.
        if (step.kind === "kill" && chooses.get(bind)?.filter.controller !== "friendly") {
          return false;
        }
        ops.push({ kind: step.kind === "swapMight" ? "swap" : step.kind, bind });
        return true;
      }
      case "ready": {
        // Desvirar Runes só devolve a energia da própria mágica.
        const bind = bound(step.target);
        if (bind === undefined || chooses.get(bind)?.filter.type !== "rune") {
          extras.push({ step, fromHandOnly });
        }
        return true;
      }
      case "draw":
      case "channel":
      case "createDelayed":
        extras.push({ step, fromHandOnly });
        return true;
      default:
        return false;
    }
  }

  if (!read(def.effect, false)) return undefined;
  if (!ops.some((op) => op.kind !== "kill")) return undefined;
  const choices = [...chooses.values()].filter(
    (step) =>
      step.when !== "resolution" && ops.some((op) => op.bind === step.bind) && step.bind !== "",
  );
  return { choices, ops, extras };
}

/** [Action], [Reaction] ou [Hidden] (virada para baixo, é jogada como Reaction). */
export function playableInCombat(def: CardDefinition): boolean {
  return (def.keywords ?? []).some((keyword) =>
    ["action", "reaction", "hidden"].includes(keyword.id),
  );
}

interface Fighter {
  readonly id: CardInstanceId;
  readonly friendly: boolean;
  readonly role: "attacker" | "defender";
  /** Might antes das mágicas: o que a unidade vale se morrer. */
  readonly worth: number;
  might: number;
  damage: number;
  stunned: boolean;
  dead: boolean;
  /** [Tank] recebe o dano letal antes, [Backline] depois. */
  order: number;
}

export interface CombatField {
  readonly field: CardInstanceId;
  readonly controller: Seat | null;
  readonly fighters: ReadonlyMap<CardInstanceId, Fighter>;
  /** O valor das unidades que uma mágica matou fora do combate (o preço dela). */
  readonly lost: number;
}

/** O combate em andamento, antes do dano, com o Might de cada unidade designada. */
export function combatField(
  input: BotInput,
  mightOf: (id: CardInstanceId) => number,
): CombatField | undefined {
  const { view, seat, defs, rules } = input;
  const showdown = view.showdown;
  const combat = showdown?.combat;
  if (!showdown || !combat || combat.step !== "showdown") return undefined;
  const field = view.battlefields.find((other) => other.card === showdown.battlefield);
  if (!field) return undefined;
  const fighters = new Map<CardInstanceId, Fighter>();
  for (const id of field.units) {
    const card = view.cards[id];
    const role = combat.designations[id];
    if (!card || role === undefined) continue;
    const keywords = keywordsOf(view, defs, id, rules.effectProviders);
    const has = (keyword: string) => keywords.some((entry) => entry.id === keyword);
    const might = mightOf(id);
    fighters.set(id, {
      id,
      friendly: card.controller === seat,
      role,
      worth: Math.max(0, might) + 1,
      might,
      damage: card.damage,
      stunned:
        card.stunned === true ||
        hasRestriction(view, defs, id, "dealCombatDamage", rules.effectProviders),
      dead: false,
      order: (has("tank") ? -1 : 0) + (has("backline") ? 1 : 0),
    });
  }
  return { field: field.card, controller: field.controller, fighters, lost: 0 };
}

/** Aplica a mágica, com as escolhas feitas, sobre as unidades do combate. */
export function applySpell(
  spell: MightSpell,
  targets: ReadonlyMap<string, readonly CardInstanceId[]>,
  combat: CombatField,
  mightOutside: (id: CardInstanceId) => number,
): CombatField {
  const fighters = new Map<CardInstanceId, Fighter>();
  for (const [id, fighter] of combat.fighters) fighters.set(id, { ...fighter });
  let lost = combat.lost;
  for (const op of spell.ops) {
    const chosen = targets.get(op.bind) ?? [];
    if (op.kind === "swap") {
      const [a, b] = chosen.map((id) => fighters.get(id));
      if (a && b) [a.might, b.might] = [b.might, a.might];
      continue;
    }
    for (const id of chosen) {
      const fighter = fighters.get(id);
      if (!fighter) {
        if (op.kind === "kill") lost += Math.max(0, mightOutside(id)) + 1;
        continue;
      }
      switch (op.kind) {
        case "might": {
          const raised = fighter.might + op.amount;
          fighter.might =
            op.amount < 0 && op.min !== undefined
              ? Math.min(fighter.might, Math.max(raised, op.min))
              : raised;
          break;
        }
        case "mightOf": {
          const source = targets.get(op.of)?.[0];
          if (source !== undefined) {
            fighter.might += Math.max(
              0,
              combat.fighters.get(source)?.might ?? mightOutside(source),
            );
          }
          break;
        }
        case "keyword":
          if (fighter.role === op.role) fighter.might += op.value;
          break;
        case "order":
          fighter.order = op.value;
          break;
        case "stun":
          fighter.stunned = true;
          break;
        case "kill":
          fighter.dead = true;
          break;
      }
    }
  }
  return { ...combat, fighters, lost };
}

/**
 * O maior valor que `damage` mata, na ordem de [Tank] e [Backline]: um degrau só recebe dano
 * depois que o anterior inteiro levou o letal. Dentro do degrau é uma mochila sobre o dano letal
 * (polinomial: unidades × dano), e basta o valor: morrem todas só quando ele é o total.
 */
function killedWorth(units: readonly Fighter[], damage: number): number {
  const lethal = (unit: Fighter) => Math.max(1, unit.might - unit.damage);
  let left = damage;
  let worth = 0;
  for (const order of [-1, 0, 1]) {
    const tier = units.filter((unit) => unit.order === order);
    const needed = tier.reduce((total, unit) => total + lethal(unit), 0);
    if (needed <= left) {
      left -= needed;
      worth += tier.reduce((total, unit) => total + unit.worth, 0);
      continue;
    }
    const best = new Array<number>(left + 1).fill(0);
    for (const unit of tier) {
      const cost = lethal(unit);
      for (let room = left; room >= cost; room -= 1) {
        best[room] = Math.max(best[room]!, best[room - cost]! + unit.worth);
      }
    }
    return worth + best[left]!;
  }
  return worth;
}

export interface CombatWeights {
  /** Peso da troca de unidades. */
  readonly trade: number;
  /** Tomar o campo. */
  readonly capture: number;
  /** Seguir com o campo. */
  readonly keep: number;
  /** O campo ficar com o oponente. */
  readonly lose: number;
}

/** Quanto o combate vale para o bot: as unidades trocadas e quem fica com o campo. */
export function combatValue(combat: CombatField, seat: Seat, weights: CombatWeights): number {
  const all = [...combat.fighters.values()];
  const side = (role: Fighter["role"]) =>
    all.filter((fighter) => fighter.role === role && !fighter.dead);
  const attackers = side("attacker");
  const defenders = side("defender");
  const power = (units: readonly Fighter[]) =>
    units.reduce((total, unit) => total + (unit.stunned ? 0 : Math.max(0, unit.might)), 0);
  const fights = attackers.length > 0 && defenders.length > 0;
  const worthOf = (units: readonly Fighter[]) => units.reduce((sum, unit) => sum + unit.worth, 0);
  const signed = (friendly: boolean, worth: number) => (friendly ? -worth : worth);

  let traded = 0;
  for (const fighter of all) {
    if (fighter.dead) traded += signed(fighter.friendly, fighter.worth);
  }
  /** O lado que sobrou depois do dano, se sobrou. */
  const survivor = (units: readonly Fighter[], against: readonly Fighter[]) => {
    const killed = fights ? killedWorth(units, power(against)) : 0;
    if (units.length === 0) return undefined;
    traded += signed(units[0]!.friendly, killed);
    return killed < worthOf(units) ? units[0] : undefined;
  };
  const defender = survivor(defenders, attackers);
  const attacker = survivor(attackers, defenders);
  // Sobrando os dois lados, os atacantes voltam e o campo fica como está.
  const holder = defender ?? attacker;
  const owner =
    holder === undefined ? null : holder.friendly ? seat : (opponentOf(seat) satisfies Seat);
  let value = (traded - combat.lost) * weights.trade;
  if (owner === seat) value += combat.controller === seat ? weights.keep : weights.capture;
  else if (owner !== null) value -= weights.lose;
  return value;
}

/** As unidades que cada escolha da mágica pode receber agora. */
export function candidatesFor(
  choice: ChooseStep,
  ctx: EvalContext,
  input: BotInput,
  among?: ReadonlySet<CardInstanceId>,
): CardInstanceId[] {
  // O que depende de outra escolha (`not`, `at`) é tratado na combinação das escolhas.
  const filter: ObjectFilter = { ...choice.filter };
  if (usesBound(filter.not)) delete (filter as { not?: unknown }).not;
  if (usesBound(filter.at)) delete (filter as { at?: unknown }).at;
  try {
    return objectsMatching(input.view, filter, ctx, { targeting: true }).filter(
      (id) => input.view.cards[id] !== undefined && (!among || among.has(id)),
    );
  } catch {
    return [];
  }
}

function usesBound(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  return "bound" in value || Object.values(value).some(usesBound);
}

/** Quantas unidades a escolha leva. */
function countOf(choice: ChooseStep): number {
  const count = choice.count;
  if (typeof count !== "object") return 1;
  const amount = "exact" in count ? count.exact : "upTo" in count ? count.upTo : 1;
  return typeof amount === "number" ? amount : 1;
}

/** Quantas combinações de alvos uma nota avalia no máximo: o teto de trabalho por mágica. */
export const MAX_TARGET_EVALUATIONS = 256;

/** O que distingue uma unidade para a conta: trocar uma pela outra igual não muda o valor. */
function sameAs(
  id: CardInstanceId,
  combat: CombatField,
  mightOutside: (id: CardInstanceId) => number,
): string {
  const unit = combat.fighters.get(id);
  if (!unit) return `out:${mightOutside(id)}`;
  const { friendly, role, worth, might, damage, stunned, order } = unit;
  return [friendly, role, worth, might, damage, stunned, order].join();
}

/** Os conjuntos de `size` unidades, sem repetir os que só trocam unidades iguais. */
function* picks(
  groups: readonly (readonly CardInstanceId[])[],
  size: number,
  from = 0,
): Generator<CardInstanceId[]> {
  if (size === 0) {
    yield [];
    return;
  }
  const group = groups[from];
  if (!group) return;
  for (let count = Math.min(size, group.length); count >= 0; count -= 1) {
    for (const rest of picks(groups, size - count, from + 1)) {
      yield [...group.slice(0, count), ...rest];
    }
  }
}

/**
 * O melhor valor do combate com a mágica, dentre as escolhas que faltam. `fixed` traz as já
 * feitas. Uma unidade não é escolhida duas vezes.
 */
export function bestCombatValue(
  spell: MightSpell,
  combat: CombatField,
  candidates: ReadonlyMap<string, readonly CardInstanceId[]>,
  fixed: ReadonlyMap<string, readonly CardInstanceId[]>,
  value: (after: CombatField) => number,
  mightOutside: (id: CardInstanceId) => number,
): number {
  let best = Number.NEGATIVE_INFINITY;
  let evaluations = 0;
  const chosen = new Map(fixed);
  const open = spell.choices.filter((choice) => !fixed.has(choice.bind));
  function visit(index: number) {
    const choice = open[index];
    if (!choice) {
      evaluations += 1;
      best = Math.max(best, value(applySpell(spell, chosen, combat, mightOutside)));
      return;
    }
    const taken = new Set([...chosen.values()].flat());
    const groups = new Map<string, CardInstanceId[]>();
    let free = 0;
    for (const id of candidates.get(choice.bind) ?? []) {
      if (taken.has(id)) continue;
      const key = sameAs(id, combat, mightOutside);
      groups.set(key, [...(groups.get(key) ?? []), id]);
      free += 1;
    }
    for (const picked of picks([...groups.values()], Math.min(countOf(choice), free))) {
      if (evaluations >= MAX_TARGET_EVALUATIONS) break;
      chosen.set(choice.bind, picked);
      visit(index + 1);
    }
    chosen.delete(choice.bind);
  }
  visit(0);
  return best;
}

/** O combate como vai ficar com as mágicas de Might que já estão na Chain. */
export function withPendingSpells(
  input: BotInput,
  combat: CombatField,
  except: string | undefined,
  mightOutside: (id: CardInstanceId) => number,
): CombatField {
  return input.view.chain.items.reduce((current, item) => {
    if (item.kind !== "card" || item.sourceId === undefined || item.sourceId === except) {
      return current;
    }
    const card = input.view.cards[cardInstanceId(item.sourceId)];
    const spell = mightSpell(card && input.defs[card.defId]);
    if (!spell || !item.frame?.targets) return current;
    return applySpell(spell, new Map(Object.entries(item.frame.targets)), current, mightOutside);
  }, combat);
}
