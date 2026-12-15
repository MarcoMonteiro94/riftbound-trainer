import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, rejectionOf, settle } from "./helpers";

const flourish = free("Deadly Flourish");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const vengeance = free("Vengeance");
const defs = defsOf(flourish, poro, sergeant, gust, vengeance);

describe("Deadly Flourish: Deal 3 to an enemy unit. When it dies this turn, play a Gold gear token exhausted.", () => {
  it("is registered with the target, Deal 3 and delayed death trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Deadly Flourish")).toBe(true);
    expect(CARD_SCRIPTS["Deadly Flourish"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "deal", target: { bound: "target" }, amount: 3 },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn", once: true },
            ability: {
              kind: "triggered",
              trigger: { event: "unitKilled", filter: { in: { bound: "target" } } },
              effect: {
                kind: "playToken",
                token: "Gold",
                count: 1,
                location: "base",
                exhausted: true,
              },
            },
          },
        },
      ],
    });
  });

  it("plays a Gold token exhausted when the dealt 3 kills the unit this turn", () => {
    const game = makeGame({ p1: { hand: [flourish.id] }, p2: { base: [poro.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.play(flourish.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    const gold = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
  });

  it("does not play Gold when the unit survives", () => {
    const game = makeGame({ p1: { hand: [flourish.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(flourish.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[enemy!]!.damage).toBe(3);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
  });

  it("does not trigger when the unit dies after this turn", () => {
    const game = makeGame(
      {
        p1: {
          hand: [flourish.id, vengeance.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(flourish.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[enemy!]!.damage).toBe(3);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, () => {
      throw new Error("Unexpected decision");
    });
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
  });

  it("cannot be played without an enemy unit", () => {
    const game = makeGame({ p1: { hand: [flourish.id] } }, defs);
    expect(rejectionOf(() => game.play(flourish.id)).code).toBe("no_legal_targets");
  });
});
