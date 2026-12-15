import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conquerWith, defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

const wuju = free("Wuju Apprentice");
const gust = free("Gust");
const defs = defsOf(wuju, gust);

describe("Wuju Apprentice: [Hunt]. [Level 6] When you play me, draw 1.", () => {
  it("is registered with Hunt and the Level 6 play draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Wuju Apprentice")).toBe(true);
    expect(CARD_SCRIPTS["Wuju Apprentice"]!.keywords).toContainEqual({ id: "hunt" });
    expect(CARD_SCRIPTS["Wuju Apprentice"]!.keywords).toContainEqual(
      expect.objectContaining({
        id: "level",
        value: 6,
        ability: expect.objectContaining({
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { self: true } },
          effect: { kind: "draw", amount: 1 },
        }),
      }),
    );
  });

  it("does not draw below 6 XP", () => {
    const game = makeGame(
      { p1: { hand: [wuju.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    game.play(wuju.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", wuju.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("draws 1 when played at 6+ XP", () => {
    const game = makeGame(
      { p1: { hand: [wuju.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    game.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    game.play(wuju.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("gains 1 XP from Hunt when it conquers", () => {
    const game = makeGame(
      { p1: { base: [wuju.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", wuju.id);
    conquerWith(game, [unit!]);
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.xp).toBe(1);
  });
});
