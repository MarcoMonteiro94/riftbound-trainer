import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
  type Game,
} from "./helpers";

const spring = free("Star Spring");
const poro = free("Daring Poro");
const soldier = unitDef("star-unit", 2);
const defs = defsOf(spring, poro, soldier);

type Decision = NonNullable<Game["state"]["pendingDecision"]>;

function drive(game: Game, answer: (decision: Decision) => unknown, log?: Decision[]) {
  for (let guard = 0; guard < 100; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      log?.push(decision);
      game.decide(answer(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

function stage() {
  const game = makeGame(
    {
      p1: { base: [soldier.id, soldier.id, soldier.id] },
      p2: { base: [soldier.id] },
    },
    defs,
  );
  becomeField(game, 0, "Star Spring", "p1");
  const fieldCard = game.state.battlefields[0]!.card;
  const [first, second, third] = namedIn(game, "p1", "base", soldier.id);
  placeAt(game, 0, "p1", [first!]);
  game.edit((draft) => {
    draft.players.p1.hand.push(second!, third!);
    draft.players.p1.base = draft.players.p1.base.filter((id) => id !== second && id !== third);
  });
  return { game, fieldCard, first: first!, second: second!, third: third! };
}

describe("Star Spring: The first time a player plays a non-token unit here each turn, they may move another unit they control here to its base.", () => {
  it("is registered with the per-player first trigger, event player actor and optional move", () => {
    expect(CARD_SCRIPTS["Star Spring"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      actor: "eventPlayer",
      optional: true,
      trigger: { event: "cardPlayed", filter: { type: "unit", token: false }, here: true },
    });
  });

  it("lets the event player move another unit they control here to its base", () => {
    const { game, fieldCard, first, second } = stage();
    const decisions: Decision[] = [];
    game.play(soldier.id, { location: { kind: "battlefield", id: fieldCard } });
    drive(
      game,
      (decision) => {
        if (decision.kind === "yesNo") return true;
        if (decision.kind === "chooseObjects") {
          expect(decision.seat).toBe("p1");
          expect(decision.options as readonly string[]).not.toContain(second);
          expect(decision.options as readonly string[]).toContain(first);
          return [first];
        }
        throw new Error(`Unexpected decision ${decision.kind}`);
      },
      decisions,
    );
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).not.toContain(first);
    expect(namedIn(game, "p1", "base", soldier.id)).toContain(first);
  });

  it("declining leaves the other unit at the battlefield", () => {
    const { game, fieldCard, first } = stage();
    game.play(soldier.id, { location: { kind: "battlefield", id: fieldCard } });
    drive(game, (decision) => (decision.kind === "yesNo" ? false : [first]));
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(first);
  });

  it("does not trigger again for the same player's second non-token unit here", () => {
    const { game, fieldCard, first } = stage();
    game.play(soldier.id, { location: { kind: "battlefield", id: fieldCard } });
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [first];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    placeAt(game, 0, "p1", [first]);
    const decisions: Decision[] = [];
    game.play(soldier.id, { location: { kind: "battlefield", id: fieldCard } });
    drive(
      game,
      (decision) => {
        if (decision.kind === "yesNo") return true;
        if (decision.kind === "chooseObjects") return [first];
        throw new Error(`Unexpected decision ${decision.kind}`);
      },
      decisions,
    );
    resolveAll(game);
    expect(decisions.filter((decision) => decision.kind === "yesNo")).toHaveLength(0);
    expect(game.state.battlefields[0]!.units).toContain(first);
  });

  it("does not trigger for a unit played to the Base", () => {
    const { game } = stage();
    const decisions: Decision[] = [];
    game.play(soldier.id, { location: { kind: "base", seat: "p1" } });
    drive(
      game,
      (decision) => {
        if (decision.kind === "yesNo") return true;
        return [decision.options[0]!];
      },
      decisions,
    );
    resolveAll(game);
    expect(decisions).toHaveLength(0);
  });
});
