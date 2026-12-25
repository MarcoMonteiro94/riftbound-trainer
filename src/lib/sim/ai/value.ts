/**
 * Avaliação de posição aprendida por auto-jogo (#1499): traços que o assento vê
 * (tabuleiro, placar, a própria mão e só as contagens do oponente) e um modelo
 * pequeno que estima a chance de vencer. Os pesos vêm de `value-weights.ts`,
 * treinados em partidas de bot contra bot (`tools/ai-value.ts`).
 *
 * Puro: não lê a mão, o deck nem o Facedown do oponente, só quantos há.
 */
import {
  canonicalPayment,
  getMight,
  opponentOf,
  timingOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";

/** Um lado da mesa como qualquer jogador a vê. */
interface Side {
  readonly points: number;
  readonly fields: number;
  readonly fieldMight: number;
  readonly readyMight: number;
  readonly spentMight: number;
  readonly units: number;
  readonly hand: number;
  readonly runes: number;
  readonly readyRunes: number;
  /** Gear solto e Equipment anexado valem coisas diferentes (#822). */
  readonly gear: number;
  readonly attached: number;
  readonly champion: number;
  readonly facedown: number;
  /** Might por battlefield, na ordem do estado. */
  readonly at: readonly number[];
  /** Might pronta que pode ir a um battlefield neste momento (Base). */
  readonly reach: number;
}

function sideOf(state: GameState, seat: Seat, defs: CardDefinitionMap, rules: EngineRules): Side {
  const player = state.players[seat];
  const mightOf = (id: CardInstanceId): number =>
    Math.max(0, getMight(state, defs, id, rules.effectProviders) - (state.cards[id]!.damage ?? 0));
  let fields = 0;
  let fieldMight = 0;
  let readyMight = 0;
  let spentMight = 0;
  let units = 0;
  let runes = 0;
  let readyRunes = 0;
  let gear = 0;
  let attached = 0;
  let facedown = 0;
  const countGear = (card: GameState["cards"][CardInstanceId]) => {
    if (card.attachedTo === undefined) gear += 1;
    else attached += 1;
  };
  for (const id of player.base) {
    const card = state.cards[id];
    if (!card || card.controller !== seat) continue;
    const type = card.token === true ? (defs[card.defId]?.type ?? "unit") : defs[card.defId]?.type;
    if (type === "rune") {
      runes += 1;
      if (!card.exhausted) readyRunes += 1;
    } else if (type === "gear") countGear(card);
    else if (type === "unit") {
      units += 1;
      if (card.exhausted) spentMight += mightOf(id);
      else readyMight += mightOf(id);
    }
  }
  const at = state.battlefields.map((field) => {
    if (field.controller === seat) fields += 1;
    let might = 0;
    for (const id of field.units) {
      const card = state.cards[id];
      if (!card || card.controller !== seat) continue;
      units += 1;
      might += card.stunned ? 0 : mightOf(id);
    }
    for (const id of field.gear) {
      const card = state.cards[id];
      if (card && card.controller === seat) countGear(card);
    }
    const hidden = [field.facedown, ...(field.facedownExtra ?? [])];
    for (const id of hidden) if (id !== null && state.cards[id]?.controller === seat) facedown += 1;
    fieldMight += might;
    return might;
  });
  return {
    points: state.players[seat].points,
    fields,
    fieldMight,
    readyMight,
    spentMight,
    units,
    hand: player.hand.length,
    runes,
    readyRunes,
    gear,
    attached,
    champion: player.championZone.length,
    facedown,
    at,
    reach: readyMight,
  };
}

/** Battlefields que `mover` pode tomar e os que `holder` segura contra o alcance dele. */
function contest(state: GameState, holderSeat: Seat, holder: Side, mover: Side) {
  let takeable = 0;
  let secure = 0;
  state.battlefields.forEach((field, index) => {
    if (field.controller === holderSeat) {
      if (holder.at[index]! >= mover.reach) secure += 1;
    } else if (mover.reach > holder.at[index]!) takeable += 1;
  });
  return { takeable, secure };
}

export const VALUE_FEATURES = [
  "points",
  "foePoints",
  "pointsSq",
  "foePointsSq",
  "matchPoint",
  "foeMatchPoint",
  "fields",
  "foeFields",
  "allFields",
  "foeAllFields",
  "fieldMight",
  "foeFieldMight",
  "readyMight",
  "foeReadyMight",
  "spentMight",
  "foeSpentMight",
  "units",
  "foeUnits",
  "hand",
  "foeHand",
  "playable",
  "runes",
  "foeRunes",
  "readyRunes",
  "foeReadyRunes",
  "gear",
  "foeGear",
  "attached",
  "foeAttached",
  "champion",
  "foeChampion",
  "facedown",
  "foeFacedown",
  "myTurn",
  "canTake",
  "foeCanTake",
  "secure",
  "foeSecure",
  "holdsNext",
  "foeHoldsNext",
  "winsByHold",
  "foeWinsByHold",
  "turn",
  "idleEquip",
  "reserve",
] as const;

/** Traços da posição para `seat`, na ordem de `VALUE_FEATURES`, em escala ~0..2. */
export function valueFeatures(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number[] {
  const foe = opponentOf(seat);
  const me = sideOf(state, seat, defs, rules);
  const them = sideOf(state, foe, defs, rules);
  const goal = state.victoryScore;
  const myTurn = state.turn.turnPlayer === seat;
  const fieldCount = state.battlefields.length;
  const mine = contest(state, foe, them, me);
  const theirs = contest(state, seat, me, them);
  let playable = 0;
  // Equipment da própria mão que as runas prontas e o pool ainda pagam na minha vez.
  let idleEquip = 0;
  // Reactions da própria mão que as runas prontas ainda pagam: dá para responder.
  let reserve = 0;
  const energy = me.readyRunes + (state.runePools[seat]?.energy ?? 0);
  for (const id of state.players[seat].hand) {
    const def = defs[state.cards[id]?.defId ?? ""];
    if (def === undefined) continue;
    if (def.energyCost <= me.runes + 2) playable += 1;
    const equip = def.keywords?.some((keyword) => keyword.id === "equip") === true;
    if (myTurn && equip && def.energyCost <= energy) idleEquip += 1;
    if (
      timingOf(state, defs, id) === "reaction" &&
      canonicalPayment(
        state,
        seat,
        { energy: def.energyCost, power: def.powerCost },
        defs,
        def.domains,
      ) !== null
    ) {
      reserve += 1;
    }
  }
  // Quem não está na vez pontua os campos que segura no próximo Beginning (Hold).
  const holdsNext = !myTurn ? me.fields : 0;
  const foeHoldsNext = myTurn ? them.fields : 0;
  return [
    me.points / goal,
    them.points / goal,
    (me.points / goal) ** 2,
    (them.points / goal) ** 2,
    me.points >= goal - 1 ? 1 : 0,
    them.points >= goal - 1 ? 1 : 0,
    me.fields,
    them.fields,
    me.fields === fieldCount ? 1 : 0,
    them.fields === fieldCount ? 1 : 0,
    me.fieldMight / 10,
    them.fieldMight / 10,
    me.readyMight / 10,
    them.readyMight / 10,
    me.spentMight / 10,
    them.spentMight / 10,
    me.units / 4,
    them.units / 4,
    me.hand / 5,
    them.hand / 5,
    playable / 5,
    me.runes / 10,
    them.runes / 10,
    me.readyRunes / 10,
    them.readyRunes / 10,
    me.gear / 3,
    them.gear / 3,
    me.attached / 3,
    them.attached / 3,
    me.champion,
    them.champion,
    me.facedown,
    them.facedown,
    myTurn ? 1 : 0,
    myTurn ? mine.takeable : 0,
    myTurn ? 0 : theirs.takeable,
    theirs.secure,
    mine.secure,
    holdsNext,
    foeHoldsNext,
    holdsNext > 0 && me.points + holdsNext >= goal ? 1 : 0,
    foeHoldsNext > 0 && them.points + foeHoldsNext >= goal ? 1 : 0,
    // Sem o turno, "mais runas" se confunde com "partida adiantada".
    state.turn.number / 20,
    idleEquip / 3,
    Math.min(reserve, 2) / 2,
  ];
}

/**
 * Perceptron de uma camada escondida (ReLU); sem camada escondida é a regressão
 * logística. A saída é o logit da vitória.
 */
export interface ValueModel {
  /** Pesos da camada escondida: uma linha (traços + viés) por neurônio. */
  readonly hidden: readonly (readonly number[])[];
  /** Pesos da saída sobre os traços (parte linear), mais o viés no fim. */
  readonly linear: readonly number[];
  /** Pesos da saída sobre os neurônios. */
  readonly output: readonly number[];
}

export function valueLogit(features: readonly number[], model: ValueModel): number {
  const size = features.length;
  let logit = model.linear[size]!;
  for (let i = 0; i < size; i++) logit += model.linear[i]! * features[i]!;
  for (let unit = 0; unit < model.hidden.length; unit++) {
    const weights = model.hidden[unit]!;
    let sum = weights[size]!;
    for (let i = 0; i < size; i++) sum += weights[i]! * features[i]!;
    if (sum > 0) logit += model.output[unit]! * sum;
  }
  return logit;
}
