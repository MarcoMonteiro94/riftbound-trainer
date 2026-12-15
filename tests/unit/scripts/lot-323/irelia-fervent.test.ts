import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const irelia = free("Irelia - Fervent");
const sergeant = free("Vanguard Sergeant");
const targetSpell = {
  id: "targetOne",
  name: "targetOne",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "choose" as const,
    filter: { type: "unit" as const },
    count: { exact: 1 },
    bind: "unit",
  },
};
const readySpell = {
  id: "readyFriendly",
  name: "readyFriendly",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "ready" as const,
    target: { type: "unit" as const, controller: "friendly" as const },
  },
};
const defs = defsOf(irelia, sergeant, targetSpell, readySpell);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Irelia - Fervent: [Deflect]. When you choose or ready me, give me +1 :rb_might: this turn.", () => {
  it("is registered with Deflect and the chosen/readied triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Irelia - Fervent")).toBe(true);
    expect(CARD_SCRIPTS["Irelia - Fervent"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Irelia - Fervent"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "targeted", player: "you", filter: { self: true } },
        effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
      },
      {
        kind: "triggered",
        trigger: { event: "readied", player: "you", filter: { self: true } },
        effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
      },
    ]);
  });

  it("gets +1 Might when you choose her with a spell", () => {
    const game = makeGame({ p1: { hand: [targetSpell.id], base: [irelia.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", irelia.id);
    expect(mightOf(game, mine!)).toBe(4);
    game.play(targetSpell.id);
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(5);
  });

  it("does not trigger when your opponent chooses her with a spell", () => {
    const game = makeGame({ p1: { base: [irelia.id] }, p2: { hand: [targetSpell.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", irelia.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.runePools.p2.universal = 1;
    });
    game.play(targetSpell.id, { seat: "p2" });
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(4);
  });

  it("gets +1 Might when you ready her", () => {
    const game = makeGame({ p1: { hand: [readySpell.id], base: [irelia.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", irelia.id);
    game.edit((draft) => {
      draft.cards[mine!]!.exhausted = true;
    });
    game.play(readySpell.id);
    resolveAll(game);
    expect(game.state.cards[mine!]!.exhausted).toBe(false);
    expect(mightOf(game, mine!)).toBe(5);
  });
});
