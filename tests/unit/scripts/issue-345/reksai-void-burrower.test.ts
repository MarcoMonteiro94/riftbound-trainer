import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  conquerWith,
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  optionsOf,
  settle,
  type Game,
} from "./helpers";

const burrower = def("Rek'sai - Void Burrower");
const unit = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(burrower, unit, poro, gust);

function conquer(accept: boolean, play: boolean | undefined, deck: readonly string[]) {
  const game = makeGame(
    {
      p1: { legend: burrower.id, base: [unit.id], mainDeck: deck },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vanguard Sergeant", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  conquerWith(game, [mine!], 0);
  settle(game);
  if (game.state.pendingDecision?.kind === "yesNo") game.decide(accept);
  settle(game);
  // "You may banish one": choosing none declines the play.
  if (play === false && game.state.pendingDecision?.kind === "chooseObjects") game.decide([]);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      const card = options.find((id) => game.state.cards[id]!.defId === poro.id);
      return card === undefined ? [options[0]!] : [card];
    }
    if (decision.kind === "chooseLocation") return (decision.options as string[])[0]!;
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

const legend = (game: Game) => namedIn(game, "p1", "legendZone", burrower.id)[0]!;

describe("Rek'sai - Void Burrower: When you conquer, you may exhaust me to reveal top 2, may play one, then recycle the rest.", () => {
  it("is registered with the optional exhaust cost, reveal, may play and recycle", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rek'sai - Void Burrower")).toBe(true);
    expect(CARD_SCRIPTS["Rek'sai - Void Burrower"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          { kind: "chooseFromLooked", count: { upTo: 1 } },
          { kind: "banish" },
          { kind: "playCardFrom", from: "banishment" },
          { kind: "recycle" },
        ],
      },
    });
  });

  it("declining leaves the legend ready and the deck untouched", () => {
    const game = conquer(false, undefined, [poro.id, gust.id, gust.id, gust.id, gust.id]);
    expect(game.state.cards[legend(game)]!.exhausted).toBe(false);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
  });

  it("exhausts the legend, reveals two, and recycles both when the play is declined", () => {
    const game = conquer(true, false, [poro.id, gust.id, gust.id, gust.id, gust.id]);
    expect(game.state.cards[legend(game)]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(
      new Set(game.state.players.p1.mainDeck.slice(3).map((id) => game.state.cards[id]!.defId)),
    ).toEqual(new Set([poro.id, gust.id]));
  });

  it("plays one revealed card and recycles the rest", () => {
    const game = conquer(true, true, [poro.id, gust.id, gust.id, gust.id, gust.id]);
    expect(game.state.cards[legend(game)]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(4);
    expect(game.state.cards[deck.at(-1)!]!.defId).toBe(gust.id);
  });

  it("only reveals the top two cards", () => {
    const game = makeGame(
      {
        p1: {
          legend: burrower.id,
          base: [unit.id],
          mainDeck: [poro.id, gust.id, poro.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", null);
    const [mine] = namedIn(game, "p1", "base", unit.id);
    conquerWith(game, [mine!], 0);
    settle(game);
    game.decide(true);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        expect(optionsOf(game)).toHaveLength(2);
        return [(decision.options as string[])[0]!];
      }
      if (decision.kind === "chooseLocation") return "base";
      if (decision.kind === "orderItems") return decision.options as string[];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
  });
});
