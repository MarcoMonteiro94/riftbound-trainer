import { describe, expect, it } from "vitest";
import { projectState, type CardDefinition, type GameEvent } from "@/lib/sim/engine";
import { formatEvents } from "@/lib/sim/client/log";
import {
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
} from "../scripts/lot-325/helpers";

// #768: an optional effect with nothing valid to choose is skipped and logged;
// the log says which card returned to the hand.

const mayUnit: CardDefinition = {
  id: "may-test",
  name: "May Test",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const mayScript = {
  name: "May Test",
  abilities: [
    {
      id: "mayKill",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              filter: { type: "gear" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    },
  ],
};

function activate() {
  const game = makeGame({ p1: { base: [mayUnit.id] } }, defsOf(mayUnit), [mayScript]);
  const [unit] = namedIn(game, "p1", "base", mayUnit.id);
  const events: GameEvent[] = [];
  events.push(
    ...game.apply({ type: "activateAbility", seat: "p1", sourceId: unit!, abilityId: "mayKill" })
      .events,
  );
  for (let guard = 0; guard < 6 && game.state.chain.items.length > 0; guard += 1) {
    if (game.state.pendingDecision) break;
    events.push(...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events);
  }
  return { game, events };
}

describe("an optional effect with no valid choice (#768)", () => {
  it("is skipped without asking, and the log says so", () => {
    const { game, events } = activate();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(events.some((e) => e.kind === "optionalSkipped")).toBe(true);
    const lines = formatEvents(events, {
      view: projectState(game.state, "p1"),
      defs: game.defs,
      viewer: "p1",
    }).map((e) => e.text);
    expect(lines).toContain("May Test's optional effect was skipped: nothing valid to choose");
  });
});

describe("Emperor's Dais log (#768)", () => {
  it("names the unit that returned to the hand", () => {
    const dais = free("Emperor's Dais");
    const unit = free("Vanguard Sergeant");
    const game = makeGame({ p1: { base: [unit.id] } }, defsOf(dais, unit));
    becomeField(game, 0, "Emperor's Dais", null);
    const [mine] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    const events: GameEvent[] = [];
    const apply = game.apply;
    game.apply = (intent) => {
      const result = apply(intent);
      events.push(...result.events);
      return result;
    };
    conquerWith(game, [mine!], 0);
    for (let guard = 0; guard < 60; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision) {
        game.apply({
          type: "decide",
          seat: decision.seat,
          decisionId: decision.id,
          answer: decision.kind === "yesNo" ? true : [mine!],
        });
      } else if (game.state.chain.items.length > 0) {
        game.apply({ type: "passPriority", seat: game.state.chain.priority! });
      } else break;
    }
    const lines = formatEvents(events, {
      view: projectState(game.state, "p1"),
      defs: game.defs,
      viewer: "p1",
    }).map((e) => e.text);
    expect(lines).toContain("Vanguard Sergeant returned to your hand");
  });
});
