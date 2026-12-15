import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import type { CardScript } from "@/lib/sim/scripts/schema";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  resolveAll,
  rune,
  type Game,
} from "./helpers";

const lillia = free("Lillia - Fae Fawn");
const gust = free("Gust");
const defs = defsOf(lillia, gust, rune);

const spritesAt = (game: Game, index: 0 | 1) =>
  field(game, index).units.filter((id) => game.state.cards[id]!.defId === "token:Sprite");

describe("Lillia - Fae Fawn: [Accelerate]. When I move from a location, play a 3 Might Sprite unit token with [Temporary] there.", () => {
  it("is registered with Accelerate and the move-from trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lillia - Fae Fawn")).toBe(true);
    expect(CARD_SCRIPTS["Lillia - Fae Fawn"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Lillia - Fae Fawn"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: { eventLocation: "from" },
        keywords: [{ id: "temporary" }],
      },
    });
  });

  it("may pay Accelerate to enter ready; declining enters exhausted and pays nothing", () => {
    const play = (pay: boolean) => {
      const game = makeGame(
        { p1: { hand: [lillia.id], runes: Array<string>(2).fill(rune.id) } },
        defs,
      );
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.mind = 1;
      });
      game.play(lillia.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      resolveAll(game);
      const [unit] = namedIn(game, "p1", "base", lillia.id);
      return { game, unit: unit!, exhausted: game.state.cards[unit!]!.exhausted };
    };
    const declined = play(false);
    expect(declined.exhausted).toBe(true);
    expect(declined.game.state.runePools.p1.power.mind).toBe(1);
    expect(play(true).exhausted).toBe(false);
  });

  it("plays the Sprite token with Temporary at the Base when it moves from the Base", () => {
    const game = makeGame(
      {
        p1: { base: [lillia.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unitId] = namedIn(game, "p1", "base", lillia.id);
    const destination = field(game, 0).card;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId!],
      destination: { kind: "battlefield", id: destination },
    });
    resolveAll(game);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    expect(game.state.cards[tokens[0]!]).toMatchObject({
      token: true,
      exhausted: true,
      controller: "p1",
    });
    expect(spritesAt(game, 0)).toHaveLength(0);
  });

  it("plays the Sprite token at the battlefield when Lillia moves from it to the Base", () => {
    const game = makeGame(
      {
        p1: { base: [lillia.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unitId] = namedIn(game, "p1", "base", lillia.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    game.edit((draft) => {
      draft.cards[unitId!]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    const tokens = spritesAt(game, 0);
    expect(tokens).toHaveLength(1);
    expect(game.state.cards[tokens[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
  });

  it("also creates a token at the origin with createToken from the movement event", () => {
    const mover = {
      id: "token-mover-test",
      name: "Token Mover Test",
      type: "unit" as const,
      domains: ["mind" as const],
      energyCost: 0,
      powerCost: [],
      might: 2,
      tags: [],
    };
    const moverScript = {
      name: "Token Mover Test",
      abilities: [
        {
          id: "onMoveCreate",
          kind: "triggered" as const,
          trigger: { event: "unitMoved" as const, filter: { self: true as const } },
          effect: {
            kind: "createToken" as const,
            token: "Sprite" as const,
            count: 1,
            location: { eventLocation: "from" as const },
          },
        },
      ],
    } satisfies CardScript;
    const game = makeGame(
      { p1: { base: [mover.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defsOf(mover, gust, rune),
      [moverScript],
    );
    const [moverId] = namedIn(game, "p1", "base", mover.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [moverId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
    expect(field(game, 0).units.filter((id) => id !== moverId)).toHaveLength(0);
  });

  it("does nothing when there is no movement event origin to read", () => {
    const spell: CardDefinition = {
      ...gust,
      id: "token-no-event-test",
      name: "Token No Event Test",
      type: "spell",
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: { eventLocation: "from" },
      },
    };
    const script = {
      name: "Token No Event Test",
      abilities: [],
      effect: spell.effect,
    } satisfies CardScript;
    const game = makeGame(
      { p1: { hand: [spell.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defsOf(spell, gust, rune),
      [script],
    );
    game.play(spell.id);
    resolveAll(game);
    const tokens = Object.values(game.state.cards).filter((card) => card.defId === "token:Sprite");
    expect(tokens).toHaveLength(0);
  });

  it("does not trigger when another friendly unit moves", () => {
    const moveOther = {
      id: "move-other-test",
      name: "Move Other Test",
      type: "unit" as const,
      domains: ["mind" as const],
      energyCost: 0,
      powerCost: [],
      might: 2,
      tags: [],
    };
    const game = makeGame(
      {
        p1: { base: [lillia.id, moveOther.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(lillia, moveOther, gust, rune),
    );
    const [otherId] = namedIn(game, "p1", "base", moveOther.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [otherId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(0);
    expect(spritesAt(game, 0)).toHaveLength(0);
  });
});
