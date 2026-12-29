import { describe, expect, it } from "vitest";
import { legalIntents, type CardInstanceId, type IntentInput } from "@/lib/sim/engine";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
} from "../scripts/lot-336/helpers";

const rampage = def("Rampage");
const bodyRune = def("Body Rune");
const friendly = {
  id: "friendly-test",
  name: "Friendly Test",
  type: "unit" as const,
  domains: ["body" as const],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
};
const enemy = {
  id: "enemy-test",
  name: "Enemy Test",
  type: "unit" as const,
  domains: ["body" as const],
  energyCost: 0,
  powerCost: [],
  might: 4,
  tags: [],
};
const defs = defsOf(rampage, bodyRune, friendly, enemy);

function stage(options: {
  friendly?: number;
  enemy?: number;
  energy?: number;
  body?: number;
  runes?: boolean | number;
}) {
  const friendlyIds = Array<string>(options.friendly ?? 1).fill(friendly.id);
  const enemyIds = Array<string>(options.enemy ?? 1).fill(enemy.id);
  const game = makeGame(
    {
      p1: {
        hand: [rampage.id],
        base: friendlyIds,
        runes:
          typeof options.runes === "number"
            ? Array<string>(options.runes).fill(bodyRune.id)
            : options.runes
              ? Array<string>(3).fill(bodyRune.id)
              : [],
      },
      p2: { base: enemyIds },
    },
    defs,
  );
  setPool(game, options.energy ?? 0, options.body ? { body: options.body } : {});
  return game;
}

function rampageIntent(
  game: ReturnType<typeof stage>,
): Extract<IntentInput, { type: "playCard" }> | undefined {
  return legalIntents(game.state, "p1", game.defs).find(
    (intent): intent is Extract<IntentInput, { type: "playCard" }> =>
      intent.type === "playCard" &&
      game.state.cards[intent.cardId as CardInstanceId]?.defId === rampage.id,
  );
}

function drive(game: ReturnType<typeof stage>, pay: boolean) {
  for (let guard = 0; guard < 8; guard += 1) {
    const d = game.state.pendingDecision;
    if (d === null) return;
    if (d.kind === "yesNo") game.decide(pay);
    else if (d.kind === "chooseObjects") {
      const options = d.options as readonly CardInstanceId[];
      game.decide([options[0]!]);
    } else throw new Error(`unexpected ${d.kind}`);
  }
  throw new Error("too many decisions");
}

describe("#1539: Rampage with 2+ friendly units or 2+ enemy units", () => {
  for (const friendlyCount of [1, 2, 3]) {
    for (const enemyCount of [1, 2]) {
      it(`is playable with ${friendlyCount} friendly and ${enemyCount} enemy units, full pool`, () => {
        const game = stage({ friendly: friendlyCount, enemy: enemyCount, energy: 3, body: 1 });
        expect(rampageIntent(game)).toBeDefined();
        game.play(rampage.id);
        drive(game, false);
        expect(game.state.chain.items.length).toBeGreaterThan(0);
        resolveAll(game);
        expect(game.state.runePools.p1.energy).toBe(0);
        expect(game.state.runePools.p1.power.body).toBe(1);
      });

      it(`is playable with ${friendlyCount} friendly and ${enemyCount} enemy units via payWith`, () => {
        const game = stage({ friendly: friendlyCount, enemy: enemyCount, runes: true });
        const intent = rampageIntent(game);
        expect(intent).toBeDefined();
        expect(intent && "payWith" in intent ? intent.payWith?.length : 0).toBe(3);
        game.apply(intent!);
        drive(game, false);
        resolveAll(game);
        expect(game.state.runePools.p1.energy).toBe(0);
      });
    }
  }

  it("charges 3 Energy + 1 Body and gives +2 Might with Yes", () => {
    const game = stage({ friendly: 2, enemy: 2, energy: 3, body: 1 });
    game.play(rampage.id);
    drive(game, true);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body).toBe(0);
    // Friendly 3 + 2 = 5 Might deals 5 to enemy (4 dies) and enemy's 4 to friendly.
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
    const [survivor] = namedIn(game, "p1", "base", friendly.id);
    expect(game.state.cards[survivor!]!.damage).toBe(4);
  });

  it("charges only 3 Energy with No and gives no +2 Might", () => {
    const game = stage({ friendly: 2, enemy: 2, energy: 3, body: 1 });
    game.play(rampage.id);
    drive(game, false);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body).toBe(1);
    expect(namedIn(game, "p1", "trash", friendly.id)).toHaveLength(1);
    const [survivor] = namedIn(game, "p2", "base", enemy.id);
    expect(game.state.cards[survivor!]!.damage).toBe(3);
  });

  it("with payWith and Body available, Yes pays 3 Energy + 1 Body with 2+ targets", () => {
    const game = stage({ friendly: 2, enemy: 2, runes: 4 });
    const intent = rampageIntent(game);
    expect(intent).toBeDefined();
    expect(intent && "payWith" in intent ? intent.payWith?.length : 0).toBe(3);
    game.apply(intent!);
    drive(game, true);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body).toBe(0);
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
  });

  it("does not ask when Body is unavailable", () => {
    const game = stage({ friendly: 2, enemy: 2, energy: 3, body: 0 });
    game.play(rampage.id);
    drive(game, true);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("is rejected without asking anything when 3 Energy cannot be paid (358.5)", () => {
    for (const energy of [0, 2]) {
      const game = stage({ friendly: 2, enemy: 2, energy, body: 1 });
      expect(rampageIntent(game)).toBeUndefined();
      expect(rejectionOf(() => game.play(rampage.id)).code).toBe("cannot_pay_cost");
      expect(game.state.pendingDecision).toBeNull();
    }
  });
});
