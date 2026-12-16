import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  probeSpell,
  resolveAll,
  unitDef,
} from "./helpers";

const shard = free("Shard of Undoing");
const weak = free("Daring Poro");
const victim = unitDef("shard-victim", 1);
const fortress = free("Frozen Fortress");
const killProbe = probeSpell("kill-probe", "Kill Probe", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "friendly" },
      count: { exact: 1 },
      bind: "unit",
    },
    { kind: "kill", target: { bound: "unit" } },
  ],
});
const defs = defsOf(shard, weak, victim, fortress, killProbe.def);

function stage(victims: number, enemies: number) {
  const game = makeGame(
    {
      p1: {
        base: [shard.id, ...Array<string>(victims).fill(victim.id)],
        mainDeck: Array<string>(4).fill(victim.id),
      },
      p2: {
        base: Array<string>(enemies).fill(weak.id),
        mainDeck: Array<string>(4).fill(weak.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Frozen Fortress", "p1");
  const victimIds = namedIn(game, "p1", "base", victim.id);
  placeAt(game, 0, "p1", victimIds);
  const foes = namedIn(game, "p2", "base", weak.id);
  // p2's Main Phase: ending it walks into p1's next Beginning Phase.
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
    draft.turn.phase = "main";
  });
  return { game, victimIds, foes };
}

describe("Shard of Undoing: The first time a friendly unit dies during your Beginning Phase each turn, each opponent must kill one of their units.", () => {
  it("is registered with the Beginning Phase death trigger and opponent choice", () => {
    expect(CARD_SCRIPTS["Shard of Undoing"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly" },
        condition: { kind: "phase", phase: "beginning", whose: "you" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            chooser: "opponent",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "kill", target: { bound: "unit" } },
        ],
      },
    });
  });

  it("when a friendly unit dies in your Beginning Phase, the opponent must kill one of their units", () => {
    const { game, foes } = stage(1, 1);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        expect(decision.seat).toBe("p2");
        expect(decision.options as readonly string[]).toContain(foes[0]);
        return [foes[0]!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", weak.id)).toHaveLength(1);
  });

  it("triggers only once even if two friendly units die in the same Beginning Phase", () => {
    const { game, victimIds, foes } = stage(2, 2);
    expect(victimIds).toHaveLength(2);
    expect(foes).toHaveLength(2);
    game.apply({ type: "endTurn", seat: "p2" });
    let choices = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        choices += 1;
        return [decision.options[0]!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "trash", weak.id)).toHaveLength(1);
    expect(choices).toBe(1);
  });

  it("does nothing when the opponent controls no unit to kill", () => {
    const { game } = stage(1, 0);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(1);
    expect(game.state.players.p2.trash).toHaveLength(0);
  });

  it("does not trigger when a friendly unit dies outside your Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { base: [shard.id, victim.id], hand: [killProbe.def.id] },
        p2: { base: [weak.id] },
      },
      defs,
      [killProbe.script],
    );
    game.play(killProbe.def.id);
    if (game.state.pendingDecision !== null) {
      game.decide([namedIn(game, "p1", "base", victim.id)[0]!]);
    }
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", weak.id)).toHaveLength(1);
  });
});
