import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const tools = free("Tools of Empire");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(tools, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, gear: string, abilityId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId,
  });
}

describe("Tools of Empire: Empower [2]; exhaust: give a unit +2, or +4 if Empowered.", () => {
  it("is registered with the Empower cost and the empowered-conditional giveMight", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Tools of Empire")).toBe(true);
    expect(CARD_SCRIPTS["Tools of Empire"]!.keywords).toEqual([
      { id: "empower", value: { energy: 2 } },
    ]);
    expect(CARD_SCRIPTS["Tools of Empire"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 } },
          { kind: "if", condition: { kind: "sourceEmpowered" } },
        ],
      },
    });
  });

  it("gives a chosen unit +2 Might and exhausts; +4 instead when Empowered", () => {
    const game = makeGame(
      {
        p1: { base: [tools.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", tools.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    activate(game, gear!, "kw:empower:0");
    resolveAll(game);
    expect(game.state.cards[gear!]!.empowered).toBe(true);

    activate(game, gear!, "exhaustGiveMight");
    if (game.state.pendingDecision !== null) game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(8);
    expect(mightOf(game, ally!)).toBe(4);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("gives +2 and exhausts when not Empowered, and rejects without a unit to choose", () => {
    const plain = makeGame({ p1: { base: [tools.id, sergeant.id] } }, defs);
    const [plainGear] = namedIn(plain, "p1", "base", tools.id);
    const [plainUnit] = namedIn(plain, "p1", "base", sergeant.id);
    activate(plain, plainGear!, "exhaustGiveMight");
    if (plain.state.pendingDecision?.kind === "chooseObjects") plain.decide([plainUnit!]);
    resolveAll(plain);
    expect(mightOf(plain, plainUnit!)).toBe(6);

    const empty = makeGame({ p1: { base: [tools.id] } }, defs);
    const [emptyGear] = namedIn(empty, "p1", "base", tools.id);
    expect(rejectionOf(() => activate(empty, emptyGear!, "exhaustGiveMight")).code).toBe(
      "no_legal_targets",
    );
  });
});
