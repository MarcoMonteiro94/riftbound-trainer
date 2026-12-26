/**
 * Posições do #1522, montadas no motor. Cada uma tem a linha certa e a errada,
 * jogadas no motor, e o objetivo que as separa. Onde a mão de um assento não é
 * conhecida, `variants` troca as cartas desconhecidas: a resposta só vale se for
 * a mesma em todas.
 */

import { botInput, botRng, heuristicBot, type Bot, type DeterminizePool } from "@/lib/sim/ai";
import {
  addBattlefieldToken,
  cardInstanceId,
  createGame,
  legalIntents,
  moveCard,
  SEATS,
  tokenDefinitionId,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  findTournamentDeck,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards/decks/tournament-decks";
import { withBuff } from "../scripts/lot-337/helpers";
import {
  becomeField,
  def,
  defsOf,
  field,
  makeGame,
  namedIn,
  placeAt,
  type Game,
} from "../scripts/lot-387/helpers";

const card = {
  settLegend: def("Sett - The Boss"),
  kingpin: def("Sett - Kingpin"),
  rookie: def("Pit Rookie"),
  fiora: def("Fiora - Victorious"),
  armory: def("Pillaged Armory"),
  mate: def("First Mate"),
  punch: def("Punch First"),
  runner: def("Ruin Runner"),
  captain: def("Trifarian Captain"),
  vi: def("Vi - Peacekeeper"),
  dragon: def("Elder Dragon"),
  glory: def("Call to Glory"),
  orderRune: def("Order Rune"),
  bodyRune: def("Body Rune"),
  chaosRune: def("Chaos Rune"),
  kennenLegend: def("Kennen - Heart of the Tempest"),
  keeper: def("Kennen - Keeper of Balance"),
  illaoi: def("Illaoi - Prophet of the Great Kraken"),
  tideturner: def("Tideturner"),
  switcheroo: def("Switcheroo"),
  merchant: def("Traveling Merchant"),
  harrowing: def("The Harrowing"),
  nashor: def("Baron Nashor"),
  dredger: def("Carrion Dredger"),
  minefield: def("Minefield"),
  monastery: def("Monastery of Hirana"),
  warrens: def("Zaun Warrens"),
  recital: def("Amateur Recital"),
  vexLegend: def("Vex - Gloomist"),
  paws: def("Steel Paws"),
  kharox: def("Kharox"),
  crab: def("Scuttle Crab"),
  discipline: def("Discipline"),
  stranger: def("Bedeviling Stranger"),
  calmRune: def("Calm Rune"),
  sergeant: def("Vanguard Sergeant"),
  fioraLegend: def("Fiora - Grand Duelist"),
  kayle: def("Kayle - Justified"),
  herald: def("Rift Herald"),
  mordekaiser: def("Mordekaiser - Dominating"),
} as const;

const DEFS = defsOf(...Object.values(card));
const TENTACLE = tokenDefinitionId("Tentacle");

const deck = (id: string, count: number) => Array.from({ length: count }, () => id);

interface Seats {
  readonly legend: string;
  readonly base?: readonly string[];
  readonly hand?: readonly string[];
  readonly champion?: string;
  readonly runes?: readonly string[];
  readonly spent?: readonly string[];
}

const seatOf = (seat: Seats) => ({
  legend: seat.legend,
  base: seat.base ?? [],
  hand: seat.hand ?? [],
  runes: seat.runes ?? [],
  exhaustedRunes: seat.spent ?? [],
  ...(seat.champion === undefined ? {} : { champion: seat.champion }),
  mainDeck: deck(card.dredger.id, 8),
  runeDeck: deck(card.orderRune.id, 3),
});

const board = (p1: Seats, p2: Seats, turn: number): Game =>
  makeGame({ turn, p1: seatOf(p1), p2: seatOf(p2) }, DEFS);

/** Os ids de `count` cópias de `defId` que estão na Base de `owner`. */
const fromBase = (game: Game, owner: Seat, defId: string, count = 1): CardInstanceId[] => {
  const ids = namedIn(game, owner, "base", defId).slice(0, count);
  if (ids.length !== count) throw new Error(`expected ${count} ${defId} in ${owner}'s Base`);
  return ids;
};

function makeToken(game: Game, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const id of ids) draft.cards[id]!.token = true;
  });
}

function gearAt(game: Game, owner: Seat, index: 0 | 1, count = 1) {
  const ids = fromBase(game, owner, card.armory.id, count);
  game.edit((draft) => {
    for (const id of ids) {
      moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "gear" });
    }
  });
}

/** Esconde a primeira cópia de `defId` da mão no campo, como num turno anterior. */
function hideAt(game: Game, owner: Seat, index: 0 | 1, defId: string) {
  const id = namedIn(game, owner, "hand", defId)[0]!;
  game.edit((draft) => {
    moveCard(draft, id, { zone: "facedown", battlefield: index }, { controller: owner });
    draft.battlefields[index]!.hiddenOnTurn = draft.turn.number - 1;
  });
}

function points(game: Game, p1: number, p2: number) {
  game.edit((draft) => {
    draft.players.p1.points = p1;
    draft.players.p2.points = p2;
  });
}

export interface PlannerPosition {
  readonly name: string;
  /** O que a posição mede. */
  readonly from: string;
  /** Quantas mãos desconhecidas diferentes a posição testa. */
  readonly variants: number;
  readonly setup: (variant: number) => Game;
  readonly right: (game: Game) => void;
  readonly wrong: (game: Game) => void;
  /** Verdadeiro quando o bot resolveu; `after` é o estado onde a jogada acabou. */
  readonly solved: (before: GameState, after: GameState) => boolean;
  /** O assento que o bot joga; padrão, p1. */
  readonly seat?: Seat;
  /** Quem joga o outro assento; padrão, a heurística. */
  readonly opponent?: Bot;
  /** Onde a jogada do bot acaba. */
  readonly done: (before: GameState, state: GameState) => boolean;
  /** Por que o planejador ainda não acerta esta posição; some quando acertar. */
  readonly pending?: string;
}

export function poolOf(game: Game): DeterminizePool {
  const seatPool = (owner: Seat) => {
    const owned = Object.values(game.state.cards).filter(
      (c) =>
        c.owner === owner &&
        !c.token &&
        !["legend", "battlefield"].includes(game.defs[c.defId]!.type),
    );
    const isRune = (defId: string) => game.defs[defId]?.type === "rune";
    return {
      mainDeck: owned.map((c) => c.defId).filter((id) => !isRune(id)),
      runeDeck: owned.map((c) => c.defId).filter(isRune),
    };
  };
  return { p1: seatPool("p1"), p2: seatPool("p2") };
}

/** Joga o assento da posição com `bot` e o outro com o adversário dela, até ela acabar. */
export function playPosition(position: PlannerPosition, game: Game, bot: Bot, seed: number) {
  const before = game.state;
  for (let step = 0; step < 100; step++) {
    const state = game.state;
    if (state.status.kind !== "playing" || position.done(before, state)) break;
    const legal = {
      p1: legalIntents(state, "p1", game.defs),
      p2: legalIntents(state, "p2", game.defs),
    };
    const who = SEATS.find((s) => legal[s].some((intent) => intent.type !== "concede"));
    if (!who) break;
    const input = botInput(state, who, game.defs, {
      rng: botRng(seed, who, state.seq),
      legal: legal[who],
    });
    const tested = who === (position.seat ?? "p1");
    game.apply((tested ? bot : (position.opponent ?? heuristicBot)).choose(input));
  }
  return { before, after: game.state };
}

const myTurnEnded = (_: GameState, state: GameState) => state.turn.turnPlayer !== "p1";

const moveTo = (game: Game, units: readonly CardInstanceId[], battlefield: CardInstanceId) =>
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...units],
    destination: { kind: "battlefield", id: battlefield },
  });

const moveHome = (game: Game, units: readonly CardInstanceId[]) =>
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...units],
    destination: { kind: "base", seat: "p1" },
  });

/** Responde o que estiver aberto com `pick` e passa até a mesa assentar. */
function settle(game: Game, pick?: (options: readonly unknown[]) => unknown) {
  for (let step = 0; step < 60; step++) {
    const state = game.state;
    if (state.status.kind !== "playing") return;
    const decision = state.pendingDecision;
    if (decision !== null && pick !== undefined && decision.seat === "p1") {
      const answer = pick((decision as { options?: readonly unknown[] }).options ?? []);
      if (answer !== undefined) {
        game.decide(answer);
        continue;
      }
    }
    if (decision === null && state.showdown === null && state.chain.items.length === 0) return;
    const legal = SEATS.flatMap((who) => legalIntents(state, who, game.defs));
    const next =
      legal.find((intent) => intent.type === "passPriority") ??
      legal.find((intent) => intent.type === "passFocus") ??
      legal.find((intent) => intent.type === "decide");
    if (!next) throw new Error("the board did not settle");
    game.apply(next);
  }
  throw new Error("the board did not settle");
}

/** Sett x Kennen: 7 pontos, o campo segurado já pontuou e o letal é conquistar os outros dois. */
function lethalBoard(variant: number): Game {
  const [mine, theirs] = [
    [[], [card.dredger.id, card.dredger.id]],
    [[card.dragon.id], [card.switcheroo.id, card.merchant.id]],
    [[card.captain.id], [card.tideturner.id, card.harrowing.id]],
    [[card.rookie.id], [card.keeper.id, card.dredger.id]],
  ][variant]!;
  const game = board(
    {
      legend: card.settLegend.id,
      base: [
        card.kingpin.id,
        card.rookie.id,
        card.rookie.id,
        card.fiora.id,
        card.fiora.id,
        card.armory.id,
        card.armory.id,
      ],
      hand: [card.mate.id, ...mine!],
      runes: [...deck(card.orderRune.id, 4), ...deck(card.bodyRune.id, 3)],
    },
    {
      legend: card.kennenLegend.id,
      base: [TENTACLE, card.nashor.id],
      hand: [card.tideturner.id, ...theirs!],
      spent: deck(card.chaosRune.id, 6),
    },
    13,
  );
  becomeField(game, 0, "Minefield", "p1");
  becomeField(game, 1, "Monastery of Hirana", "p2");
  const [kingpin] = fromBase(game, "p1", card.kingpin.id);
  const [rookie] = fromBase(game, "p1", card.rookie.id);
  withBuff(game, kingpin!);
  withBuff(game, rookie!);
  placeAt(game, 0, "p1", [kingpin!, rookie!]);
  gearAt(game, "p1", 0);
  gearAt(game, "p1", 1);
  const token = fromBase(game, "p2", TENTACLE);
  makeToken(game, token);
  placeAt(game, 1, "p2", token);
  hideAt(game, "p2", 1, card.tideturner.id);
  game.edit((draft) => {
    const pit = addBattlefieldToken(draft, "Baron Pit", "p2").card;
    const [nashor] = draft.players.p2.base.filter(
      (id) => draft.cards[id]!.defId === card.nashor.id,
    );
    draft.players.p2.base = draft.players.p2.base.filter((id) => id !== nashor);
    draft.battlefields[2]!.units.push(nashor!);
    draft.battlefields[2]!.controller = "p2";
    draft.cards[pit]!.controller = "p2";
    draft.scoredThisTurn.p1 = [draft.battlefields[0]!.card];
  });
  points(game, 7, 6);
  return game;
}

/** Joga a carta `defId` da mão de `owner` com o pagamento que o motor oferece. */
function playFromHand(game: Game, owner: Seat, defId: string, location?: "base" | CardInstanceId) {
  const id = namedIn(game, owner, "hand", defId)[0]!;
  const intent = legalIntents(game.state, owner, game.defs).find(
    (i) =>
      i.type === "playCard" &&
      i.cardId === id &&
      (location === undefined ||
        (location === "base"
          ? i.location?.kind === "base"
          : i.location?.kind === "battlefield" && i.location.id === location)),
  );
  if (intent === undefined) throw new Error(`cannot play ${defId}`);
  game.apply(intent);
}

const playCard = (game: Game, defId: string, location?: "base" | CardInstanceId) =>
  playFromHand(game, "p1", defId, location);

/** As peças do tabuleiro do letal, pelos ids. */
function lethalPieces(game: Game) {
  const at = (index: 0 | 1, defId: string) =>
    field(game, index).units.find((id) => game.state.cards[id]!.defId === defId)!;
  return {
    kingpin: at(0, card.kingpin.id),
    fieldRookie: at(0, card.rookie.id),
    baseRookie: namedIn(game, "p1", "base", card.rookie.id)[0]!,
    fioras: namedIn(game, "p1", "base", card.fiora.id),
    monastery: field(game, 1).card,
    pit: game.state.battlefields[2]!.card,
  };
}

/** p2 revela o Tideturner e traz o Baron para o combate. */
function swapIn(game: Game) {
  const tide = legalIntents(game.state, "p2", game.defs).find((i) => i.type === "playCard");
  if (tide === undefined) throw new Error("the facedown card cannot be played");
  game.apply(tide);
  for (let step = 0; step < 6 && game.state.pendingDecision !== null; step++) {
    const answers = legalIntents(game.state, "p2", game.defs).filter((i) => i.type === "decide");
    const swap = answers.find((i) => Array.isArray(i.answer) && i.answer.length === 1);
    game.apply(swap ?? answers[0]!);
  }
}

/**
 * Passa e responde até a mesa assentar, sem gastar buff no Monastery of Hirana:
 * o Pit Rookie do Minefield precisa dele para vencer o Tideturner.
 */
function settleKeepingBuffs(game: Game) {
  for (let step = 0; step < 60; step++) {
    const state = game.state;
    if (state.status.kind !== "playing") return;
    const decision = state.pendingDecision;
    if (decision === null && state.showdown === null && state.chain.items.length === 0) return;
    const legal = SEATS.flatMap((who) => legalIntents(state, who, game.defs));
    const answers = legal.filter((intent) => intent.type === "decide");
    const declined =
      decision?.kind === "yesNo" && decision.resume.continuation === "triggerCost"
        ? answers.find((intent) => intent.answer === false)
        : undefined;
    const next =
      declined ??
      legal.find((intent) => intent.type === "passPriority") ??
      legal.find((intent) => intent.type === "passFocus") ??
      answers[0];
    if (next === undefined) throw new Error("the board did not settle");
    game.apply(next);
  }
  throw new Error("the board did not settle");
}

/** O letal: forçar o Facedown com uma Fiora, preparar o Kingpin e atacar os dois campos. */
function lethalLine(game: Game) {
  const { kingpin, fieldRookie, baseRookie, fioras, monastery, pit } = lethalPieces(game);
  moveTo(game, [fioras[0]!], monastery);
  game.apply({ type: "passFocus", seat: "p1" });
  swapIn(game);
  settleKeepingBuffs(game);
  moveHome(game, [kingpin]);
  playCard(game, card.mate.id, "base");
  for (let step = 0; step < 10; step++) {
    if (game.state.pendingDecision !== null) game.decide([kingpin]);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else break;
  }
  moveTo(game, [kingpin, fioras[1]!, baseRookie], monastery);
  settleKeepingBuffs(game);
  moveTo(game, [fieldRookie], pit);
  settleKeepingBuffs(game);
}

/**
 * A melhor defesa de quem tem um Facedown de troca: revela assim que o motor
 * deixa e troca de lugar com a unidade escolhida (a heurística recusa a troca).
 */
const swappingDefender: Bot = {
  name: "swapping-defender",
  choose(input) {
    const facedown = new Set(input.view.battlefields.map((bf) => bf.facedown));
    const reveal = input.legal.find(
      (intent) => intent.type === "playCard" && facedown.has(cardInstanceId(intent.cardId)),
    );
    if (reveal !== undefined) return reveal;
    const swap = input.legal.find(
      (intent) =>
        intent.type === "decide" &&
        input.view.pendingDecision?.kind === "chooseObjects" &&
        Array.isArray(intent.answer) &&
        intent.answer.length === 1,
    );
    return swap ?? heuristicBot.choose(input);
  },
};

/** Kennen defende: o Sett ataca o Zaun Warrens e o p2 está com o Focus. */
function defenseBoard(variant: number): Game {
  const [hand, other] = [
    [[card.punch.id, card.captain.id, card.vi.id], [card.dredger.id]],
    [[], []],
    [[card.glory.id, card.punch.id], [card.merchant.id]],
    [[card.vi.id], [card.keeper.id, card.harrowing.id]],
  ][variant]!;
  const game = board(
    {
      legend: card.settLegend.id,
      base: [card.kingpin.id, card.runner.id, card.rookie.id],
      hand: hand!,
      runes: [...deck(card.bodyRune.id, 4), ...deck(card.orderRune.id, 4)],
    },
    {
      legend: card.kennenLegend.id,
      base: [card.illaoi.id, ...deck(TENTACLE, 7), card.merchant.id],
      hand: [card.tideturner.id, card.switcheroo.id, card.harrowing.id, ...other!],
      runes: deck(card.chaosRune.id, 2),
      spent: deck(card.chaosRune.id, 6),
    },
    11,
  );
  becomeField(game, 0, "Amateur Recital", "p1");
  becomeField(game, 1, "Zaun Warrens", "p2");
  const [rookie] = fromBase(game, "p1", card.rookie.id);
  placeAt(game, 0, "p1", [rookie!]);
  const tokens = fromBase(game, "p2", TENTACLE, 7);
  makeToken(game, tokens);
  const [illaoi] = fromBase(game, "p2", card.illaoi.id);
  placeAt(game, 1, "p2", [illaoi!]);
  hideAt(game, "p2", 1, card.tideturner.id);
  points(game, 5, 5);
  const attackers = [
    ...fromBase(game, "p1", card.kingpin.id),
    ...fromBase(game, "p1", card.runner.id),
  ];
  for (const id of attackers) withBuff(game, id);
  moveTo(game, attackers, field(game, 1).card);
  game.apply({ type: "passFocus", seat: "p1" });
  return game;
}

/** Tideturner do Facedown traz o Merchant, e o Switcheroo troca o Might dele com o do Kingpin. */
function defenseLine(game: Game) {
  const merchant = namedIn(game, "p2", "base", card.merchant.id)[0]!;
  const kingpin = field(game, 1).units.find(
    (id) => game.state.cards[id]!.defId === card.kingpin.id,
  )!;
  const hidden = field(game, 1).facedown;
  game.apply(
    legalIntents(game.state, "p2", game.defs).find(
      (i) => i.type === "playCard" && i.cardId === hidden,
    )!,
  );
  const switcheroo = namedIn(game, "p2", "hand", card.switcheroo.id)[0]!;
  const harrowing = namedIn(game, "p2", "hand", card.harrowing.id)[0]!;
  // O Merchant se move: descarta sem perder o Switcheroo (nem o Harrowing, se der).
  resolveChain(game, (options) => {
    if (!options.includes(switcheroo)) {
      return options.includes(merchant) ? [merchant] : undefined;
    }
    const spare = options.find((id) => id !== switcheroo && id !== harrowing);
    return [spare ?? harrowing];
  });
  // O Focus volta ao atacante depois do Tideturner; o Switcheroo entra quando ele passar.
  if (game.state.showdown?.focus === "p1") {
    const attacker = legalIntents(game.state, "p1", game.defs);
    game.apply(attacker.find((i) => i.type === "passFocus")!);
  }
  playFromHand(game, "p2", card.switcheroo.id);
  resolveChain(game, (options) => {
    if (options.includes(field(game, 1).card)) return [field(game, 1).card];
    return options.includes(merchant) ? [merchant, kingpin] : undefined;
  });
  settle(game);
}

/** Resolve a chain e as escolhas (`pick` devolve a resposta, ou nada para a primeira legal). */
function resolveChain(
  game: Game,
  pick: (options: readonly CardInstanceId[]) => readonly CardInstanceId[] | undefined,
) {
  for (let step = 0; step < 20; step++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      const answer =
        decision.kind === "chooseObjects"
          ? pick(decision.options as readonly CardInstanceId[])
          : undefined;
      if (answer !== undefined) game.decide(answer);
      else game.apply(legalIntents(game.state, decision.seat, game.defs).find(isDecide)!);
    } else if (game.state.chain.items.length > 0) game.passBoth();
    else return;
  }
  throw new Error("the chain did not resolve");
}

const isDecide = (intent: IntentInput) => intent.type === "decide";

/** Zaun Warrens: o Sett ataca com o Kennen sem runas prontas. */
function spendAllBoard(variant: number): Game {
  const third = [card.mate.id, card.captain.id, card.punch.id, card.kingpin.id][variant]!;
  const game = board(
    {
      legend: card.settLegend.id,
      champion: card.kingpin.id,
      base: [card.fiora.id],
      hand: [card.armory.id, card.runner.id, card.rookie.id, card.vi.id, third],
      runes: [...deck(card.bodyRune.id, 4), ...deck(card.orderRune.id, 3)],
    },
    {
      legend: card.kennenLegend.id,
      base: [card.keeper.id, card.illaoi.id, TENTACLE],
      hand: [card.switcheroo.id, card.harrowing.id],
      spent: deck(card.chaosRune.id, 6),
    },
    6,
  );
  becomeField(game, 0, "Zaun Warrens", "p2");
  becomeField(game, 1, "Amateur Recital");
  makeToken(game, fromBase(game, "p2", TENTACLE));
  const [keeper] = fromBase(game, "p2", card.keeper.id);
  placeAt(game, 0, "p2", [keeper!]);
  game.edit((draft) => {
    for (const id of draft.players.p2.base) draft.cards[id]!.exhausted = true;
    draft.cards[keeper!]!.exhausted = true;
  });
  points(game, 1, 2);
  return game;
}

/** Armory no Zaun Warrens (buff na Fiora), Ruin Runner na Base e a Fiora ataca. */
function spendAllLine(game: Game) {
  const [fiora] = namedIn(game, "p1", "base", card.fiora.id);
  playCard(game, card.armory.id, field(game, 0).card);
  resolveChain(game, (options) => (options.includes(fiora!) ? [fiora!] : undefined));
  playCard(game, card.runner.id, "base");
  moveTo(game, [fiora!], field(game, 0).card);
  settle(game, () => undefined);
  game.apply({ type: "endTurn", seat: "p1" });
}

/** Runas prontas de p1 quando o turno dele acabou (o Awaken do p2 não as toca). */
const readyRunes = (state: GameState) =>
  state.players.p1.base.filter((id) => {
    const defId = state.cards[id]!.defId;
    return DEFS[defId]?.type === "rune" && !state.cards[id]!.exhausted;
  }).length;

/** Vex: só o [Empower] do Steel Paws (0 → 7) toma o campo defendido neste turno. */
function empowerPawsBoard(variant: number): Game {
  const other = [card.discipline.id, card.crab.id, card.stranger.id, card.kharox.id][variant]!;
  const game = board(
    {
      legend: card.vexLegend.id,
      base: [card.paws.id, card.crab.id],
      hand: [card.crab.id, card.stranger.id, other],
      runes: [...deck(card.chaosRune.id, 4), ...deck(card.calmRune.id, 3)],
    },
    {
      legend: card.settLegend.id,
      base: [card.sergeant.id],
      spent: deck(card.orderRune.id, 6),
    },
    9,
  );
  becomeField(game, 0, "Zaun Warrens", "p2");
  becomeField(game, 1, "Amateur Recital", "p1");
  const [sergeant] = fromBase(game, "p2", card.sergeant.id);
  placeAt(game, 0, "p2", [sergeant!]);
  placeAt(game, 1, "p1", fromBase(game, "p1", card.crab.id));
  return game;
}

/** O [Empower] do Kharox queima 3 do oponente e joga uma unidade do trash dele. */
function empowerKharoxBoard(variant: number): Game {
  const other = [card.discipline.id, card.crab.id, card.stranger.id, card.paws.id][variant]!;
  const game = board(
    {
      legend: card.vexLegend.id,
      base: [card.kharox.id],
      hand: [card.crab.id, card.stranger.id, other],
      runes: [...deck(card.chaosRune.id, 5), ...deck(card.calmRune.id, 3)],
    },
    { legend: card.settLegend.id, base: [card.runner.id], spent: deck(card.orderRune.id, 6) },
    11,
  );
  becomeField(game, 0, "Zaun Warrens");
  becomeField(game, 1, "Amateur Recital");
  game.edit((draft) => {
    const [runner] = draft.players.p2.base.filter(
      (id) => draft.cards[id]!.defId === card.runner.id,
    );
    moveCard(draft, runner!, { zone: "trash", seat: "p2" });
  });
  return game;
}

function empower(game: Game, defId: string) {
  const [id] = namedIn(game, "p1", "base", defId);
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (i) => i.type === "activateAbility" && i.sourceId === id,
  );
  if (intent === undefined) throw new Error(`cannot empower ${defId}`);
  game.apply(intent);
}

const holdsEnemyUnit = (state: GameState) =>
  [...state.players.p1.base, ...state.battlefields.flatMap((bf) => bf.units)].some(
    (id) => state.cards[id]!.owner === "p2" && state.cards[id]!.controller === "p1",
  );

const fioraDeck = findTournamentDeck("fiora-grand-duelist")!;

/** Mãos iniciais do motor com duas cartas de custo 7+ e nenhuma unidade barata. */
function fioraOpening(variant: number): Game {
  const seed = [9, 79, 84, 87][variant]!;
  const config = tournamentDeckConfig(fioraDeck);
  const game = makeGame({}, tournamentDeckDefinitions(fioraDeck));
  const opening = createGame(
    { seed, mode: "duel", players: { p1: config, p2: config } },
    game.defs,
  );
  game.edit(() => opening as never);
  return game;
}

const costOf = (state: GameState, id: CardInstanceId) =>
  tournamentDeckDefinitions(fioraDeck)[state.cards[id]!.defId]!.energyCost;

/** Devolve as duas cartas de `pick` e espera o mulligan do outro assento. */
function mulligan(game: Game, pick: (hand: readonly CardInstanceId[]) => CardInstanceId[]) {
  game.apply({ type: "mulligan", seat: "p1", cardIds: pick(game.state.players.p1.hand) });
  game.apply({ type: "mulligan", seat: "p2", cardIds: [] });
}

/** Kennen segura o Zaun Warrens só com a troca do Tideturner: o p2 é o assento testado. */
function swapBoard(variant: number): Game {
  const [mine, theirs] = [
    [[], [card.dredger.id]],
    [[card.punch.id], []],
    [[card.rookie.id], [card.harrowing.id]],
    [[card.captain.id], [card.merchant.id, card.dredger.id]],
  ][variant]!;
  const game = board(
    { legend: card.settLegend.id, base: [card.kingpin.id], hand: mine! },
    {
      legend: card.kennenLegend.id,
      base: [card.illaoi.id, TENTACLE],
      hand: [card.tideturner.id, ...theirs!],
      spent: deck(card.chaosRune.id, 6),
    },
    9,
  );
  becomeField(game, 0, "Amateur Recital");
  becomeField(game, 1, "Zaun Warrens", "p2");
  const token = fromBase(game, "p2", TENTACLE);
  makeToken(game, token);
  placeAt(game, 1, "p2", token);
  hideAt(game, "p2", 1, card.tideturner.id);
  points(game, 4, 4);
  moveTo(game, fromBase(game, "p1", card.kingpin.id), field(game, 1).card);
  game.apply({ type: "passFocus", seat: "p1" });
  return game;
}

/** Revela o Tideturner e traz a Illaoi para o combate. */
function swapLine(game: Game) {
  const illaoi = namedIn(game, "p2", "base", card.illaoi.id)[0]!;
  const hidden = field(game, 1).facedown;
  game.apply(
    legalIntents(game.state, "p2", game.defs).find(
      (i) => i.type === "playCard" && i.cardId === hidden,
    )!,
  );
  resolveChain(game, (options) => (options.includes(illaoi) ? [illaoi] : undefined));
  settle(game);
}

/** Fiora: 3 runas, nada na mão que elas paguem e o Kayle a um [Empower] de ficar Mighty. */
function empowerKayleBoard(variant: number): Game {
  const hand = [
    [card.herald.id],
    [card.dragon.id],
    [card.mordekaiser.id],
    [card.herald.id, card.dragon.id],
  ][variant]!;
  const game = board(
    {
      legend: card.fioraLegend.id,
      base: [card.kayle.id, card.rookie.id, card.captain.id],
      hand,
      runes: deck(card.orderRune.id, 3),
    },
    { legend: card.settLegend.id, base: [card.sergeant.id], spent: deck(card.orderRune.id, 6) },
    9,
  );
  becomeField(game, 0, "Zaun Warrens", "p2");
  becomeField(game, 1, "Amateur Recital");
  placeAt(game, 0, "p2", fromBase(game, "p2", card.sergeant.id));
  return game;
}

const runesOf = (state: GameState) =>
  state.players.p1.base.filter((id) => DEFS[state.cards[id]!.defId]?.type === "rune").length;
const empoweredKayle = (state: GameState) =>
  Object.values(state.cards).some(
    (c) => c.defId === card.kayle.id && (c as { empowered?: unknown }).empowered,
  );

export const POSITIONS_1522: readonly PlannerPosition[] = [
  {
    name: "finds the lethal by conquering the two battlefields in order",
    from: "Sett against Kennen at 7 points with the held battlefield already scored",
    variants: 4,
    setup: lethalBoard,
    opponent: swappingDefender,
    right: lethalLine,
    wrong: (game) => {
      const { fieldRookie, pit } = lethalPieces(game);
      moveTo(game, [fieldRookie], pit);
      settleKeepingBuffs(game);
      game.apply({ type: "endTurn", seat: "p1" });
    },
    solved: (_, after) => after.status.kind === "finished" && after.status.winner === "p1",
    done: myTurnEnded,
    pending: "commits First Mate and a grouped attack before drawing the facedown card out",
  },
  {
    name: "keeps the battlefield with Tideturner and Switcheroo",
    from: "Kennen defending against a buffed Sett attack with two cards to combine",
    variants: 4,
    seat: "p2",
    setup: defenseBoard,
    right: defenseLine,
    wrong: (game) => settle(game),
    solved: (_, after) => after.battlefields[1]!.controller === "p2",
    done: (_, state) =>
      state.showdown === null && state.chain.items.length === 0 && state.pendingDecision === null,
  },
  {
    name: "spends every rune when the opponent has none ready, and conquers",
    from: "Sett against Kennen with no ready runes on the other side",
    variants: 4,
    setup: spendAllBoard,
    right: spendAllLine,
    wrong: (game) => {
      const [fiora] = namedIn(game, "p1", "base", card.fiora.id);
      moveTo(game, [fiora!], field(game, 0).card);
      settle(game, () => undefined);
      game.apply({ type: "endTurn", seat: "p1" });
    },
    solved: (before, after) =>
      after.players.p1.points > before.players.p1.points && readyRunes(after) === 0,
    done: myTurnEnded,
  },
  {
    name: "activates Steel Paws' [Empower] to take the defended battlefield",
    from: "Vex never activated [Empower] in the measured games",
    variants: 4,
    setup: empowerPawsBoard,
    right: (game) => {
      const [paws] = namedIn(game, "p1", "base", card.paws.id);
      empower(game, card.paws.id);
      settle(game);
      moveTo(game, [paws!], field(game, 0).card);
      settle(game);
      game.apply({ type: "endTurn", seat: "p1" });
    },
    wrong: (game) => {
      const [paws] = namedIn(game, "p1", "base", card.paws.id);
      moveTo(game, [paws!], field(game, 0).card);
      settle(game);
      game.apply({ type: "endTurn", seat: "p1" });
    },
    solved: (before, after) => after.players.p1.points > before.players.p1.points,
    done: myTurnEnded,
    pending: "keyword [Empower] ranks below endTurn in the heuristic, so it is not a candidate",
  },
  {
    name: "activates Kharox's [Empower] to play a unit from the opponent's trash",
    from: "Vex never activated [Empower] in the measured games",
    variants: 4,
    setup: empowerKharoxBoard,
    right: (game) => {
      empower(game, card.kharox.id);
      settle(game, (options) => (options.length === 0 ? true : undefined));
      game.apply({ type: "endTurn", seat: "p1" });
    },
    wrong: (game) => game.apply({ type: "endTurn", seat: "p1" }),
    solved: (_, after) => holdsEnemyUnit(after),
    done: myTurnEnded,
    pending: "keyword [Empower] ranks below endTurn in the heuristic, so it is not a candidate",
  },
  {
    name: "sends the two expensive cards back in the opening hand",
    from: "Fiora kept a 5+ cost card with no cheap unit in a quarter of its openings",
    variants: 4,
    setup: fioraOpening,
    right: (game) =>
      mulligan(game, (hand) =>
        [...hand].sort((a, b) => costOf(game.state, b) - costOf(game.state, a)).slice(0, 2),
      ),
    wrong: (game) =>
      mulligan(game, (hand) =>
        [...hand].sort((a, b) => costOf(game.state, a) - costOf(game.state, b)).slice(0, 2),
      ),
    solved: (before, after) =>
      before.players.p1.hand
        .filter((id) => costOf(before, id) >= 7)
        .every((id) => !after.players.p1.hand.includes(id)),
    done: (_, state) => !state.turn.mulliganPending.p1 && !state.turn.mulliganPending.p2,
    pending: "the heuristic mulligan values every card that is not a cheap unit the same",
  },
  {
    name: "swaps the big unit into the fight with the facedown Tideturner",
    from: "Kennen took the Tideturner swap once in 111 offers",
    variants: 4,
    seat: "p2",
    setup: swapBoard,
    right: swapLine,
    wrong: (game) => settle(game),
    solved: (_, after) => after.battlefields[1]!.controller === "p2",
    done: (_, state) =>
      state.showdown === null && state.chain.items.length === 0 && state.pendingDecision === null,
    pending: "pending decisions go to the heuristic, which declines the swap",
  },
  {
    name: "activates Kayle's [Empower] to channel with Grand Duelist",
    from: "Fiora left Kayle's [Empower] unused on most turns where it was legal",
    variants: 4,
    setup: empowerKayleBoard,
    right: (game) => {
      empower(game, card.kayle.id);
      settle(game, (options) => (options.length === 2 && options[0] === true ? true : undefined));
      game.apply({ type: "endTurn", seat: "p1" });
    },
    wrong: (game) => game.apply({ type: "endTurn", seat: "p1" }),
    solved: (before, after) => empoweredKayle(after) && runesOf(after) > runesOf(before),
    done: myTurnEnded,
    pending: "keyword [Empower] ranks below endTurn in the heuristic, so it is not a candidate",
  },
];
