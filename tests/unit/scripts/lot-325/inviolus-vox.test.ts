import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const vox = free("Inviolus Vox");
const unit = free("Vanguard Sergeant");
const defs = defsOf(vox, unit);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function conquer(pick: "vox" | "ally") {
  const game = makeGame({ p1: { base: [vox.id, unit.id] }, p2: { base: [unit.id] } }, defs);
  const [voxId] = namedIn(game, "p1", "base", vox.id);
  const [ally] = namedIn(game, "p1", "base", unit.id);
  const [enemy] = namedIn(game, "p2", "base", unit.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [voxId!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        expect([...(decision.options as string[])].sort()).toEqual([voxId!, ally!].sort());
        expect(decision.options).not.toContain(enemy);
        game.decide([pick === "vox" ? voxId! : ally!]);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { game, voxId: voxId!, ally: ally! };
  }
  throw new Error("The chain did not settle");
}

describe("Inviolus Vox: When I conquer, give a friendly unit +8 :rb_might: this turn.", () => {
  it("is registered with the conquer trigger and +8 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Inviolus Vox")).toBe(true);
    expect(CARD_SCRIPTS["Inviolus Vox"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", controller: "friendly" } },
          { kind: "giveMight", amount: 8, duration: "thisTurn" },
        ],
      },
    });
  });

  it("gives a chosen friendly unit +8 Might this turn and only friendly units are offered", () => {
    const self = conquer("vox");
    expect(mightOf(self.game, self.voxId)).toBe(8 + 8);
    expect(mightOf(self.game, self.ally)).toBe(4);

    const other = conquer("ally");
    expect(mightOf(other.game, other.voxId)).toBe(8);
    expect(mightOf(other.game, other.ally)).toBe(4 + 8);
    expect(hashState(other.game.state)).toBe(hashState(conquer("ally").game.state));
  });

  it("does not trigger when another unit conquers", () => {
    const game = makeGame({ p1: { base: [unit.id, vox.id] } }, defs);
    const [ally] = namedIn(game, "p1", "base", unit.id);
    const [voxId] = namedIn(game, "p1", "base", vox.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [ally!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOf(game, ally!)).toBe(4);
    expect(mightOf(game, voxId!)).toBe(8);
  });
});
