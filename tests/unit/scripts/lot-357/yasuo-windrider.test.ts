import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "../lot-315/helpers";

const yasuo = free("Yasuo - Windrider");
const ride = free("Ride The Wind");
const gust = free("Gust");
const rune = def("Calm Rune");
const defs = defsOf(yasuo, ride, gust, rune);

const bfCard = (game: Game, index: number) => game.state.battlefields[index]!.card;

function staged() {
  const game = makeGame(
    {
      p1: {
        base: [yasuo.id],
        hand: Array<string>(4).fill(ride.id),
        mainDeck: [gust.id, gust.id],
        runeDeck: [rune.id, rune.id],
      },
      p2: {
        mainDeck: [gust.id, gust.id, gust.id],
        runeDeck: [rune.id, rune.id, rune.id],
      },
    },
    defs,
  );
  const [yasuoId] = namedIn(game, "p1", "base", yasuo.id);
  game.edit((draft) => {
    for (const bf of draft.battlefields) bf.controller = "p1";
  });
  return { game, yasuoId: yasuoId! };
}

function rideTo(game: Game, destination: string) {
  game.play(ride.id);
  settle(game);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation", seat: "p1" });
  game.decide(destination);
  resolveAll(game);
}

function standardMove(game: Game, destinationIndex: number) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [namedIn(game, "p1", "base", yasuo.id)[0] ?? bfUnit(game)],
    destination: { kind: "battlefield", id: bfCard(game, destinationIndex) },
  });
}

const bfUnit = (game: Game) => game.state.battlefields[0]!.units[0]!;

describe("Yasuo - Windrider: [Ganking]. The third time I move in a turn, you score 1 point.", () => {
  it("is registered with Ganking and the third-move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Yasuo - Windrider")).toBe(true);
    expect(CARD_SCRIPTS["Yasuo - Windrider"]!.keywords?.map(({ id }) => id)).toEqual(["ganking"]);
    expect(CARD_SCRIPTS["Yasuo - Windrider"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        condition: { kind: "movedTimesThisTurn", compare: { op: "eq", value: 3 } },
      },
      effect: { kind: "gainPoint", amount: 1 },
    });
  });

  it("uses Ganking to Standard Move between battlefields", () => {
    const { game, yasuoId } = staged();
    placeAt(game, 0, "p1", [yasuoId]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [yasuoId],
      destination: { kind: "battlefield", id: bfCard(game, 1) },
    });
    expect(game.state.battlefields[1]!.units).toEqual([yasuoId]);
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(1);
    expect(game.state.players.p1.points).toBe(0);
  });

  it("scores 1 point only on the third Move of the turn, not the fourth", () => {
    const { game, yasuoId } = staged();
    standardMove(game, 0);
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(1);
    expect(game.state.players.p1.points).toBe(0);
    rideTo(game, "base");
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(2);
    expect(game.state.players.p1.points).toBe(0);
    rideTo(game, bfCard(game, 0));
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(3);
    expect(game.state.players.p1.points).toBe(1);
    rideTo(game, "base");
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(4);
    expect(game.state.players.p1.points).toBe(1);
  });

  it("resets the Move count when a new turn begins", () => {
    const { game, yasuoId } = staged();
    standardMove(game, 0);
    rideTo(game, "base");
    rideTo(game, bfCard(game, 0));
    expect(game.state.players.p1.points).toBe(1);
    while (game.state.showdown?.focus != null) {
      game.apply({ type: "passFocus", seat: game.state.showdown.focus });
    }
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBeUndefined();
    const before = game.state.players.p1.points;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [yasuoId],
      destination: { kind: "base", seat: "p1" },
    });
    expect(game.state.cards[yasuoId]!.movesThisTurn).toBe(1);
    expect(game.state.players.p1.points).toBe(before);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game } = staged();
      standardMove(game, 0);
      rideTo(game, "base");
      rideTo(game, bfCard(game, 0));
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
