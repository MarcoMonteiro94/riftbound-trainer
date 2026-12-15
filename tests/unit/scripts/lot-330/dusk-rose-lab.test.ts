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
  resolveAll,
  settle,
} from "./helpers";

const lab = free("Dusk Rose Lab");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(lab, sergeant, gust);

function startBeginning(units: { p1?: number; p2?: number } = { p1: 1 }) {
  const game = makeGame(
    {
      p1: {
        base: Array.from({ length: units.p1 ?? 0 }, () => sergeant.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        base: Array.from({ length: units.p2 ?? 0 }, () => sergeant.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Dusk Rose Lab", "p1");
  const mine = namedIn(game, "p1", "base", sergeant.id);
  const theirs = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p1", [...mine.slice(0, units.p1 ?? 0), ...theirs.slice(0, units.p2 ?? 0)]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  return { game, mine, theirs };
}

describe("Dusk Rose Lab: At the start of your Beginning Phase, you may kill a unit you control here to draw 1.", () => {
  it("is registered with the Beginning Phase trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dusk Rose Lab")).toBe(true);
    expect(CARD_SCRIPTS["Dusk Rose Lab"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
    });
  });

  it("kills a chosen friendly unit here and draws 1 when accepted", () => {
    const { game, mine } = startBeginning({ p1: 2 });
    const seen: string[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        seen.push("choose");
        const options = decision.options as readonly string[];
        expect([...options].sort()).toEqual([mine[0]!, mine[1]!].sort());
        return [mine[1]!];
      }
      if (decision.kind === "yesNo") {
        seen.push("yesNo");
        return true;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(seen).toEqual(["choose", "yesNo"]);
    expect(game.state.cards[mine[1]!]).toBeUndefined();
    expect(game.state.cards[mine[0]!]).toBeDefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("declining keeps the unit and draws only the turn's normal card", () => {
    const { game, mine } = startBeginning({ p1: 1 });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [(decision.options as readonly string[])[0]!];
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[mine[0]!]).toBeDefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("only offers friendly units here, not enemy or base units", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Dusk Rose Lab", "p1");
    const [here, atBase] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [here!, enemy!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    // Only the friendly unit here is a legal target, so the choice is automatic.
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[here!]).toBeUndefined();
    expect(game.state.cards[atBase!]).toBeDefined();
    expect(game.state.cards[enemy!]).toBeDefined();
  });

  it("does nothing without a friendly unit here", () => {
    const { game } = startBeginning({ p1: 0, p2: 1 });
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toHaveLength(1);
  });
});
