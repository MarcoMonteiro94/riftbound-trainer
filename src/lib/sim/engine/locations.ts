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
 * Fora daqui: jogar de outra zona (`fromZone`) e a `timing` de uma permissão.
 */

import { activeEffects, EFFECT_PROVIDERS } from "./dsl/passives";
import type { EffectProvider } from "./layers";
import { hasKeyword } from "./keywords";
import { isOpen, locationOf } from "./query";
import {
  opponentOf,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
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
): Location[] {
  if (definitionOf(state, defs, cardId)?.type !== "unit") return [];
  const found = battlefields(state, (index) =>
    state.battlefields[index]!.units.some((id) => state.cards[id]?.controller === seat),
  );
  // Sem battlefield elegível, não vale ler as keywords (o caminho comum).
  if (found.length === 0 || !hasKeyword(state, defs, cardId, "ambush", providers)) return [];
  return found;
}

/** As Locations que uma permissão (355.2.b) concede a `seat` para esta carta. */
function permittedLocations(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  effects: readonly ContinuousEffect[],
): Location[] {
  const result: Location[] = [];
  for (const effect of effects) {
    const { op } = effect;
    if (op.kind !== "permission" || op.toLocation === undefined) continue;
    if (effect.target !== cardId && effect.target !== seat) continue;
    // Jogar de outra zona é outra permissão (fora do escopo): só a mão.
    if (op.fromZone !== undefined && op.fromZone !== "hand") continue;
    if (op.types !== undefined && !op.types.includes(def.type)) continue;
    // 170.11.c: "an open battlefield" is read now, when the Location is chosen and again at step 5.
    // "An occupied enemy battlefield" is controlled by the opponent and has a unit there.
    const open = (id: CardInstanceId) => {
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
      return true;
    };
    if (op.toLocation === "base") result.push({ kind: "base", seat });
    else if (op.toLocation === "battlefield") {
      result.push(...battlefields(state, (index) => open(state.battlefields[index]!.card)));
    } else {
      const here = locationOf(state, effect.sourceId);
      if (here?.kind === "battlefield" && open(here.id)) result.push(here);
      else if (here?.kind === "base" && here.seat === seat) result.push(here);
    }
  }
  return result;
}

/**
 * 355.2: as Locations para onde `seat` pode jogar `cardId` agora, sem
 * repetição: a Base primeiro, depois os battlefields na ordem do tabuleiro.
 * Uma unidade: a Base, os battlefields que controla (355.2.a), os de Ambush
 * (822.1.b) e os das permissões (355.2.b). Um gear: a Base; com Deploy, todos
 * os battlefields e não a Base (830.1.b); as permissões somam. Um spell: nenhuma.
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
  // `effects`: os `activeEffects` já calculados (quem consulta várias cartas os reusa).
  effects ??= activeEffects(state, defs, providers);
  const found: Location[] = [];
  if (def.type === "unit") {
    found.push({ kind: "base", seat });
    found.push(...battlefields(state, (index) => state.battlefields[index]!.controller === seat));
    found.push(...ambushLocations(state, seat, cardId, defs, providers));
    found.push(...permittedLocations(state, seat, cardId, def, effects));
  } else {
    const deploy = hasKeyword(state, defs, cardId, "deploy", providers);
    if (deploy) found.push(...battlefields(state, () => true));
    else found.push({ kind: "base", seat });
    // 830.1.b: "Play this only to a battlefield", whatever else permits.
    const permitted = permittedLocations(state, seat, cardId, def, effects);
    found.push(...(deploy ? permitted.filter((loc) => loc.kind === "battlefield") : permitted));
  }
  // Sem repetição (822.2), Base primeiro, battlefields na ordem do tabuleiro.
  const order = (loc: Location) =>
    loc.kind === "base" ? -1 : state.battlefields.findIndex((bf) => bf.card === loc.id);
  const unique: Location[] = [];
  for (const loc of found) if (!includesLocation(unique, loc)) unique.push(loc);
  return unique.sort((a, b) => order(a) - order(b));
}
