/** #1405: the errata of Zhonya's Hourglass: "heal that unit, exhaust it, and recall it". */

import { describe, expect, it } from "vitest";
import { def, defsOf, drive, free, makeGame, namedIn, only, placeAt, probe } from "./helpers";

const zhonya = free("Zhonya's Hourglass");
const poro = free("Daring Poro");
const ally = { ...poro, id: "ally", name: "Ally", might: 4 };
const gust = def("Gust");
const deck = Array<string>(8).fill(gust.id);
const hit = probe("Damage Probe", {
  kind: "deal",
  target: { type: "unit", controller: "friendly" },
  amount: 4,
});

function game(units: readonly string[]) {
  const result = makeGame(
    {
      p1: { hand: [hit.def.id], base: [zhonya.id, ...units], mainDeck: deck },
      p2: { mainDeck: deck },
    },
    defsOf(zhonya, poro, ally, gust, hit.def),
    [hit.script],
  );
  return result;
}

describe("Zhonya's Hourglass", () => {
  it("heals the damaged unit it saves", () => {
    const g = game(["ally"]);
    const id = only(g, "p1", "base", "ally");
    placeAt(g, 0, "p1", [id]);
    g.play(hit.def.id);
    drive(g);
    expect(g.state.cards[id]).toBeDefined();
    expect(g.state.cards[id]!.damage).toBe(0);
    expect(g.state.cards[id]!.exhausted).toBe(true);
    expect(g.state.players.p1.base).toContain(id);
    expect(namedIn(g, "p1", "trash", zhonya.id)).toHaveLength(1);
  });

  it("saves only one of two units dying together, chosen by their owner", () => {
    const g = game(["ally", "ally"]);
    const [first, second] = namedIn(g, "p1", "base", "ally");
    placeAt(g, 0, "p1", [first!, second!]);
    g.play(hit.def.id);
    const asked: string[] = [];
    for (let guard = 0; guard < 30; guard += 1) {
      const decision = g.state.pendingDecision;
      if (decision !== null) {
        expect(decision.seat).toBe("p1");
        asked.push(decision.kind);
        const options = (decision as { options: readonly string[] }).options;
        // The owner picks the second unit.
        const pick =
          options.find((option) => String(option).includes(String(second))) ?? options[0]!;
        g.decide(decision.kind === "orderItems" ? [...options].reverse() : ([pick] as never));
        continue;
      }
      if (g.state.chain.items.length === 0) break;
      g.passBoth();
    }
    expect(asked.length).toBeGreaterThan(0);
    expect(namedIn(g, "p1", "base", "ally")).toHaveLength(1);
    expect(namedIn(g, "p1", "trash", "ally")).toHaveLength(1);
    expect(g.state.cards[namedIn(g, "p1", "base", "ally")[0]!]!.damage).toBe(0);
  });
});
