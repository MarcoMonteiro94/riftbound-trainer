/**
 * Passive abilities (363–366): statements of fact that hold while their
 * condition does. `passiveEffects` walks the objects, keeps the passives that
 * are active now and turns their effects into `ContinuousEffect`s. It is the
 * built-in provider of `EFFECT_PROVIDERS` (#24), so keywords, Might and,
 * later, costs and permissions see a passive without knowing where it came
 * from. Nothing is stored: every read derives the effects from the state.
 *
 * A passive is active when (365–366, 386.3, 720–725):
 * - its source is in the zone it works in: the board by default (365.1), or
 *   the zone its text names (`zone`, 366.1: "play me only…", Undying Legion
 *   in the trash). A passive that only changes its own card's cost works in
 *   every zone the card can be played from (366.2, 366.2.a): the hand, the
 *   Champion Zone and the chain while the card is being played, plus the zone
 *   it names. A facedown card's text is hidden, so its passives are not;
 * - its text is not Inactive (`isInactive`);
 * - a limited one ("once each turn", "N times each turn") was applied fewer
 *   times this turn than its limit (`GameState.abilityUses`); "on each of
 *   your turns" also needs it to be its controller's turn;
 * - its condition ("if", "while", 364.3.a) holds now.
 *
 * Timestamps (482): an effect carries its source's (`CardInstance.timestamp`,
 * given when the object came to be: for a permanent, when it entered the
 * board, 359.2.a). Ties go by printed order (ability, then effect), then by
 * target; the setup's objects come before everything (-1). 482.1 makes
 * timestamps relative, so only the order matters, and only inside a layer.
 *
 * Conditions and filters are read with the stored effects and the Buffs
 * (`buffProvider`), not the passives themselves: a passive that reads keywords or Might of the objects
 * passives change would otherwise call itself forever. Ordering passives by
 * their dependencies (481.2) is the extension point for that.
 *
 * Replacement effects in passives (368.1) are not here: they are
 * `GameState.replacements`.
 */

import type { Draft } from "immer";
import { InternalEngineError } from "../errors";
import { KEYWORDS, keywordValue, keywordsOf } from "../keywords";
import { allEffects, layerOf, type EffectProvider } from "../layers";
import { VICTORY_SCORE_EFFECTS, type EffectOpFilter } from "../effect-filters";
import { HIDDEN_DEF_ID } from "../projection";
import {
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type ContinuousEffect,
  type DelayedInstance,
  type GameState,
  type Seat,
} from "../types";
import { locatorOf, type CardLocation } from "../zones";
import { attachedAbilities } from "./equipment";
import type { Ability, AbilityZone, PassiveAbility } from "./ability";
import { dependentKeywordAbilities } from "./dependent-keywords";
import type { EffectSpec } from "./effect";
import { evaluateCondition, objectsMatching, resolveEffectOp, type EvalContext } from "./evaluate";
import { delayedEvalContext } from "./delayed";
import { buffProvider } from "./steps/status";

/** Whether `ability` (or a keyword ability it grants) has a passive effect `kind`. */
function abilityHasPassiveOp(ability: Ability, kind: string): boolean {
  if (
    ability.keywords?.some(
      (keyword) => keyword.ability && abilityHasPassiveOp(keyword.ability, kind),
    )
  ) {
    return true;
  }
  if (ability.kind !== "passive") return false;
  return ability.effects.some(
    (effect) =>
      effect.op.kind === kind ||
      (effect.op.kind === "grantAbility" && abilityHasPassiveOp(effect.op.ability, kind)),
  );
}

/**
 * Whether any definition in `defs` mentions a passive effect operation `kind`.
 * A pure fast guard for hot engine reads so they can skip deriving every
 * passive when no card can carry the op; false positives only cost the full
 * read.
 */
export function definitionsMayHavePassiveOp(defs: CardDefinitionMap, kind: string): boolean {
  for (const def of Object.values(defs)) {
    const meta = passiveMetaOf(def);
    if (meta !== undefined) {
      if (meta.ops.has(kind)) return true;
      continue;
    }
    if (
      def.abilities?.some((ability) => abilityHasPassiveOp(ability, kind)) === true ||
      def.keywords?.some(
        (keyword) => keyword.ability !== undefined && abilityHasPassiveOp(keyword.ability, kind),
      ) === true
    ) {
      return true;
    }
  }
  return false;
}

/** The timestamp of an object of the setup: older than any given one. */
const SETUP_TIMESTAMP = -1;

/** The key of an ability's use counter in `GameState.abilityUses`; a per-player limit adds the seat. */
export function abilityUseKey(sourceId: CardInstanceId, abilityId: string, seat?: Seat): string {
  return seat === undefined ? `${sourceId}:${abilityId}` : `${sourceId}:${abilityId}:${seat}`;
}

/** How many times `abilityId` of `sourceId` was applied this turn (386.3). */
export function abilityUses(
  state: GameState,
  sourceId: CardInstanceId,
  abilityId: string,
  seat?: Seat,
): number {
  const key = abilityUseKey(sourceId, abilityId, seat);
  return Object.hasOwn(state.abilityUses, key) ? state.abilityUses[key]! : 0;
}

/**
 * Record that a limited ability was applied once more this turn (386.3). A
 * "once each turn" passive leaves `passiveEffects` after this until the next
 * turn starts, when `beginTurn` empties the counters.
 */
export function markAbilityUsed(
  draft: Draft<GameState>,
  sourceId: CardInstanceId,
  abilityId: string,
  seat?: Seat,
): void {
  const key = abilityUseKey(sourceId, abilityId, seat);
  draft.abilityUses[key] = abilityUses(draft as GameState, sourceId, abilityId, seat) + 1;
}

/** 135.4, 724: Attached Rules Text and unattached Effect Text are Inactive. */
export function isInactive(
  state: GameState,
  objectId: CardInstanceId,
  text: "rules" | "effect" = "rules",
): boolean {
  const attached = state.cards[objectId]?.attachedTo !== undefined;
  return text === "rules" ? attached : !attached;
}

/** A permanent at a Location, a legend in the Legend Zone, a battlefield in play (107). */
function onBoard(where: CardLocation): boolean {
  return (
    where.zone === "base" ||
    where.zone === "battlefield" ||
    where.zone === "legendZone" ||
    where.zone === "battlefieldCard"
  );
}

/**
 * The card is on the chain being played: Pending when its cost is set (356),
 * or Finalized while a Counter can still target it (426).
 */
function beingPlayed(state: GameState, id: CardInstanceId): boolean {
  return state.chain.items.some((item) => item.kind === "card" && item.sourceId === id);
}

function inZone(where: CardLocation, zone: AbilityZone): boolean {
  return zone === "board" ? onBoard(where) : where.zone === zone;
}

/**
 * Whether an ability that works in `zone` (the board by default, 365.1, 380;
 * elsewhere when it says so, 366.1) works where its source is. A facedown
 * card's text is hidden, so it works nowhere.
 */
export function worksInZone(where: CardLocation, zone: AbilityZone = "board"): boolean {
  return where.zone !== "facedown" && inZone(where, zone);
}

/**
 * 366.2: the passive only changes how its own card is played: its cost ("I cost [2] less"),
 * its Location ("You may play me to an open battlefield", 355.2.b) or that it can't be
 * countered while on the chain.
 */
function changesOwnPlay(ability: PassiveAbility): boolean {
  return (
    ability.effects.length > 0 &&
    ability.effects.every(
      (effect) =>
        effect.affects === "self" &&
        ((effect.op.kind === "modifyCost" && effect.op.appliesTo === undefined) ||
          (effect.op.kind === "restriction" &&
            (effect.op.action === "counter" || effect.op.action === "playCard")) ||
          (effect.op.kind === "permission" &&
            effect.op.toLocation !== undefined &&
            effect.op.fromZone === undefined &&
            effect.op.timing === undefined)),
    )
  );
}

/**
 * 366.1: the zone a passive that only gives its own card "play me from there for
 * [X]" (a self `permission` with `fromZone`, with or without the `modifyCost`
 * of its cost) is about; undefined for any other passive.
 */
function playFromZoneOf(ability: PassiveAbility): "trash" | "banishment" | undefined {
  let zone: "trash" | "banishment" | undefined;
  for (const effect of ability.effects) {
    const { op } = effect;
    if (effect.affects !== "self") return undefined;
    if (op.kind === "permission" && (op.fromZone === "trash" || op.fromZone === "banishment")) {
      if (zone !== undefined && zone !== op.fromZone) return undefined;
      zone = op.fromZone;
    } else if (!(op.kind === "modifyCost" && op.appliesTo === undefined)) {
      return undefined;
    }
  }
  return zone;
}

/** The zone a card now on the chain, Pending, is being played from (`payload.from`, `play-from.ts`). */
function playedFromZone(state: GameState, id: CardInstanceId): unknown {
  return state.chain.items.find(
    (item) => item.kind === "card" && item.sourceId === id && item.status === "pending",
  )?.payload.from;
}

/** Whether `ability` works where its source is now (365.1, 366.1, 366.2.a). */
function worksHere(
  state: GameState,
  id: CardInstanceId,
  where: CardLocation,
  ability: PassiveAbility,
): boolean {
  if (where.zone === "facedown") return false;
  // 366.1: "You may play me from your trash for [3][C]": in that zone, and while
  // the card is played from it (356.1.a). Not in the hand: there it costs what it prints.
  const from = playFromZoneOf(ability);
  if (from !== undefined) {
    return where.zone === from || (where.zone === "chain" && playedFromZone(state, id) === from);
  }
  if (changesOwnPlay(ability)) {
    // 366.2.a: every zone the card can be played from, and the one it names.
    if (where.zone === "hand" || where.zone === "championZone") return true;
    if (where.zone === "chain") return beingPlayed(state, id);
    return ability.zone !== undefined && ability.zone !== "board" && where.zone === ability.zone;
  }
  return inZone(where, ability.zone ?? "board");
}

/** Within its limit this turn (386.3); "on each of your turns" only on its controller's. */
function withinLimit(state: GameState, instance: CardInstance, ability: PassiveAbility): boolean {
  const { limit } = ability;
  if (limit === undefined) return true;
  if (limit.per === "yourTurn" && state.turn.turnPlayer !== instance.controller) return false;
  return abilityUses(state, instance.id, ability.id) < limit.times;
}

/** What an effect spec of a passive affects now, in a stable order. */
function targetsOf(
  state: GameState,
  spec: EffectSpec,
  ctx: EvalContext,
  order: (a: CardInstanceId, b: CardInstanceId) => number,
): (CardInstanceId | Seat)[] {
  const { affects } = spec;
  if (affects === "self") return [ctx.source!];
  if ("player" in affects) {
    if (layerOf(spec.op) !== null) {
      throw new InternalEngineError(
        `Passive of ${ctx.source}: ${spec.op.kind} cannot affect a player`,
      );
    }
    return [affects.player === "you" ? ctx.controller : opponentOf(ctx.controller)];
  }
  if ("bound" in affects) {
    throw new InternalEngineError(`Passive of ${ctx.source}: nothing is bound in a passive`);
  }
  return objectsMatching(state, affects, ctx).sort(order);
}

const pad = (n: number) => String(n).padStart(3, "0");

/**
 * The continuous effects of every active passive ability (363–366), ordered
 * by timestamp, then printed order, then target. Pure; the provider of
 * `EFFECT_PROVIDERS`.
 */
export const passiveEffects: EffectProvider = (state, defs, filter) =>
  derivePassives(state, defs, undefined, filter);

/**
 * Only the passive effects that change the Victory Score (Aspirant's Climb).
 * Used for conditions evaluated inside `derivePassives`, whose provider list
 * excludes `passiveEffects` to avoid recursion; those conditions still need
 * the real Victory Score.
 */
const victoryScoreEffectsOnly: EffectProvider = (state, defs) =>
  derivePassives(state, defs, undefined, VICTORY_SCORE_EFFECTS);

/**
 * `victoryScoreEffectsOnly` de uma derivação: o estado não muda enquanto ela
 * roda (tudo é síncrono e puro), então os efeitos de Victory Score são os mesmos
 * em cada leitura de tags/palavras-chave por objeto e são derivados uma vez (#599).
 */
function victoryScoreOnceFor(state: GameState, defs: CardDefinitionMap): EffectProvider {
  let derived: readonly ContinuousEffect[] | undefined;
  return (current, currentDefs) =>
    current === state && currentDefs === defs
      ? (derived ??= victoryScoreEffectsOnly(state, defs))
      : victoryScoreEffectsOnly(current, currentDefs);
}

/** 725, 821.1.c: evaluate only the chosen Equipment's cost text for this payment. */
export function inactiveEquipCosts(
  state: GameState,
  defs: CardDefinitionMap,
  equipment: CardInstanceId,
): ContinuousEffect[] {
  return isInactive(state, equipment) ? derivePassives(state, defs, equipment) : [];
}

/** Passive abilities a definition itself carries (printed and dependent keywords). */
interface PrintedPassive {
  readonly ability: PassiveAbility;
  readonly key: string;
}

/**
 * Dados imutáveis derivados da definição (calculados uma vez quando a carta
 * entra no catálogo, sem registry de módulo): os passivos impressos e os ops
 * que `definitionsMayHavePassiveOp` responderia. Definições montadas à mão em
 * testes não têm o símbolo e calculam na hora.
 */
const PASSIVE_META = Symbol("rb.passiveMeta");

interface PassiveMeta {
  readonly passives: readonly PrintedPassive[] | null;
  readonly ops: ReadonlySet<string>;
}

function passiveMetaOf(def: CardDefinition): PassiveMeta | undefined {
  return (def as unknown as Record<symbol, PassiveMeta | undefined>)[PASSIVE_META];
}

function collectPassiveOps(ability: Ability, ops: Set<string>): void {
  for (const keyword of ability.keywords ?? []) {
    if (keyword.ability !== undefined) collectPassiveOps(keyword.ability, ops);
  }
  if (ability.kind !== "passive") return;
  for (const effect of ability.effects) {
    ops.add(effect.op.kind);
    if (effect.op.kind === "grantAbility") collectPassiveOps(effect.op.ability, ops);
  }
}

function computePrintedPassives(def: CardDefinition): readonly PrintedPassive[] | null {
  let passives: PrintedPassive[] | null = null;
  const printed = def.abilities ?? [];
  printed.forEach((ability, index) => {
    if (ability.kind === "passive") (passives ??= []).push({ ability, key: pad(index) });
  });
  if (
    def.keywords?.some(
      (keyword) => keyword.id === "empower" || KEYWORDS[keyword.id].class === "dependent",
    ) === true
  ) {
    const expanded = dependentKeywordAbilities(def.keywords, def.empowerLimit);
    expanded.forEach((ability, offset) => {
      if (ability.kind === "passive") {
        (passives ??= []).push({ ability, key: pad(printed.length + offset) });
      }
    });
  }
  return passives;
}

/** Guarda na definição, de forma não enumerável, os passivos e ops derivados. */
export function cachePassiveMeta<T extends CardDefinition>(def: T): T {
  if (PASSIVE_META in def) return def;
  const ops = new Set<string>();
  for (const ability of def.abilities ?? []) collectPassiveOps(ability, ops);
  for (const keyword of def.keywords ?? []) {
    if (keyword.ability !== undefined) collectPassiveOps(keyword.ability, ops);
  }
  Object.defineProperty(def, PASSIVE_META, {
    value: { passives: computePrintedPassives(def), ops } satisfies PassiveMeta,
  });
  return def;
}

function printedPassivesOf(
  def: CardDefinition,
  filter: EffectOpFilter | undefined,
): readonly PrintedPassive[] | null {
  const meta = passiveMetaOf(def);
  const all = meta === undefined ? computePrintedPassives(def) : meta.passives;
  if (all === null) return null;
  if (filter === undefined) return all;
  let passives: PrintedPassive[] | null = null;
  for (const entry of all) {
    if (entry.ability.effects.some((spec) => filter.accepts(spec.op.kind))) {
      (passives ??= []).push(entry);
    }
  }
  return passives;
}

function derivePassives(
  state: GameState,
  defs: CardDefinitionMap,
  equipSource?: CardInstanceId,
  filter?: EffectOpFilter,
): ContinuousEffect[] {
  const victoryOnce = victoryScoreOnceFor(state, defs);
  const evalProviders: readonly EffectProvider[] =
    filter === VICTORY_SCORE_EFFECTS ? [buffProvider] : [buffProvider, victoryOnce];
  const keywordAlterations = state.effects.some(
    (effect) => effect.op.kind === "grantKeyword" || effect.op.kind === "removeKeyword",
  );
  // Read once per card in this call: the sorts below compare the same ids many times (#126).
  const stamps = new Map<CardInstanceId, number>();
  const timestampOf = (id: CardInstanceId) => {
    let stamp = stamps.get(id);
    if (stamp === undefined)
      stamps.set(id, (stamp = state.cards[id]!.timestamp ?? SETUP_TIMESTAMP));
    return stamp;
  };
  const numberOf = (id: CardInstanceId) => Number(id.slice(1));
  const order = (a: CardInstanceId, b: CardInstanceId) =>
    timestampOf(a) - timestampOf(b) || numberOf(a) - numberOf(b) || (a < b ? -1 : a > b ? 1 : 0);

  // Targets of stored grantKeyword effects, collected once instead of scanning
  // state.effects per card (#471).
  let grantedKeywordTargets: Set<CardInstanceId> | undefined;
  const hasGrantedKeyword = (id: CardInstanceId): boolean => {
    if (state.effects.length === 0) return false;
    if (grantedKeywordTargets === undefined) {
      grantedKeywordTargets = new Set();
      for (const effect of state.effects) {
        if (effect.op.kind === "grantKeyword" && typeof effect.target === "string") {
          grantedKeywordTargets.add(effect.target as CardInstanceId);
        }
      }
    }
    return grantedKeywordTargets.has(id);
  };

  interface GrantedPassive {
    readonly key: string;
    readonly ability: PassiveAbility;
  }
  type GrantedMap = Map<CardInstanceId, GrantedPassive[]>;

  const isPassiveGrant = (
    effect: ContinuousEffect,
  ): effect is ContinuousEffect & {
    op: Extract<ContinuousEffect["op"], { kind: "grantAbility" }>;
  } => effect.op.kind === "grantAbility" && effect.op.ability.kind === "passive";

  /** Every passive ability granted by a continuous effect now, in timestamp order. */
  const collectGrants = (derived: readonly ContinuousEffect[]): GrantedMap => {
    const sources: ContinuousEffect[] = [];
    for (const effect of state.effects) if (isPassiveGrant(effect)) sources.push(effect);
    for (const effect of derived) if (isPassiveGrant(effect)) sources.push(effect);
    for (const effect of delayedEffects(state, defs))
      if (isPassiveGrant(effect)) sources.push(effect);
    sources.sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const found: GrantedMap = new Map();
    const seen = new Set<string>();
    for (const effect of sources) {
      if (typeof effect.target !== "string") continue;
      const target = effect.target as CardInstanceId;
      if (!Object.hasOwn(state.cards, target)) continue;
      if (effect.op.kind !== "grantAbility") continue;
      const grantedAbility = effect.op.ability;
      if (grantedAbility.kind !== "passive") continue;
      const id = `grant:${effect.id}:${grantedAbility.id}`;
      const key = `${effect.id}:${grantedAbility.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = found.get(target) ?? [];
      list.push({ key, ability: { ...grantedAbility, id } });
      found.set(target, list);
    }
    return found;
  };

  const sameGrants = (a: GrantedMap, b: GrantedMap): boolean => {
    if (a.size !== b.size) return false;
    for (const [id, list] of a) {
      const other = b.get(id);
      if (other === undefined || other.length !== list.length) return false;
      if (other.some((entry, index) => entry.key !== list[index]!.key)) return false;
    }
    return true;
  };

  const deriveOnce = (granted: GrantedMap): ContinuousEffect[] => {
    const hasGranted = granted.size > 0;
    let locate: ((id: CardInstanceId) => CardLocation | null) | undefined;
    interface Candidate {
      readonly id: CardInstanceId;
      readonly instance: CardInstance;
      readonly passives: readonly { ability: PassiveAbility; key: string }[];
    }
    const candidates: Candidate[] = [];
    const ids =
      equipSource === undefined ? (Object.keys(state.cards) as CardInstanceId[]) : [equipSource];
    for (const id of ids) {
      const instance = state.cards[id]!;
      // A projected state's hidden card (`projectState`): its text is unknown.
      if (instance.defId === HIDDEN_DEF_ID) continue;
      const inactive = equipSource === undefined && instance.attachedTo !== undefined;
      const hasAttached = !inactive && (instance.attachments?.length ?? 0) > 0;
      const grantedHere = hasGranted ? granted.get(id) : undefined;
      // Fast path: active card with no attached/granted text and no stored
      // keyword alteration uses only the definition's own passives (#1313).
      const def = Object.hasOwn(defs, instance.defId) ? defs[instance.defId] : undefined;
      if (!def) throw new InternalEngineError(`passiveEffects: no definition ${instance.defId}`);
      if (
        !inactive &&
        !hasAttached &&
        (grantedHere === undefined || grantedHere.length === 0) &&
        !keywordAlterations &&
        equipSource === undefined
      ) {
        const passives = printedPassivesOf(def, filter);
        if (passives !== null) candidates.push({ id, instance, passives });
        continue;
      }
      const grantedPassives = grantedHere ?? [];
      const attached = hasAttached ? attachedAbilities(state, defs, id) : undefined;
      // Reading passive keyword grants here would recurse into this layer calculation (481.2).
      const grantedKeyword = hasGrantedKeyword(id);
      const mightHaveKeyword = Boolean(def.keywords?.length) || grantedKeyword;
      const printed = inactive
        ? []
        : attached
          ? [...(def.abilities ?? []), ...attached]
          : (def.abilities ?? []);
      if (printed.length === 0 && !mightHaveKeyword && grantedPassives.length === 0) continue;
      // Only dependent keywords (Legion/Level/Empowered/Empower) expand into
      // abilities: skip reading keywords when no printed or stored keyword can
      // be one (#471).
      const dependentKeywords =
        !inactive &&
        (grantedKeyword ||
          (def.keywords?.some(
            (keyword) => keyword.id === "empower" || KEYWORDS[keyword.id].class === "dependent",
          ) ??
            false));
      const passives: { ability: PassiveAbility; key: string }[] = [];
      const keep = (ability: PassiveAbility) =>
        filter === undefined || ability.effects.some((spec) => filter.accepts(spec.op.kind));
      printed.forEach((ability, index) => {
        if (ability.kind === "passive" && keep(ability)) {
          passives.push({ ability, key: pad(index) });
        }
      });
      if (dependentKeywords) {
        // Sem providers, `keywordsOf` lê só os efeitos armazenados: passa o array
        // direto em vez de refazer `allEffects(state, defs, [])` por carta.
        const expanded = dependentKeywordAbilities(
          keywordsOf(state, defs, id, [], state.effects),
          def.empowerLimit,
        );
        expanded.forEach((ability, offset) => {
          if (ability.kind === "passive" && keep(ability)) {
            passives.push({ ability, key: pad(printed.length + offset) });
          }
        });
      }
      for (const { ability, key } of grantedPassives) {
        if (keep(ability)) passives.push({ ability, key: `g:${key}` });
      }
      if (passives.length === 0) continue;
      candidates.push({ id, instance, passives });
    }
    // Only the cards that may have a passive are ordered, instead of sorting
    // every card of the match on each read (#471).
    candidates.sort((a, b) => order(a.id, b.id));
    const effects: ContinuousEffect[] = [];
    for (const { id, instance, passives } of candidates) {
      const where = (locate ??= locatorOf(state))(id);
      if (where === null || where.zone === "facedown") continue;

      // 190.2, 378.1: a battlefield's text belongs to whoever controls it; the
      // card's own `controller` field is only its owner.
      const controller =
        where.zone === "battlefieldCard"
          ? (state.battlefields[where.battlefield]!.controller ?? instance.controller)
          : instance.controller;
      // The stored effects only, and the Buffs: see the module header (481.2).
      // `buffProvider` reads counters only, never a passive, so it cannot loop.
      const baseCtx: EvalContext = {
        defs,
        rules: { effectProviders: evalProviders },
        source: id,
        controller,
        bindings: {},
      };
      for (const { ability, key } of passives) {
        const ctx: EvalContext =
          ability.linkSource === undefined
            ? baseCtx
            : { ...baseCtx, linkSource: ability.linkSource };
        if (!worksHere(state, id, where, ability)) continue;
        if (!withinLimit(state, instance, ability)) continue;
        if (ability.condition && !evaluateCondition(state, ability.condition, ctx)) continue;
        ability.effects.forEach((spec, effectIndex) => {
          if (filter !== undefined && !filter.accepts(spec.op.kind)) return;
          if (
            equipSource !== undefined &&
            !(spec.op.kind === "modifyCost" && spec.op.appliesTo === "equip")
          )
            return;
          for (const target of targetsOf(state, spec, ctx, order)) {
            if (spec.op.kind === "grantActivatedAbilities") {
              const { from, exhaust } = spec.op;
              if (target === "p1" || target === "p2") continue;
              const targetId = target as CardInstanceId;
              const sources = objectsMatching(state, from, ctx).sort(order);
              for (const sourceCard of sources) {
                if (sourceCard === targetId) continue;
                const sourceCardInstance = state.cards[sourceCard];
                if (!sourceCardInstance || !Object.hasOwn(defs, sourceCardInstance.defId)) continue;
                const sourceDef = defs[sourceCardInstance.defId]!;
                (sourceDef.abilities ?? []).forEach((candidate, abilityIndex) => {
                  if (candidate.kind !== "activated") return;
                  if (
                    exhaust === true &&
                    candidate.cost.exhaustSelf !== true &&
                    !(
                      candidate.alternativeCosts?.some((cost) => cost.exhaustSelf === true) ?? false
                    )
                  ) {
                    return;
                  }
                  effects.push({
                    id: `passive:${id}:${key}:${pad(effectIndex)}:${targetId}:from:${sourceCard}:${pad(abilityIndex)}`,
                    timestamp: timestampOf(id),
                    sourceId: id,
                    target: targetId,
                    layer: 3,
                    op: { kind: "grantAbility", ability: candidate },
                    duration: "whileActive",
                  });
                });
              }
              continue;
            }
            const op = resolveEffectOp(state, spec.op, ctx);
            effects.push({
              id: `passive:${id}:${key}:${pad(effectIndex)}:${target}`,
              timestamp: timestampOf(id),
              sourceId: id,
              target,
              layer: layerOf(op),
              op,
              duration: "whileActive",
            });
          }
        });
      }
    }
    return effects;
  };

  let granted: GrantedMap = new Map();
  for (let pass = 0; pass < 64; pass += 1) {
    const effects = deriveOnce(granted);
    const next = collectGrants(effects);
    if (sameGrants(granted, next)) return effects;
    granted = next;
  }
  throw new InternalEngineError("passiveEffects: granted passives did not converge");
}

/* ---------------------------------------------------------------- */
/*  Delayed Passives (391.4)                                        */
/* ---------------------------------------------------------------- */

/** What an effect spec of a Delayed Passive affects now. */
function delayedTargetsOf(
  state: GameState,
  instance: DelayedInstance,
  spec: PassiveAbility["effects"][number],
  ctx: EvalContext,
): (CardInstanceId | Seat)[] {
  const { affects } = spec;
  if (affects === "self") {
    return Object.hasOwn(state.cards, instance.sourceId) ? [instance.sourceId] : [];
  }
  if ("player" in affects) {
    if (layerOf(spec.op) !== null) {
      throw new InternalEngineError(
        `Delayed ${instance.id}: ${spec.op.kind} cannot affect a player`,
      );
    }
    return [affects.player === "you" ? instance.controller : opponentOf(instance.controller)];
  }
  if ("bound" in affects) {
    const value = instance.bindings[affects.bound];
    if (value === undefined || typeof value === "number" || typeof value === "string") {
      throw new InternalEngineError(
        `Delayed ${instance.id}: ${affects.bound} is not bound to objects`,
      );
    }
    // A bound object that changed zones is a new one (124): the effect does not follow it.
    return [...value].filter((id) => Object.hasOwn(state.cards, id)).sort();
  }
  return objectsMatching(state, affects, ctx).sort();
}

/**
 * 391.4: the continuous effects of the Delayed Passives whose window is open
 * and whose condition holds now. Pure; one of `EFFECT_PROVIDERS`. Conditions
 * and filters are read with the stored effects and the Buffs only, as a
 * printed passive's (`passives.ts`).
 */
export const delayedEffects: EffectProvider = (state, defs, filter) => {
  const effects: ContinuousEffect[] = [];
  for (const instance of state.delayed) {
    const { ability } = instance;
    if (ability.kind !== "passive") continue;
    if (filter !== undefined && !ability.effects.some((spec) => filter.accepts(spec.op.kind)))
      continue;
    const ctx = delayedEvalContext(instance, defs, { effectProviders: [buffProvider] });
    if (ability.condition && !evaluateCondition(state, ability.condition, ctx)) continue;
    ability.effects.forEach((spec, index) => {
      if (filter !== undefined && !filter.accepts(spec.op.kind)) return;
      const op = resolveEffectOp(state, spec.op, ctx);
      for (const target of delayedTargetsOf(state, instance, spec, ctx)) {
        effects.push({
          id: `delayed:${instance.id}:${pad(index)}:${target}`,
          timestamp: instance.timestamp,
          sourceId: instance.sourceId,
          target,
          layer: layerOf(op),
          op,
          duration: "whileActive",
          ...(instance.once && instance.onceFilter !== undefined
            ? { onlyCards: instance.onceFilter }
            : {}),
        });
      }
    });
  }
  return effects;
};

/** 391.4: the card a scoped `once` effect applies to now: resolving, or being played. */
export function currentCardOf(state: GameState): CardInstanceId | undefined {
  const resolving = state.chain.resolvingItem;
  if (resolving !== undefined) {
    return state.chain.items.find((item) => item.id === resolving)?.sourceId;
  }
  const pending = [...state.chain.items]
    .reverse()
    .find((item) => item.status === "pending" && item.sourceId !== undefined);
  return pending?.sourceId;
}

/** 137, 479.4.d: each Attached card contributes its printed Might Bonus. */
const attachmentMight: EffectProvider = (state, defs) => {
  const effects: ContinuousEffect[] = [];
  for (const card of Object.values(state.cards)) {
    const sourceId = card.id;
    const target = card.attachedTo;
    if (!target || !state.cards[target]?.attachments?.includes(sourceId)) continue;
    const amount = Object.hasOwn(defs, card.defId) ? defs[card.defId]?.mightBonus : undefined;
    if (amount === undefined || amount === 0) continue;
    effects.push({
      id: `attachment:${sourceId}`,
      sourceId,
      target,
      timestamp: card.timestamp ?? SETUP_TIMESTAMP,
      layer: 4,
      op: { kind: "modifyMight", amount },
      duration: "whileActive",
    });
  }
  return effects.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};

/** The providers a keyword may be read through; `combatKeywordMight` reads them, not itself. */
const KEYWORD_SOURCES: readonly EffectProvider[] = Object.freeze([
  passiveEffects,
  buffProvider,
  delayedEffects,
  attachmentMight,
]);

/**
 * 807.1.c, 814.1.c: "while I am an attacker, I have +X Might" (Assault) and
 * "while I am a defender, I have +X Might" (Shield). The designation lasts as
 * long as the Combat does (807.1.d.1, 814.1.d.1). The value is the sum of every
 * instance, printed or granted (807.2, 814.2), read through the other providers
 * (a provider must not read keywords through itself, see `keywords.ts`).
 */
const combatKeywordMight: EffectProvider = (state, defs) => {
  const designations = state.showdown?.combat?.designations;
  if (designations === undefined) return [];
  const effects: ContinuousEffect[] = [];
  // #599: the effects the keywords are read through, once for every designated unit.
  const sources = allEffects(state, defs, KEYWORD_SOURCES);
  for (const id of Object.keys(designations).sort() as CardInstanceId[]) {
    const designation = designations[id];
    const card = Object.hasOwn(state.cards, id) ? state.cards[id] : undefined;
    if (!card || !Object.hasOwn(defs, card.defId)) continue;
    const keyword = designation === "attacker" ? "assault" : "shield";
    const amount = keywordValue(state, defs, id, keyword, KEYWORD_SOURCES, sources);
    if (amount <= 0) continue;
    effects.push({
      id: `combat:${keyword}:${id}`,
      sourceId: id,
      target: id,
      timestamp: card.timestamp ?? SETUP_TIMESTAMP,
      layer: 4,
      op: { kind: "modifyMight", amount },
      duration: "whileActive",
    });
  }
  return effects;
};

/**
 * The built-in effect providers (#24): the passive abilities, then the +1
 * Might of each Buff (703, `buffProvider`), then the Delayed Passives (391.4,
 * `delayedEffects`), the Might Bonus of Attached cards (718.4) and the Might
 * of Assault and Shield in Combat (`combatKeywordMight`).
 */
export const EFFECT_PROVIDERS: readonly EffectProvider[] = Object.freeze([
  ...KEYWORD_SOURCES,
  combatKeywordMight,
]);

/**
 * Every continuous effect in play now: `GameState.effects`, then what each
 * provider derives (by default the passives). Stable: the same state gives
 * the same list in the same order. Pure.
 */
export function activeEffects(
  state: GameState,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  filter?: EffectOpFilter,
): ContinuousEffect[] {
  return allEffects(state, defs, providers, filter);
}
