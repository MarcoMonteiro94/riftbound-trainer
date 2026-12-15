import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, settle, type Game } from "./helpers";

const bottled = free("Bottled Constellation");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const machete = free("Hunter's Machete");
const gust = free("Gust");
const defs = defsOf(bottled, sergeant, poro, machete, gust);

function staged(extraCards: number) {
  const others = [sergeant.id, poro.id, machete.id, poro.id].slice(0, extraCards);
  return makeGame(
    {
      p1: {
        base: [bottled.id, ...others],
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
}

/** Ends p1's turn and p2's turn so p1's next Main Phase starts. */
function toP1Main(game: Game) {
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
}

function settleMain(game: Game, accept: boolean) {
  const decisions: string[] = [];
  driveWith(game, (decision) => {
    decisions.push(decision.kind);
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      return options.slice(0, 3);
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return decisions;
}

describe("Bottled Constellation: At the start of your Main Phase, you may kill 3 other friendly units and/or gear to score 1 point.", () => {
  it("is registered with the optional start-of-Main trigger and exact 3 sacrifices", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bottled Constellation")).toBe(true);
    expect(CARD_SCRIPTS["Bottled Constellation"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "main", player: "you" },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: ["unit", "gear"], controller: "friendly", self: false },
            count: { exact: 3 },
            bind: "sacrifices",
          },
          { kind: "kill", target: { bound: "sacrifices" } },
          { kind: "gainPoint", amount: 1 },
        ],
      },
    });
  });

  it("kills 3 other friendly units/gear to score 1 point when accepted", () => {
    const game = staged(4);
    const [self] = namedIn(game, "p1", "base", bottled.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [gear] = namedIn(game, "p1", "base", machete.id);
    toP1Main(game);
    let offered: readonly string[] = [];
    const decisions: string[] = [];
    driveWith(game, (decision) => {
      decisions.push(decision.kind);
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        offered = decision.options as readonly string[];
        return offered.slice(0, 3);
      }
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(decisions).toContain("yesNo");
    expect(decisions).toContain("chooseObjects");
    expect(offered).toHaveLength(4);
    expect(offered).not.toContain(self);
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.players.p1.base).toContain(self);
    expect(game.state.players.p1.base).toHaveLength(2);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.players.p1.trash).toHaveLength(3);
    expect(namedIn(game, "p1", "base", machete.id)).toHaveLength(0);
    expect(game.state.players.p1.base).not.toContain(unit);
    expect(game.state.players.p1.base).not.toContain(ally);
    expect(game.state.players.p1.base).not.toContain(gear);
  });

  it("may be declined, keeping the cards and scoring nothing", () => {
    const game = staged(3);
    toP1Main(game);
    settleMain(game, false);
    expect(game.state.players.p1.points).toBe(0);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", machete.id)).toHaveLength(1);
  });

  it("does not trigger on the opponent's Main Phase", () => {
    const game = staged(3);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.turn.phase).toBe("main");
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.points).toBe(0);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", machete.id)).toHaveLength(1);
  });

  it("cannot score with fewer than 3 other friendly units/gear", () => {
    const game = staged(2);
    toP1Main(game);
    setYesNo(game, true);
    resolveNoTargets(game);
    expect(game.state.players.p1.points).toBe(0);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });
});

function setYesNo(game: Game, answer: boolean) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") {
        game.decide(answer);
        continue;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

function resolveNoTargets(game: Game) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) throw new Error(`Unexpected decision ${decision.kind}`);
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}
