import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const shen = free("Shen - Eye of Twilight");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(shen, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "exhaustGiveTank",
  });
}

describe("Shen - Eye of Twilight: [Action] exhaust: Give a friendly unit [Tank] this turn.", () => {
  it("is registered with the Action activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shen - Eye of Twilight")).toBe(true);
    expect(CARD_SCRIPTS["Shen - Eye of Twilight"]!.abilities[0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", controller: "friendly" }, count: { exact: 1 } },
          { kind: "grantKeyword", keyword: "tank", duration: "thisTurn" },
        ],
      },
    });
  });

  it("exhausts to give a friendly unit Tank this turn", () => {
    const game = makeGame(
      {
        p1: { legend: shen.id, base: [sergeant.id, poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [legend] = namedIn(game, "p1", "legendZone", shen.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [otherAlly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    activate(game, legend!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect([...options].sort()).toEqual([ally!, otherAlly!].sort());
    expect(options).not.toContain(enemy);
    game.decide([ally!]);
    resolveAll(game);
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(hasKeyword(game.state, game.defs, ally!, "tank", providers)).toBe(true);
  });

  it("rejects without a friendly unit", () => {
    const game = makeGame({ p1: { legend: shen.id }, p2: { base: [sergeant.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", shen.id);
    expect(rejectionOf(() => activate(game, legend!)).code).toBe("no_legal_targets");
  });

  it("rejects when already exhausted", () => {
    const game = makeGame({ p1: { legend: shen.id, base: [sergeant.id] } }, defs);
    const [legend] = namedIn(game, "p1", "legendZone", shen.id);
    game.edit((draft) => {
      draft.cards[legend!]!.exhausted = true;
    });
    expect(rejectionOf(() => activate(game, legend!)).code).toBe("card_exhausted");
  });
});
