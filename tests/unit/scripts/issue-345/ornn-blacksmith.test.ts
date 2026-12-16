import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const ornn = free("Ornn - Blacksmith");
const machete = def("Hunter's Machete");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(ornn, machete, sergeant, gust);

function driveLook(game: Game, pick: (ids: readonly string[]) => readonly string[]) {
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [...pick(decision.options as string[])];
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Ornn - Blacksmith: When you play me or when I hold, look at top 4; may reveal a gear and draw it; recycle the rest.", () => {
  it("is registered with the play and hold triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ornn - Blacksmith")).toBe(true);
    expect(CARD_SCRIPTS["Ornn - Blacksmith"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "sequence" },
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "hold", filter: { self: true } },
        effect: { kind: "sequence" },
      },
    ]);
  });

  it("looks at top 4 when played, draws a chosen gear and recycles the rest", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ornn.id],
          mainDeck: [gust.id, machete.id, sergeant.id, gust.id, sergeant.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ornn.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 1 },
    });
    const options = game.state.pendingDecision!.options as readonly CardInstanceId[];
    expect(options.map((id) => game.state.cards[id]!.defId)).toEqual([machete.id]);
    driveLook(game, () => options);
    expect(namedIn(game, "p1", "hand", machete.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("recycles all four when no gear is revealed", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ornn.id],
          mainDeck: [sergeant.id, gust.id, sergeant.id, gust.id, sergeant.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ornn.id);
    settle(game);
    driveLook(game, (ids) => ids);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
    expect(
      game.state.players.p1.mainDeck.slice(0, 2).map((id) => game.state.cards[id]!.defId),
    ).toEqual([sergeant.id, gust.id]);
  });

  it("looks at top 4 when it holds its battlefield", () => {
    const game = makeGame(
      {
        p1: {
          base: [ornn.id],
          mainDeck: [gust.id, machete.id, sergeant.id, gust.id, sergeant.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    const [mine] = namedIn(game, "p1", "base", ornn.id);
    placeAt(game, 0, "p1", [mine!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    driveLook(game, (ids) => ids);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", machete.id)).toHaveLength(1);
  });
});
