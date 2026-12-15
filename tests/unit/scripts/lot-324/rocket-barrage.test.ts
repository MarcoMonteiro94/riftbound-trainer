import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const spell = free("Rocket Barrage");
const unit = free("Vanguard Sergeant");
const tough = free("Mega-Mech");
const gear = free("Brutalizer");
const defs = defsOf(spell, unit, tough, gear);

function play(game: Game, modes: readonly string[], targets: readonly string[]) {
  game.play(spell.id);
  let modeIndex = 0;
  let targetIndex = 0;
  let askedRepeat = false;
  for (let guard = 0; guard < 60; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseMode") game.decide([modes[modeIndex++]!]);
      else if (decision.kind === "chooseObjects") game.decide([targets[targetIndex++]!]);
      else if (decision.kind === "yesNo") {
        askedRepeat = true;
        game.decide(true);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { askedRepeat };
  }
  throw new Error("The chain did not settle");
}

describe("Rocket Barrage: [Repeat] :rb_energy_4::rb_rune_mind:. Choose one — Deal 4 to a unit in a base. / Kill a gear.", () => {
  it("is registered with Repeat [4][mind] and the two modes", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rocket Barrage")).toBe(true);
    expect(CARD_SCRIPTS["Rocket Barrage"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 4, power: ["mind"] } },
    ]);
    expect(CARD_SCRIPTS["Rocket Barrage"]!.effect).toMatchObject({
      kind: "chooseMode",
      count: 1,
      modes: [
        {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", location: "base" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "deal", target: { bound: "unit" }, amount: 4 },
          ],
        },
        {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      ],
    });
  });

  it("mode 0 deals 4 to a chosen unit in a base, excluding units at a battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [tough.id] },
        p2: { base: [unit.id, unit.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", tough.id);
    const [inBase, atField] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p2", [atField!]);
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["0"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([mine!, inBase!].sort());
    expect(options).not.toContain(atField);
    game.decide([mine!]);
    resolveAll(game);
    expect(game.state.cards[mine!]!.damage).toBe(4);
    expect(game.state.cards[inBase!]!.damage).toBe(0);
    expect(game.state.cards[atField!]!.damage).toBe(0);
  });

  it("mode 1 kills a chosen gear and offers no units", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [gear.id] },
        p2: { base: [gear.id, unit.id] },
      },
      defs,
    );
    const [ownGear] = namedIn(game, "p1", "base", gear.id);
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    const [enemyUnit] = namedIn(game, "p2", "base", unit.id);
    game.play(spell.id);
    game.decide(["1"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ownGear!, enemyGear!].sort());
    expect(options).not.toContain(enemyUnit);
    game.decide([enemyGear!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
  });

  it("Repeat lets the second resolution choose the other mode and re-select targets", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id] },
        p2: { base: [tough.id, unit.id, gear.id] },
      },
      defs,
    );
    const [enemyTough] = namedIn(game, "p2", "base", tough.id);
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.mind = 1;
    });
    const { askedRepeat } = play(game, ["0", "1"], [enemyTough!, enemyGear!]);
    expect(askedRepeat).toBe(true);
    expect(game.state.cards[enemyTough!]!.damage).toBe(4);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind).toBe(0);
  });
});
