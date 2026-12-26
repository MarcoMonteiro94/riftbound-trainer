import { describe, expect, it } from "vitest";
import { createTurnPlanner, PLANNER_STRENGTH } from "@/lib/sim/ai";
import { VALUE_FEATURES, valueFeatures, valueLogit } from "@/lib/sim/ai/value";
import { DEFAULT_VALUE_MODEL } from "@/lib/sim/ai/value-weights";
import { DEFAULT_RULES, type GameState } from "@/lib/sim/engine";
import { def, defsOf, makeGame, namedIn, placeAt } from "../scripts/lot-387/helpers";
import { playTurn, poolOf, POSITION_DEFS, POSITIONS } from "./position-bank";

const features = (state: GameState, seat: "p1" | "p2") =>
  valueFeatures(state, seat, POSITION_DEFS, DEFAULT_RULES);
const chance = (state: GameState) => valueLogit(features(state, "p1"), DEFAULT_VALUE_MODEL);

describe("learned position value (#1499)", () => {
  it("has one weight per feature", () => {
    const size = VALUE_FEATURES.length;
    expect(features(POSITIONS[0]!.setup().state, "p1")).toHaveLength(size);
    expect(DEFAULT_VALUE_MODEL.linear).toHaveLength(size + 1);
    for (const row of DEFAULT_VALUE_MODEL.hidden) expect(row).toHaveLength(size + 1);
    expect(DEFAULT_VALUE_MODEL.output).toHaveLength(DEFAULT_VALUE_MODEL.hidden.length);
  });

  it("does not read the opponent's hidden cards, only how many there are", () => {
    const game = POSITIONS[1]!.setup();
    game.edit((draft) => {
      const [held, hidden] = draft.players.p2.mainDeck.splice(0, 2);
      draft.players.p2.hand.push(held!);
      draft.battlefields[0]!.facedown = hidden!;
    });
    const unit = game.state.players.p2.base[0] ?? game.state.battlefields[0]!.units[0]!;
    const other = game.state.cards[unit]!.defId;
    const hiddenCards = [
      ...game.state.players.p2.hand,
      game.state.battlefields[0]!.facedown!,
      ...game.state.players.p2.mainDeck,
      ...game.state.players.p2.runeDeck,
    ];
    const seen = features(game.state, "p1");
    expect(seen[VALUE_FEATURES.indexOf("foeHand")]).toBeGreaterThan(0);
    expect(seen[VALUE_FEATURES.indexOf("foeFacedown")]).toBeGreaterThan(0);
    expect(hiddenCards.slice(0, 2).map((id) => game.state.cards[id]!.defId)).not.toContain(other);
    game.edit((draft) => {
      for (const id of hiddenCards) draft.cards[id]!.defId = other;
    });
    expect(features(game.state, "p1")).toEqual(seen);
  });

  it("rates a position higher with more points and lower with more points of the opponent", () => {
    const game = POSITIONS[0]!.setup();
    const level = chance(game.state);
    game.edit((draft) => {
      draft.players.p1.points = 6;
    });
    const ahead = chance(game.state);
    game.edit((draft) => {
      draft.players.p1.points = 0;
      draft.players.p2.points = 6;
    });
    expect(ahead).toBeGreaterThan(level);
    expect(chance(game.state)).toBeLessThan(level);
  });

  it("counts a Reaction in hand only while the ready runes still pay for it", () => {
    const guard = def("En Garde");
    const calm = def("Calm Rune");
    const reserve = (hand: string[], runes: string[], exhaustedRunes: string[] = []) => {
      const game = makeGame({ p1: { hand, runes, exhaustedRunes }, p2: {} }, defsOf(guard, calm));
      const all = valueFeatures(game.state, "p1", game.defs, DEFAULT_RULES);
      return all[VALUE_FEATURES.indexOf("reserve")];
    };
    expect(reserve([guard.id], [calm.id])).toBeGreaterThan(0);
    expect(reserve([guard.id], [], [calm.id])).toBe(0);
    expect(reserve([], [calm.id])).toBe(0);
  });

  // Situação das partidas Azir × Ivern: a unidade já conquistou e há três runas em pé, mas a
  // nota aprendida sozinha prefere guardar a carta e as runas (#822).
  it("the measured strength does not end the turn holding payable Equipment", () => {
    const sword = def("B.F. Sword");
    const brutalizer = def("Brutalizer");
    const order = def("Order Rune");
    const calm = def("Calm Rune");
    const unit = def("Vanguard Sergeant");
    for (const seed of [1, 2, 3]) {
      const game = makeGame(
        {
          p1: {
            hand: [brutalizer.id, brutalizer.id, sword.id],
            runes: [order.id, order.id, calm.id],
            exhaustedRunes: [calm.id],
            base: [unit.id],
          },
          p2: {},
        },
        defsOf(sword, brutalizer, order, calm, unit),
      );
      const [sergeant] = namedIn(game, "p1", "base", unit.id);
      placeAt(game, 1, "p1", [sergeant!]);
      game.edit((draft) => {
        draft.cards[sergeant!]!.exhausted = true;
      });
      const bot = createTurnPlanner({
        pool: poolOf(game),
        defs: game.defs,
        budget: 240,
        ...PLANNER_STRENGTH,
      });
      const { after } = playTurn(game, bot, seed);
      expect(after.players.p1.hand.length, `seed ${seed}`).toBeLessThan(3);
    }
  }, 60_000);

  it.each(POSITIONS.filter((position) => !position.pending))(
    "the planner with the learned value $name",
    (position) => {
      for (const seed of [1, 2, 3]) {
        const game = position.setup();
        const bot = createTurnPlanner({
          pool: poolOf(game),
          defs: POSITION_DEFS,
          budget: 240,
          value: DEFAULT_VALUE_MODEL,
          valueWeight: 0.5,
          attackCandidates: true,
        });
        const { before, after, sources } = playTurn(game, bot, seed);
        if (sources.length > 1) expect(sources).toContain("plan");
        expect(position.solved(before, after), `seed ${seed}`).toBe(true);
      }
    },
    60_000,
  );
});
