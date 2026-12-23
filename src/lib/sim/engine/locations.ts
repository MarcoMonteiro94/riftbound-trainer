/**
 * Onde uma carta pode ser jogada (355.2): a Location de uma unidade ou de um
 * gear no passo 2 do pipeline (`play.ts`).
 *
 * - 355.2.a: por padrão, uma unidade entra na Base do seu controlador ou num
 *   battlefield que ele controla; um gear entra na Base (359.2.d).
 * - 355.2.b: efeitos concedem outras: as `permission` com `toLocation` de
 *   `activeEffects` (sobre a carta ou sobre o jogador).
 * - 822 Ambush: também os battlefields onde o jogador controla unidades
 *   (822.1.b), e [Reaction] enquanto é jogada para um deles. Redundante (822.2).
 *   Se não houver mais unidade lá antes da finalização, a permissão deixa de
 *   valer (822.3): o passo 5 recalcula estas Locations.
 * - 830 Deploy: o gear pode ir para qualquer battlefield e só para um
 *   battlefield (830.1.b).
 *
 * Fora daqui: jogar de outra zona (`fromZone`).
 */

import { matchesFilter } from "./dsl/evaluate";
import { activeEffects, EFFECT_PROVIDERS } from "./dsl/passives";
import { PAID_LOCATION_EFFECTS } from "./effect-filters";
import type { EffectProvider } from "./layers";
import { hasKeyword } from "./keywords";
import { isOpen, locationOf } from "./query";
import { locateCard } from "./zones";
import { hasRestriction } from "./restrictions";
import {
  cardInstanceId,
  isPrintedUnitGear,
  isUnitLike,
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type GameState,
  type Location,
  type Seat,
} from "./types";

function sameLocation(a: Location, b: Location): boolean {
  return a.kind === "base"
    ? b.kind === "base" && a.seat === b.seat
    : b.kind === "battlefield" && a.id === b.id;
}

/** Whether `locations` has `location`. */
export function includesLocation(locations: readonly Location[], location: Location): boolean {
  return locations.some((candidate) => sameLocation(candidate, location));
}

function definitionOf(
  state: GameState,
  defs: CardDefinitionMap,
  cardId: CardInstanceId,
): CardDefinition | undefined {
  const defId = state.cards[cardId]?.defId;
  return defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId] : undefined;
}

/** Os battlefields, na ordem, como Locations. */
function battlefields(state: GameState, keep: (index: number) => boolean): Location[] {
  return state.battlefields
    .filter((_bf, index) => keep(index))
    .map((bf): Location => ({ kind: "battlefield", id: bf.card }));
}

/**
 * 822.1.b: os battlefields onde `seat` controla unidades, se a carta tem
 * Ambush (impressa ou concedida); nenhum sem ela.
 */
export function ambushLocations(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  effects?: readonly ContinuousEffect[],
): Location[] {
  if (!isUnitLike(state, definitionOf(state, defs, cardId), cardId)) return [];
  // Sem unidade em battlefield, não vale ler as keywords (o caminho comum).
  if (state.battlefields.every((bf) => bf.units.length === 0)) return [];
  if (!hasKeyword(state, defs, cardId, "ambush", providers, effects)) return [];
  const found = battlefields(state, (index) =>
    state.battlefields[index]!.units.some((id) => state.cards[id]?.controller === seat),
  );
  // "I can [Ambush] to …": uma permissão de Local com timing [Reaction] soma os dela.
  const def = definitionOf(state, defs, cardId)!;
  effects ??= activeEffects(state, defs, providers, PAID_LOCATION_EFFECTS);
  const granted = permissionEffects(seat, cardId, def, effects).filter(
    ({ op }) => op.timing === "reaction",
  );
  for (const location of locationsOfPermissions(state, seat, cardId, granted, defs, providers)) {
    if (!includesLocation(found, location)) found.push(location);
  }
  return found;
}

/** Um `permission` ativo sobre `cardId`, com a Location que ele concede. */
interface PermissionEffect {
  readonly sourceId: CardInstanceId;
  readonly op: Extract<ContinuousEffect["op"], { kind: "permission" }>;
}

/** As permissões que valem para `seat` jogar `cardId` (355.2.b). */
function permissionEffects(
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  effects: readonly ContinuousEffect[],
): PermissionEffect[] {
  const result: PermissionEffect[] = [];
  for (const effect of effects) {
    const { op } = effect;
    if (op.kind !== "permission" || op.toLocation === undefined) continue;
    if (effect.target !== cardId && effect.target !== seat) continue;
    // Jogar de outra zona é outra permissão (fora do escopo): só a mão.
    if (op.fromZone !== undefined && op.fromZone !== "hand") continue;
    if (op.types !== undefined && !op.types.includes(def.type)) continue;
    result.push({ sourceId: effect.sourceId, op });
  }
  return result;
}

/**
 * Whether the battlefield `id` satisfies the restriction of `op`: open
 * (170.11.c), occupied by the wanted controller (170.11.b), occupied by units
 * of the wanted controller (`occupiedByUnits`), conquered this turn (471.1)
 * or the battlefield of the ongoing Combat where `seat` attacks (466.2.c.1).
 * Read when the Location is chosen and again at step 5.
 */
function allowsBattlefield(
  state: GameState,
  seat: Seat,
  op: PermissionEffect["op"],
  id: CardInstanceId,
  sourceId: CardInstanceId,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): boolean {
  if (op.openOnly === true && !isOpen(state, id)) return false;
  const bf = state.battlefields.find((candidate) => candidate.card === id);
  if (bf === undefined) return false;
  if (op.occupiedBy !== undefined) {
    const wanted = op.occupiedBy === "friendly" ? seat : opponentOf(seat);
    if (bf.controller !== wanted || bf.units.length === 0) return false;
  }
  if (op.occupiedByUnits !== undefined) {
    const wanted = op.occupiedByUnits === "friendly" ? seat : opponentOf(seat);
    if (!bf.units.some((unit) => state.cards[unit]?.controller === wanted)) return false;
  }
  if (op.battlefieldContains !== undefined) {
    const ctx = {
      defs,
      rules: { effectProviders: providers },
      source: sourceId,
      controller: seat,
      bindings: {},
      sourceLocation: { kind: "battlefield" as const, id },
    };
    const wanted = op.battlefieldContains;
    if (!bf.units.some((unit) => matchesFilter(state, unit, wanted, ctx))) return false;
  }
  if (op.conqueredThisTurn === true && !state.conqueredThisTurn[seat].includes(id)) {
    return false;
  }
  if (op.attackingBattlefield === true) {
    const showdown = state.showdown;
    if (showdown?.combat === null || showdown?.combat === undefined) return false;
    if (showdown.combat.attacker !== seat || showdown.battlefield !== id) return false;
  }
  return true;
}

/** The paid objects' Locations recorded in step 2 for a printed additional cost (Stalking Wolf). */
function paidCostLocations(state: GameState, cardId: CardInstanceId, specId: string): Location[] {
  const item = state.chain.items.find(
    (candidate) => candidate.kind === "card" && candidate.sourceId === cardId,
  );
  if (item === undefined) return [];
  const paid = item.payload.paidAdditional;
  if (!Array.isArray(paid) || !paid.includes(specId)) return [];
  const raw = item.payload.additionalCostLocations;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return [];
  const locations = (raw as Record<string, unknown>)[specId];
  if (!Array.isArray(locations)) return [];
  return locations.filter(
    (loc): loc is Location =>
      typeof loc === "object" &&
      loc !== null &&
      ((loc as Location).kind === "base" ||
        ((loc as Location).kind === "battlefield" &&
          typeof (loc as { id?: unknown }).id === "string")),
  );
}

/** Whether a continuous cost effect's `onlyCards` filters match the card being played. */
function cardMatchesCostEffect(
  state: GameState,
  cardId: CardInstanceId | undefined,
  seat: Seat,
  effect: Extract<ContinuousEffect["op"], { kind: "modifyCost" }>,
  sourceId: CardInstanceId,
  extraFilter: ContinuousEffect["onlyCards"],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): boolean {
  if (cardId === undefined) return false;
  const filters = [extraFilter, effect.onlyCards].filter(
    (filter): filter is NonNullable<typeof filter> => filter !== undefined,
  );
  if (filters.length === 0) return true;
  const ctx = {
    defs,
    rules: { effectProviders: providers },
    source: sourceId,
    controller: seat,
    bindings: {},
  };
  return filters.every((filter) => matchesFilter(state, cardId, filter, ctx, { anyZone: true }));
}

interface PaidDestinationEffect {
  readonly effectId: string;
  readonly battlefield: CardInstanceId;
}

/** The active "pay this to play there" effects that apply to playing `cardId` by `seat`. */
function paidDestinationEffects(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  effects: readonly ContinuousEffect[],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): PaidDestinationEffect[] {
  const result: PaidDestinationEffect[] = [];
  for (const effect of effects) {
    if (effect.op.kind !== "modifyCost" || effect.op.additional?.toSourceBattlefield !== true) {
      continue;
    }
    if (effect.target !== cardId && effect.target !== seat) continue;
    const battlefield = effect.sourceId;
    if (!state.battlefields.some((bf) => bf.card === battlefield)) continue;
    if (
      !cardMatchesCostEffect(
        state,
        cardId,
        seat,
        effect.op,
        effect.sourceId,
        effect.onlyCards,
        defs,
        providers,
      )
    ) {
      continue;
    }
    result.push({ effectId: effect.id, battlefield });
  }
  return result;
}

function optionalCostIdsOf(item: ChainItem | undefined): string[] {
  const raw = item?.payload.optionalCosts;
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
}

/**
 * "If they do, they play it to this battlefield": after paying the optional
 * additional cost, the play's Location is forced to the effect's battlefield.
 * Null when no such cost was paid.
 */
export function forcedPaidDestination(
  state: GameState,
  item: Pick<ChainItem, "controller" | "sourceId" | "payload">,
  def: CardDefinition,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): Location | null {
  if (def.type !== "unit" && def.type !== "gear") return null;
  const cardId = item.sourceId;
  if (cardId === undefined) return null;
  const paid = optionalCostIdsOf(item as ChainItem);
  if (paid.length === 0) return null;
  const effects = activeEffects(state, defs, providers, PAID_LOCATION_EFFECTS);
  for (const candidate of paidDestinationEffects(
    state,
    item.controller,
    cardId,
    effects,
    defs,
    providers,
  )) {
    if (paid.includes(candidate.effectId)) {
      return { kind: "battlefield", id: candidate.battlefield };
    }
  }
  return null;
}

/** As Locations que uma permissão (355.2.b) concede a `seat` para esta carta. */
function permittedLocations(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  sourceId: CardInstanceId,
  op: PermissionEffect["op"],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): Location[] {
  const result: Location[] = [];
  if (op.locationOfPaidCost !== undefined) {
    return paidCostLocations(state, cardId, op.locationOfPaidCost).filter(
      (loc): loc is Location & { kind: "battlefield" } => loc.kind === "battlefield",
    );
  }
  if (op.toLocation === "base") result.push({ kind: "base", seat });
  else if (op.toLocation === "battlefield") {
    result.push(
      ...battlefields(state, (index) =>
        allowsBattlefield(
          state,
          seat,
          op,
          state.battlefields[index]!.card,
          sourceId,
          defs,
          providers,
        ),
      ),
    );
  } else {
    const here = locationOf(state, sourceId);
    if (
      here?.kind === "battlefield" &&
      allowsBattlefield(state, seat, op, here.id, sourceId, defs, providers)
    ) {
      result.push(here);
    } else if (here?.kind === "base" && here.seat === seat) result.push(here);
  }
  return result;
}

function locationsOfPermissions(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  permissions: readonly PermissionEffect[],
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[],
): Location[] {
  const result: Location[] = [];
  for (const { sourceId, op } of permissions) {
    result.push(...permittedLocations(state, seat, cardId, sourceId, op, defs, providers));
  }
  return result;
}

/** 355.2: "Units can't be played here" (or "only to their base") keeps `seat`'s unit off `battlefield`. */
export function playLocationBlocked(
  state: GameState,
  seat: Seat,
  battlefield: CardInstanceId,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  effects?: readonly ContinuousEffect[],
): boolean {
  return hasRestriction(
    state,
    defs,
    seat,
    "playUnitToBattlefield",
    providers,
    { battlefield },
    effects,
  );
}

/**
 * 185.2.a: as Locations de um token que `seat` joga sem que o efeito diga onde: as de uma carta
 * com a mesma definição que ele jogasse (355.2). O token ainda não existe: a consulta usa uma
 * instância de sondagem, fora de qualquer zona, numa cópia rasa do estado.
 */
export function tokenPlayLocations(
  state: GameState,
  seat: Seat,
  defId: string,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
): Location[] {
  const id = cardInstanceId("probe:token");
  const probe: CardInstance = {
    id,
    defId,
    owner: seat,
    controller: seat,
    token: true,
    exhausted: true,
    damage: 0,
    damageBy: {},
    lastDamage: null,
    timestamp: state.nextTimestamp,
  };
  const probed = { ...state, cards: { ...state.cards, [id]: probe } };
  return validPlayLocations(probed, seat, id, defs, providers);
}

/**
 * 355.2: as Locations para onde `seat` pode jogar `cardId` agora, sem
 * repetição: a Base primeiro, depois os battlefields na ordem do tabuleiro.
 * Uma unidade: a Base, os battlefields que controla (355.2.a), os de Ambush
 * (822.1.b) e os das permissões (355.2.b). Um gear: a Base; com Deploy, todos
 * os battlefields e não a Base (830.1.b); as permissões somam. Um spell: nenhuma.
 * Uma permissão `only` substitui as Locations padrão ("Play me only to …").
 */
export function validPlayLocations(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  effects?: readonly ContinuousEffect[],
): Location[] {
  const def = definitionOf(state, defs, cardId);
  if (def === undefined || (def.type !== "unit" && def.type !== "gear")) return [];
  const unitLike = def.type === "unit" || isPrintedUnitGear(def);
  // `effects`: os `activeEffects` já calculados (quem consulta várias cartas os reusa).
  effects ??= activeEffects(state, defs, providers, PAID_LOCATION_EFFECTS);
  const permissions = permissionEffects(seat, cardId, def, effects);
  const exclusive = permissions.filter(({ op }) => op.only === true);
  const found: Location[] = [];
  if (exclusive.length > 0) {
    found.push(...locationsOfPermissions(state, seat, cardId, exclusive, defs, providers));
  } else if (unitLike) {
    found.push({ kind: "base", seat });
    found.push(...battlefields(state, (index) => state.battlefields[index]!.controller === seat));
    found.push(...ambushLocations(state, seat, cardId, defs, providers, effects));
    found.push(...locationsOfPermissions(state, seat, cardId, permissions, defs, providers));
  } else {
    const deploy = hasKeyword(state, defs, cardId, "deploy", providers, effects);
    if (deploy) found.push(...battlefields(state, () => true));
    else found.push({ kind: "base", seat });
    // 830.1.b: "Play this only to a battlefield", whatever else permits.
    const permitted = locationsOfPermissions(state, seat, cardId, permissions, defs, providers);
    found.push(...(deploy ? permitted.filter((loc) => loc.kind === "battlefield") : permitted));
  }
  // "If they do, they play it to this battlefield": the battlefield is a legal
  // Location while the optional cost can still be chosen; once the Location is
  // chosen (step 5), only if the play paid it.
  const pending = state.chain.items.find(
    (item) => item.kind === "card" && item.sourceId === cardId,
  );
  const locationChosen = pending !== undefined && pending.payload.location !== undefined;
  const paid = optionalCostIdsOf(pending);
  for (const destination of paidDestinationEffects(state, seat, cardId, effects, defs, providers)) {
    if (locationChosen && !paid.includes(destination.effectId)) continue;
    found.push({ kind: "battlefield", id: destination.battlefield });
  }
  // "Units can't be played here" (and "only to their base"): a restriction on
  // the battlefield or on the seat removes those battlefields from a unit's
  // legal Locations (355.2).
  const allowed = unitLike
    ? found.filter(
        (loc) =>
          loc.kind !== "battlefield" ||
          !playLocationBlocked(state, seat, loc.id, defs, providers, effects),
      )
    : found;
  // 811.1.d.1 (.a: gear too): from face down, only that battlefield.
  const where = locateCard(state, cardId);
  const hiddenAt =
    where?.zone === "facedown"
      ? state.battlefields[where.battlefield]!.card
      : (pending?.payload.hiddenAt as CardInstanceId | undefined);
  if (hiddenAt !== undefined) {
    const there: Location = { kind: "battlefield", id: hiddenAt };
    const blocked =
      unitLike && playLocationBlocked(state, seat, hiddenAt, defs, providers, effects);
    return blocked ? [] : [there];
  }
  // Sem repetição (822.2), Base primeiro, battlefields na ordem do tabuleiro.
  const order = (loc: Location) =>
    loc.kind === "base" ? -1 : state.battlefields.findIndex((bf) => bf.card === loc.id);
  const unique: Location[] = [];
  for (const loc of allowed) if (!includesLocation(unique, loc)) unique.push(loc);
  return unique.sort((a, b) => order(a) - order(b));
}
