import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const vex = free("Vex - Apathetic");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const charm = free("Charm");
const enemySpell: CardDefinition = {
  id: "enemy-unit-spell",
  name: "Enemy Unit Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "exhaust", target: { bound: "target" } },
    ],
  },
};
const enemySpellScript = {
  name: "Enemy Unit Spell",
  abilities: [],
  effect: enemySpell.effect,
};
const defs = defsOf(vex, poro, sergeant, charm, enemySpell);

function opponentsTurn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
    draft.turn.phase = "main";
  });
}

function battlefieldGame() {
  const game = makeGame(
    {
      p1: { base: [vex.id] },
      p2: { hand: [poro.id], base: [sergeant.id] },
    },
    defs,
    [enemySpellScript],
  );
  const [vexId] = namedIn(game, "p1", "base", vex.id);
  placeAt(game, 0, "p1", [vexId!]);
  opponentsTurn(game);
  return { game, vexId: vexId! };
}

describe("Vex - Apathetic: [Deflect]. When an opponent plays a unit while I'm at a battlefield, [Stun] it. They can't move it this turn.", () => {
  it("is registered with Deflect and the opponent-play trigger", () => {
    expect(CARD_SCRIPTS["Vex - Apathetic"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Vex - Apathetic"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "opponent",
        filter: { type: "unit" },
        condition: { kind: "source", filter: { location: "battlefield" } },
      },
    });
    const { game, vexId } = battlefieldGame();
    expect(hasKeyword(game.state, game.defs, vexId, "deflect", providers)).toBe(true);
  });

  it("stuns the unit an opponent plays and it cannot move this turn", () => {
    const { game } = battlefieldGame();
    game.play(poro.id, { seat: "p2" });
    resolveAll(game);
    const [played] = namedIn(game, "p2", "base", poro.id);
    expect(game.state.cards[played!]!.stunned).toBe(true);
    // A unit enters exhausted; ready it to isolate the move restriction.
    game.edit((draft) => void (draft.cards[played!]!.exhausted = false));
    const moves = legalIntents(game.state, "p2", game.defs).filter(
      (intent) => intent.type === "standardMove" && intent.unitIds.includes(played!),
    );
    expect(moves).toEqual([]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p2",
          unitIds: [played!],
          destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
        }),
      ).code,
    ).toBe("restricted");
  });

  it("lets Vex's controller move the stunned unit this turn", () => {
    const game = makeGame(
      {
        p1: { base: [vex.id], hand: [charm.id] },
        p2: { hand: [poro.id], base: [sergeant.id] },
      },
      defs,
      [enemySpellScript],
    );
    const [vexId] = namedIn(game, "p1", "base", vex.id);
    placeAt(game, 0, "p1", [vexId!]);
    opponentsTurn(game);
    game.play(poro.id, { seat: "p2" });
    resolveAll(game);
    const [played] = namedIn(game, "p2", "base", poro.id);
    expect(game.state.cards[played!]!.stunned).toBe(true);
    // Back to p1's Main Phase: Vex's controller moves the stunned unit with Charm.
    game.edit((draft) => {
      draft.turn.turnPlayer = "p1";
      draft.turn.phase = "main";
      draft.chain.priority = "p1";
    });
    game.play(charm.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [played!];
      if (decision.kind === "chooseLocation") return game.state.battlefields[0]!.card;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields[0]!.units).toContain(played);
  });

  it("does not trigger while Vex is at the Base nor when its controller plays a unit", () => {
    const baseGame = makeGame({ p1: { base: [vex.id] }, p2: { hand: [poro.id] } }, defs, [
      enemySpellScript,
    ]);
    opponentsTurn(baseGame);
    baseGame.play(poro.id, { seat: "p2" });
    resolveAll(baseGame);
    const [atBase] = namedIn(baseGame, "p2", "base", poro.id);
    expect(baseGame.state.cards[atBase!]!.stunned ?? false).toBe(false);

    const ownGame = makeGame(
      {
        p1: { base: [vex.id], hand: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      [enemySpellScript],
    );
    const [ownVex] = namedIn(ownGame, "p1", "base", vex.id);
    placeAt(ownGame, 0, "p1", [ownVex!]);
    ownGame.play(poro.id, { seat: "p1" });
    resolveAll(ownGame);
    const [ownUnit] = namedIn(ownGame, "p1", "base", poro.id);
    expect(ownGame.state.cards[ownUnit!]!.stunned ?? false).toBe(false);
  });

  it("makes an enemy spell pay the Deflect cost to choose Vex", () => {
    const staged = makeGame({ p1: { base: [vex.id] }, p2: { hand: [enemySpell.id] } }, defs, [
      enemySpellScript,
    ]);
    const [vexId] = namedIn(staged, "p1", "base", vex.id);
    placeAt(staged, 0, "p1", [vexId!]);
    opponentsTurn(staged);
    // Without [A] to pay Deflect, the spell cannot be played at all.
    expect(rejectionOf(() => staged.play(enemySpell.id, { seat: "p2" })).code).toBe(
      "cannot_pay_cost",
    );
    staged.edit((draft) => {
      draft.runePools.p2.power.fury = 1;
    });
    staged.play(enemySpell.id, { seat: "p2" });
    settle(staged);
    driveWith(staged, (decision) => {
      if (decision.kind === "chooseObjects") return [vexId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(staged.state.cards[vexId!]!.exhausted).toBe(true);
  });
});
