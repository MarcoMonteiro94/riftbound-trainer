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
} from "./helpers";

const chimera = free("Sandstone Chimera");
const rune = def("Fury Rune");
const gust = free("Gust");
const defs = defsOf(chimera, rune, gust);

function duelSetup(withChimeraAtBattlefield: boolean) {
  const game = makeGame(
    {
      p1: {
        base: [chimera.id],
        runeDeck: Array<string>(5).fill(rune.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        runeDeck: Array<string>(5).fill(rune.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
  if (withChimeraAtBattlefield) {
    const [unit] = namedIn(game, "p1", "base", chimera.id);
    placeAt(game, 0, "p1", [unit!]);
  }
  return game;
}

function endTurn(game: Game, seat: "p1" | "p2") {
  game.apply({ type: "endTurn", seat });
  settle(game);
  resolveAll(game);
}

const runesIn = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", rune.id).length;

describe("Sandstone Chimera: While I'm at a battlefield, players only channel 1 rune at the start of their Channel Phase.", () => {
  it("is registered with the battlefield-conditioned channel cap for both players", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sandstone Chimera")).toBe(true);
    expect(CARD_SCRIPTS["Sandstone Chimera"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      effects: [
        { affects: { player: "you" }, op: { kind: "channelLimit", amount: 1 } },
        { affects: { player: "opponent" }, op: { kind: "channelLimit", amount: 1 } },
      ],
    });
  });

  it("caps both players' Channel Phase at 1 rune while it is at a battlefield", () => {
    const game = duelSetup(true);
    endTurn(game, "p1");
    expect(runesIn(game, "p2")).toBe(1);
    endTurn(game, "p2");
    expect(runesIn(game, "p1")).toBe(1);
  });

  it("does not cap the Channel Phase while it is at a base", () => {
    const game = duelSetup(false);
    endTurn(game, "p1");
    // p2 going second channels 3 in their first Channel Phase (487.7).
    expect(runesIn(game, "p2")).toBe(3);
    endTurn(game, "p2");
    expect(runesIn(game, "p1")).toBe(2);
  });

  it("stops capping when it leaves the battlefield", () => {
    const game = duelSetup(true);
    const [unit] = namedIn(game, "p1", "base", chimera.id).concat(
      game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]!.defId === chimera.id),
    );
    endTurn(game, "p1");
    expect(runesIn(game, "p2")).toBe(1);
    const atField = game.state.battlefields[0]!.units.find(
      (id) => game.state.cards[id]!.defId === chimera.id,
    )!;
    expect(atField).toBeDefined();
    void unit;
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== atField);
      draft.players.p1.base.push(atField);
    });
    endTurn(game, "p2");
    expect(runesIn(game, "p1")).toBe(2);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = duelSetup(true);
      endTurn(game, "p1");
      endTurn(game, "p2");
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
