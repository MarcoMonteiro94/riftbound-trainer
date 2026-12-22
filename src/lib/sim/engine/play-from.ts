/**
 * Jogar uma carta de outra zona que não a mão ou a Champion Zone (420.1.a): do
 * Trash ou da Banishment, por um custo alternativo.
 *
 * - 829 Flow: "You may play this from your trash for its flow cost. Then banish
 *   it" (829.1.b). A carta é um spell do Trash do jogador; o custo base passa a
 *   ser o do Flow (356.1.a, "for [Cost]") e o item da chain leva
 *   `playedVia: "flow"`. Banir ao sair da chain é do resolver (`chainExitZone`,
 *   `chain.ts`); jogar pelo Flow não muda o timing (829.1.b.2).
 * - 366.1, 355.2.b: uma `permission` com `fromZone` (de uma passiva da própria
 *   carta fora do board, como a do Undying Legion, ou de um efeito sobre a carta
 *   ou o jogador) deixa jogá-la daquela zona. O "for [X]" da passiva é um
 *   `modifyCost.replaceBase` que só vale nessa jogada (`worksHere` em
 *   `dsl/passives.ts`, que lê `payload.from` do item enquanto ele é Pending).
 *   O item leva `playedVia: "permission"`; o spell vai para o Trash.
 *
 * Só o Trash e a Banishment do próprio jogador, a zona nomeada pela permissão.
 * Se uma carta tem Flow e também uma permissão para o Trash, vale o Flow (o
 * custo e o destino da própria carta); o motor ainda não deixa escolher entre os
 * dois. `permission.toLocation` e `timing` de uma permissão com `fromZone` ainda
 * não são lidos (a Location é a padrão do jogador).
 */

import { activeEffects, EFFECT_PROVIDERS } from "./dsl/passives";
import { PERMISSION_EFFECTS } from "./effect-filters";
import { InternalEngineError } from "./errors";
import { isDynamicAmount } from "./dsl/amount";
import { isPrintedCostValue } from "./dsl/keyword";
import { costOfCard } from "./card-cost";
import { keywordsOf } from "./keywords";
import type { EffectProvider } from "./layers";
import {
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ContinuousEffect,
  type Cost,
  type GameState,
  type PlayedVia,
  type Seat,
} from "./types";
import { locateCard } from "./zones";

/** As zonas, além da mão e da Champion Zone, de onde uma carta pode ser jogada. */
export type PlayFromZone = "trash" | "banishment";

/** De onde e como `seat` joga a carta; o custo base só muda no Flow. */
export interface PlaySource {
  readonly zone: PlayFromZone;
  readonly via: PlayedVia;
  /** O custo base no lugar do impresso (356.1.a): o do Flow. */
  readonly baseCost?: Cost;
}

/** Whether `zone` is one a card can be played from besides the hand (`PlayFromZone`). */
export function isPlayFromZone(zone: string): zone is PlayFromZone {
  return zone === "trash" || zone === "banishment";
}

/** O custo do [Flow] de `cardId`: a primeira instância, impressa ou concedida (829.1.a). */
function flowCostOf(
  state: GameState,
  defs: CardDefinitionMap,
  cardId: CardInstanceId,
  providers: readonly EffectProvider[],
): Cost | undefined {
  const flow = keywordsOf(state, defs, cardId, providers).find((keyword) => keyword.id === "flow");
  if (flow === undefined) return undefined;
  const { value } = flow;
  if (isPrintedCostValue(value)) return costOfCard(cardId, state, defs);
  if (typeof value !== "object" || isDynamicAmount(value)) {
    throw new InternalEngineError(`[Flow] of ${cardId} needs a cost`);
  }
  const { energy, power, ...rest } = value;
  if (Object.values(rest).some((part) => part !== undefined)) {
    throw new InternalEngineError(`[Flow] of ${cardId} takes a cost of Energy and Power only`);
  }
  return { energy: Math.max(0, energy ?? 0), power: [...(power ?? [])] };
}

/**
 * How `seat` would play `cardId` from where it is now, when it is in their
 * Trash or Banishment and Flow or a permission allows it (420.1.a); null
 * otherwise. Pure: reads the state before the card moves to the chain.
 */
export function playSourceOf(
  state: GameState,
  seat: Seat,
  cardId: CardInstanceId,
  def: CardDefinition,
  defs: CardDefinitionMap,
  providers: readonly EffectProvider[] = EFFECT_PROVIDERS,
  effects?: readonly ContinuousEffect[],
): PlaySource | null {
  const where = locateCard(state, cardId);
  if (where === null || !("seat" in where) || where.seat !== seat) return null;
  if (!isPlayFromZone(where.zone)) return null;
  if (def.type !== "unit" && def.type !== "gear" && def.type !== "spell") return null;
  const { zone } = where;

  // 829.1.b: only a spell, only from the Trash.
  if (zone === "trash" && def.type === "spell") {
    const baseCost = flowCostOf(state, defs, cardId, providers);
    if (baseCost !== undefined) return { zone, via: "flow", baseCost };
  }

  // #412: a permission its own effect granted while it was on the Chain, kept
  // by the new object it becomes in that zone (Death from Below).
  const own = state.cards[cardId]?.grantedPlayFrom;
  if (own !== undefined && own.zone === zone) {
    return {
      zone,
      via: "permission",
      ...(own.baseCost === undefined
        ? {}
        : { baseCost: { energy: own.baseCost.energy, power: [...own.baseCost.power] } }),
    };
  }

  const granted = (effects ?? activeEffects(state, defs, providers, PERMISSION_EFFECTS)).some(
    ({ op, target }) =>
      op.kind === "permission" &&
      op.fromZone === zone &&
      (target === cardId || target === seat) &&
      (op.types === undefined || op.types.includes(def.type)),
  );
  return granted ? { zone, via: "permission" } : null;
}
