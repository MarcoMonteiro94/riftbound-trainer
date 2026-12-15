import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  type Game,
} from "./helpers";

const strike = free("Siphoning Strike");
const chimera = free("Sandstone Chimera"); // Might 8
const sergeant = free("Vanguard Sergeant"); // Might 4
const vengeance = free("Vengeance");
const mindRune = free("Mind Rune");
const defs = defsOf(strike, chimera, sergeant, vengeance, mindRune);

function cast(game: Game, target: string) {
  game.play(strike.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      if (options.includes(target)) return [target];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

function withRunes(runes: number) {
  const game = makeGame(
    {
      p1: {
        hand: [strike.id, vengeance.id, vengeance.id],
        base: Array<string>(runes).fill(mindRune.id),
        runeDeck: [mindRune.id, mindRune.id, mindRune.id],
      },
      p2: { base: [chimera.id, sergeant.id] },
    },
    defs,
  );
  const [heavy] = namedIn(game, "p2", "base", chimera.id);
  const [small] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [heavy!]);
  placeAt(game, 1, "p2", [small!]);
  return { game, heavy: heavy!, small: small! };
}

describe("Siphoning Strike: Deal 4 to a unit at a battlefield. If you control 7 or more runes, deal 7 instead. When it dies this turn, channel 1 rune exhausted.", () => {
  it("is registered with the target, conditional damage and delayed channel", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Siphoning Strike")).toBe(true);
    expect(CARD_SCRIPTS["Siphoning Strike"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield" },
          bind: "target",
        },
        {
          kind: "if",
          condition: {
            kind: "count",
            filter: { type: "rune", controller: "friendly" },
            compare: { op: "gte", value: 7 },
          },
          then: { kind: "deal", amount: 7 },
          else: { kind: "deal", amount: 4 },
        },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn", once: true },
            ability: {
              kind: "triggered",
              trigger: { event: "unitKilled", filter: { in: { bound: "target" } } },
              effect: { kind: "channel", amount: 1, exhausted: true },
            },
          },
        },
      ],
    });
  });

  it("deals 4 with 6 runes and 7 with 7 runes", () => {
    const six = withRunes(6);
    cast(six.game, six.heavy);
    expect(six.game.state.cards[six.heavy]!.damage).toBe(4);

    const seven = withRunes(7);
    cast(seven.game, seven.heavy);
    expect(seven.game.state.cards[seven.heavy]!.damage).toBe(7);
  });

  it("channels 1 exhausted rune when the damaged unit dies this turn, and only for it", () => {
    const { game, heavy, small } = withRunes(0);
    cast(game, heavy);
    expect(game.state.cards[heavy]!.damage).toBe(4);
    // Killing another unit this turn does not trigger the delayed channel.
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(small!)) return [small!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", mindRune.id)).toHaveLength(0);

    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(heavy)) return [heavy];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", chimera.id)).toHaveLength(1);
    const channeled = namedIn(game, "p1", "base", mindRune.id);
    expect(channeled).toHaveLength(1);
    expect(game.state.cards[channeled[0]!]!.exhausted).toBe(true);
    expect(game.state.players.p1.runeDeck).toHaveLength(2);
  });

  it("channels immediately when the 4 damage itself kills the unit", () => {
    const game = makeGame(
      {
        p1: { hand: [strike.id, vengeance.id, vengeance.id], runeDeck: [mindRune.id, mindRune.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [unit!]);
    cast(game, unit!);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    const channeled = namedIn(game, "p1", "base", mindRune.id);
    expect(channeled).toHaveLength(1);
    expect(game.state.cards[channeled[0]!]!.exhausted).toBe(true);
  });

  it("only targets units at battlefields and rejects without one", () => {
    const baseOnly = makeGame({ p1: { hand: [strike.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => baseOnly.play(strike.id)).code).toBe("no_legal_targets");
  });
});
