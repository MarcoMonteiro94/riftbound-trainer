import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, prospectiveCost, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, resolveAll, setPool, toTrash, type Game } from "./helpers";

const lurker = def("Shadowblade Lurker");
const poro = def("Daring Poro");
const defs = defsOf(lurker, poro);

const handId = (game: Game, seat: "p1" | "p2", defId: string) =>
  game.state.players[seat].hand.find((id) => game.state.cards[id]!.defId === defId)!;

describe("Shadowblade Lurker: costs [2] less for each card with my name in your trash.", () => {
  it("is registered with the cost-less-per-name passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadowblade Lurker")).toBe(true);
    const ability = CARD_SCRIPTS["Shadowblade Lurker"]!.abilities[0]!;
    expect(ability).toMatchObject({ kind: "passive" });
    expect(ability.kind === "passive" && ability.effects).toHaveLength(2);
    expect(ability).toMatchObject({
      effects: [{ op: { kind: "modifyCost" } }, { op: { kind: "modifyCost" } }],
    });
  });

  it("discounts [2] per own copy in your trash, not the opponent's", () => {
    const game = makeGame(
      {
        p1: { hand: [lurker.id, lurker.id, lurker.id] },
        p2: { hand: [lurker.id, lurker.id, lurker.id] },
      },
      defs,
    );
    const p1Hand = namedIn(game, "p1", "hand", lurker.id);
    const p2Hand = namedIn(game, "p2", "hand", lurker.id);
    toTrash(game, p1Hand[0]!, "p1");
    toTrash(game, p1Hand[1]!, "p1");
    for (const id of p2Hand) toTrash(game, id, "p2");
    const [inHand] = namedIn(game, "p1", "hand", lurker.id) as [CardInstanceId];
    expect(
      prospectiveCost(game.state, "p1", inHand, game.defs[lurker.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(1);
    setPool(game, 1);
    game.play(lurker.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", lurker.id)).toHaveLength(1);
  });

  it("costs its full [5] with no copy in your trash and never goes below [0]", () => {
    const empty = makeGame({ p1: { hand: [lurker.id] } }, defs);
    const id = handId(empty, "p1", lurker.id) as CardInstanceId;
    expect(
      prospectiveCost(empty.state, "p1", id, empty.defs[lurker.id]!, empty.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(5);

    const many = makeGame({ p1: { hand: [lurker.id, lurker.id, lurker.id, lurker.id] } }, defs);
    const p1Hand = namedIn(many, "p1", "hand", lurker.id);
    for (const copy of p1Hand.slice(1)) toTrash(many, copy, "p1");
    const [last] = namedIn(many, "p1", "hand", lurker.id) as [CardInstanceId];
    expect(
      prospectiveCost(many.state, "p1", last, many.defs[lurker.id]!, many.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(0);
  });
});
