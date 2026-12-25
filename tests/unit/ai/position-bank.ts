/**
 * Banco de posições (#1499): tabuleiros montados no engine com uma resposta certa.
 * Cada posição traz a linha certa e a errada, jogadas no engine, e o objetivo que
 * as separa; o bot é julgado só pelo objetivo, depois do turno inteiro dele.
 */

import {
  botInput,
  botRng,
  heuristicBot,
  type Bot,
  type DeterminizePool,
  type TurnPlanner,
} from "@/lib/sim/ai";
import {
  legalIntents,
  SEATS,
  type CardInstanceId,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { setPool } from "../scripts/lot-337/helpers";
import { def, defsOf, field, makeGame, placeAt, rune, type Game } from "../scripts/lot-387/helpers";

const skulker = def("Shipyard Skulker");
const sergeant = def("Vanguard Sergeant");
const punch = def("Punch First");

const deck = (id: string, count: number) => Array.from({ length: count }, () => id);
const seat = {
  mainDeck: deck(skulker.id, 6),
  runeDeck: deck(rune.id, 6),
};

/** Com as definições dos battlefields, que `makeGame` acrescenta. */
export const POSITION_DEFS = makeGame(
  { p1: seat, p2: seat },
  defsOf(skulker, sergeant, punch, rune),
).defs;

/** A lista de cada deck é o que o tabuleiro tem: a determinização conta carta a carta. */
export function poolOf(game: Game): DeterminizePool {
  const seatPool = (owner: Seat) => {
    const owned = Object.values(game.state.cards).filter(
      (card) => card.owner === owner && !game.state.battlefields.some((bf) => bf.card === card.id),
    );
    const isRune = (defId: string) => defId === rune.id;
    return {
      mainDeck: owned.map((card) => card.defId).filter((id) => !isRune(id)),
      runeDeck: owned.map((card) => card.defId).filter(isRune),
    };
  };
  return { p1: seatPool("p1"), p2: seatPool("p2") };
}

export interface Position {
  readonly name: string;
  /** A jogada estranha das partidas que a posição reproduz. */
  readonly from: string;
  readonly setup: () => Game;
  readonly right: (game: Game) => void;
  readonly wrong: (game: Game) => void;
  /** Verdadeiro quando o turno jogado foi o certo; `after` já é o turno do oponente. */
  readonly solved: (before: GameState, after: GameState) => boolean;
}

export const board = (p1: { base?: string[]; hand?: string[] }, p2: { base?: string[] } = {}) =>
  makeGame(
    { p1: { ...seat, ...p1 }, p2: { ...seat, ...p2 } },
    defsOf(skulker, sergeant, punch, rune),
  );

const mine = (game: Game): CardInstanceId[] =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId === skulker.id);

const move = (game: Game, unitIds: readonly CardInstanceId[]) =>
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...unitIds],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });

/** Passa Focus e Priority, com a distribuição de dano do engine, até a mesa abrir. */
export function settleBoard(game: Game): void {
  for (let step = 0; step < 40; step++) {
    const state = game.state;
    if (state.showdown === null && state.chain.items.length === 0 && !state.pendingDecision) return;
    const legal = SEATS.flatMap((who) => legalIntents(state, who, game.defs));
    const next =
      legal.find((intent) => intent.type === "passFocus") ??
      legal.find((intent) => intent.type === "passPriority") ??
      legal.find((intent) => intent.type === "decide");
    if (!next) throw new Error("the board did not settle");
    game.apply(next);
  }
  throw new Error("the board did not settle");
}

/** Joga o Punch First em `target` e resolve a chain. */
function buff(game: Game, target: CardInstanceId) {
  game.play(punch.id, { seat: "p1" });
  for (let step = 0; step < 10; step++) {
    if (game.state.pendingDecision !== null) game.decide([target]);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else return;
  }
  throw new Error("the buff did not resolve");
}

export const endTurn = (game: Game) => {
  settleBoard(game);
  game.apply({ type: "endTurn", seat: "p1" });
};

const conquered = (before: GameState, after: GameState) =>
  after.players.p1.points > before.players.p1.points;

/** p2 segura o primeiro campo com um Sergeant (4 de Might). */
function defended(p1: { base?: string[]; hand?: string[] }): Game {
  const game = board(p1, { base: [sergeant.id] });
  placeAt(game, 0, "p2", [game.state.players.p2.base[0]!]);
  return game;
}

export const POSITIONS: readonly Position[] = [
  {
    name: "takes the open battlefield with the idle unit",
    from: "units parked in the Base",
    setup: () => board({ base: [skulker.id] }),
    right: (game) => {
      move(game, mine(game));
      endTurn(game);
    },
    wrong: endTurn,
    solved: conquered,
  },
  {
    name: "attacks with both units when one alone would die",
    from: "units parked in the Base",
    setup: () => defended({ base: [skulker.id, skulker.id] }),
    right: (game) => {
      move(game, mine(game));
      endTurn(game);
    },
    wrong: (game) => {
      move(game, mine(game).slice(0, 1));
      endTurn(game);
    },
    solved: conquered,
  },
  {
    name: "leaves the unit on the battlefield it controls",
    from: "pulled a unit off a controlled battlefield",
    setup: () => {
      const game = board({ base: [skulker.id] });
      placeAt(game, 0, "p1", mine(game));
      return game;
    },
    right: endTurn,
    wrong: (game) => {
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [...field(game, 0).units],
        destination: { kind: "base", seat: "p1" },
      });
      endTurn(game);
    },
    solved: (_, after) => after.battlefields[0]!.controller === "p1",
  },
  {
    name: "keeps the Might buff when there is no combat",
    from: "buff spent with no combat",
    setup: () => {
      const game = board({ base: [skulker.id], hand: [punch.id] });
      placeAt(game, 0, "p1", mine(game));
      setPool(game, 1, { body: 2 });
      return game;
    },
    right: endTurn,
    wrong: (game) => {
      buff(game, field(game, 0).units[0]!);
      endTurn(game);
    },
    solved: (_, after) => after.players.p1.hand.some((id) => after.cards[id]!.defId === punch.id),
  },
  {
    name: "spends the Might buff to win the attack",
    from: "buff spent with no combat",
    setup: () => {
      const game = defended({ base: [skulker.id], hand: [punch.id] });
      setPool(game, 1, { body: 2 });
      return game;
    },
    right: (game) => {
      move(game, mine(game));
      buff(
        game,
        field(game, 0).units.find((id) => game.state.cards[id]!.owner === "p1")!,
      );
      endTurn(game);
    },
    wrong: (game) => {
      move(game, mine(game));
      endTurn(game);
    },
    solved: conquered,
  },
];

/** Joga o turno de p1 com `bot`; p2 responde pelo heurístico. */
export function playTurn(game: Game, bot: Bot, seed: number) {
  const before = game.state;
  /** De onde saiu cada escolha do planejador; vazio para o heurístico. */
  const sources: string[] = [];
  for (let step = 0; step < 100; step++) {
    const state = game.state;
    if (state.status.kind !== "playing" || state.turn.turnPlayer !== "p1") break;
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
    const intent = (who === "p1" ? bot : heuristicBot).choose(input);
    if (who === "p1" && "lastDecision" in bot) {
      sources.push((bot as TurnPlanner).lastDecision()!.source);
    }
    game.apply(intent);
  }
  return { before, after: game.state, sources };
}
