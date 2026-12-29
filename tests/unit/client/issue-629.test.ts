import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";

// #629: cenários do board para três interações propostas por um jogador. As regras citadas
// (Core Rules, riftlens.pages.dev/rules) estão em cada teste; onde não há ruling publicado, o
// comentário diz a interpretação adotada.
type Controller = ReturnType<typeof createScenarioController>;
type Play = Extract<IntentInput, { type: "playCard" }>;

const nameOf = (c: Controller, id: string) =>
  c.defs[c.getState().cards[id as CardInstanceId]!.defId]!.name;
const handNames = (c: Controller, seat: "p1" | "p2") =>
  c.getState().players[seat].hand.map((id) => nameOf(c, id));
const play = (c: Controller, seat: "p1" | "p2", name: string): Play =>
  c
    .legalIntents(seat)
    .find((i): i is Play => i.type === "playCard" && nameOf(c, i.cardId) === name)!;
const must = (c: Controller, intent: IntentInput) => {
  const r = c.dispatch(intent);
  expect(r.ok, JSON.stringify(r)).toBe(true);
};
/** Both seats pass Priority until the Chain is empty or a decision is pending. */
function settle(c: Controller) {
  for (
    let i = 0;
    i < 12 && c.getState().chain.items.length > 0 && !c.getState().pendingDecision;
    i += 1
  ) {
    const seat = c.getState().chain.priority!;
    must(c, { type: "passPriority", seat });
  }
}
const mightOf = (c: Controller, id: string) =>
  getMight(c.getState(), c.defs, id as CardInstanceId, DEFAULT_RULES.effectProviders);
const pick = (c: Controller, answer: unknown) => {
  const d = c.getState().pendingDecision!;
  must(c, { type: "decide", seat: d.seat, decisionId: d.id, answer });
};

describe("tideturner-gust scenario (#629.1)", () => {
  const start = () => {
    const c = createScenarioController("tideturner-gust");
    const unit = c.getState().battlefields[1]!.units[0]!;
    return { c, unit };
  };

  it("Gust on the chosen friendly unit: it goes home, Tideturner has nobody to swap with and stays in the Base", () => {
    // 383.2/355.8: the unit was a valid choice when the trigger was put on the Chain; Gust
    // resolves first (LIFO) and returns it. No ruling covers the lost partner: nothing moves.
    const { c, unit } = start();
    must(c, play(c, "p1", "Tideturner"));
    pick(c, [unit]);
    must(c, { type: "passPriority", seat: "p1" });
    must(c, play(c, "p2", "Gust"));
    settle(c);
    const s = c.getState();
    expect(s.chain.items).toHaveLength(0);
    expect(s.battlefields[1]!.units).toEqual([]);
    expect(handNames(c, "p1")).toContain("a-unit-2");
    expect(s.players.p1.base.some((id) => nameOf(c, id) === "Tideturner")).toBe(true);
    expect(s.players.p2.trash.some((id) => nameOf(c, id) === "Gust")).toBe(true);
  });

  it("without a response the two units swap places", () => {
    const { c, unit } = start();
    must(c, play(c, "p1", "Tideturner"));
    pick(c, [unit]);
    settle(c);
    const s = c.getState();
    expect(s.battlefields[1]!.units.map((id) => nameOf(c, id))).toEqual(["Tideturner"]);
    expect(s.players.p1.base).toContain(unit);
  });

  it("Tideturner in the Base is not a legal Gust target (it is not at a battlefield)", () => {
    const { c, unit } = start();
    must(c, play(c, "p1", "Tideturner"));
    pick(c, [unit]);
    must(c, { type: "passPriority", seat: "p1" });
    const targets = c.legalIntents("p2").filter((i) => i.type === "playCard");
    expect(targets.length).toBeGreaterThan(0);
    must(c, play(c, "p2", "Gust"));
    // Gust's only legal target was the unit at the battlefield, so it bound without asking.
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("replays deterministically", () => {
    const run = () => {
      const { c, unit } = start();
      must(c, play(c, "p1", "Tideturner"));
      pick(c, [unit]);
      must(c, { type: "passPriority", seat: "p1" });
      must(c, play(c, "p2", "Gust"));
      settle(c);
      return hashState(c.getState());
    };
    expect(run()).toBe(run());
  });
});

describe("hidden-astral-heron scenario (#629.2)", () => {
  const start = () => {
    const c = createScenarioController("hidden-astral-heron");
    const s = c.getState();
    const heron = s.battlefields[1]!.units[0]!;
    return { c, heron, face: s.battlefields[1]!.facedown! };
  };
  const reveal = (c: Controller, face: string) =>
    c.legalIntents("p1").find((i): i is Play => i.type === "playCard" && i.cardId === face)!;

  it("starts with the Heron at the battlefield and the Hidden card playable from the Facedown Zone", () => {
    const { c, heron, face } = start();
    expect(c.getState().turn).toMatchObject({ number: 5, turnPlayer: "p1" });
    expect(nameOf(c, heron)).toBe("Astral Heron");
    expect(nameOf(c, face)).toBe("Block");
    expect(reveal(c, face)).toBeDefined();
  });

  it("bounce on the Heron in response: the source is read at resolution (420.4.a), so no trigger and no discount", () => {
    // 420.4.a: the Heron's Play Effect triggers only when the spell finishes resolving. By then
    // Star-Crossed has already returned the Heron to hand, so the source is no longer at a
    // battlefield and the ability does not trigger.
    const { c, heron, face } = start();
    must(c, reveal(c, face));
    if (c.getState().pendingDecision) pick(c, [heron]);
    expect(c.getState().chain.items.some((i) => i.kind === "ability")).toBe(false);
    must(c, { type: "passPriority", seat: c.getState().chain.priority! });
    must(c, play(c, "p2", "Star-Crossed"));
    while (c.getState().pendingDecision) {
      const d = c.getState().pendingDecision!;
      pick(c, d.options.length > 0 ? [d.options[0]] : []);
    }
    settle(c);
    const s = c.getState();
    expect(s.chain.items).toHaveLength(0);
    expect(handNames(c, "p1")).toContain("Astral Heron");
    expect(s.battlefields[1]!.units).not.toContain(heron);
    expect(s.delayed.length).toBe(0);
  });

  it("playing from the Facedown Zone counts as playing a card (811.1.c.3), so the Heron triggers after resolution", () => {
    const { c, face } = start();
    must(c, reveal(c, face));
    if (c.getState().pendingDecision) pick(c, [c.getState().battlefields[1]!.units[0]!]);
    expect(c.getState().chain.items.some((i) => i.kind === "ability")).toBe(false);
    // 420.4.a: both pass to resolve the spell; only then the Heron's trigger goes on the Chain.
    must(c, { type: "passPriority", seat: c.getState().chain.priority! });
    must(c, { type: "passPriority", seat: c.getState().chain.priority! });
    expect(c.getState().chain.items.some((i) => i.kind === "ability")).toBe(true);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { c, heron, face } = start();
      must(c, reveal(c, face));
      if (c.getState().pendingDecision) pick(c, [heron]);
      settle(c);
      return hashState(c.getState());
    };
    expect(run()).toBe(run());
  });
});

describe("hall-discipline-defy scenario (#629.3, 420.4.a)", () => {
  const start = () => createScenarioController("discipline-response");
  const unitOf = (c: Controller) => c.getState().battlefields[1]!.units[0]!;
  const pass = (c: Controller) =>
    must(c, { type: "passPriority", seat: c.getState().chain.priority! });
  const resolveDiscipline = (c: Controller) => {
    pass(c); // p2 completes the passes (p1 already passed): Discipline resolves, then the Hall asks p1
  };

  it("starts before resolution: Discipline is on the Chain and the opponent holds Priority with Defy legal", () => {
    const c = start();
    const s = c.getState();
    expect(s.pendingDecision).toBeNull();
    expect(s.chain.items).toHaveLength(1);
    expect(s.chain.items[0]).toMatchObject({ kind: "card", controller: "p1" });
    expect(s.chain.priority).toBe("p2");
    expect(
      c.legalIntents("p2").some((i) => i.type === "playCard" && nameOf(c, i.cardId) === "Defy"),
    ).toBe(true);
    expect(mightOf(c, unitOf(c))).toBe(2);
  });

  it("Defy on Discipline: the Countered spell does nothing and triggers no Hall ability of its own (426.1.b, 420.4.a.1)", () => {
    const c = start();
    const handBefore = c.getState().players.p1.hand.length;
    const unit = unitOf(c);
    must(c, play(c, "p2", "Defy"));
    settle(c);
    // Defy itself is a spell: its resolution triggers the Hall once, asking p2 (the spell's player).
    expect(c.getState().pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    pick(c, false);
    settle(c);
    const s = c.getState();
    expect(s.chain.items).toHaveLength(0);
    expect(s.pendingDecision).toBeNull();
    expect(s.players.p1.trash.some((id) => nameOf(c, id) === "Discipline")).toBe(true);
    expect(s.players.p2.trash.some((id) => nameOf(c, id) === "Defy")).toBe(true);
    expect(s.players.p1.hand.length).toBe(handBefore);
    expect(mightOf(c, unit)).toBe(2);
  });

  it("without Defy, Discipline resolves first and then the Hall asks; accepting gives +2 then +1", () => {
    const c = start();
    const handBefore = c.getState().players.p1.hand.length;
    const unit = unitOf(c);
    expect(c.getState().pendingDecision).toBeNull();
    resolveDiscipline(c);
    expect(c.getState().pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(c.getState().chain.items.map((i) => i.kind)).toEqual(["ability"]);
    pick(c, true);
    settle(c);
    expect(c.getState().players.p1.hand.length).toBe(handBefore + 1);
    expect(mightOf(c, unit)).toBe(5);
  });

  it("declining the Hall leaves only Discipline's +2", () => {
    const c = start();
    const unit = unitOf(c);
    resolveDiscipline(c);
    pick(c, false);
    settle(c);
    expect(mightOf(c, unit)).toBe(4);
  });

  it("the hall-discipline-defy fixture starts after Discipline resolved, with the Hall prompt", () => {
    const c = createScenarioController("hall-discipline-defy");
    const s = c.getState();
    expect(s.turn).toMatchObject({ number: 3, turnPlayer: "p1", phase: "main" });
    expect(s.chain.items.map((i) => i.kind)).toEqual(["ability"]);
    expect(s.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
  });

  it("replays deterministically", () => {
    const run = () => {
      const c = start();
      must(c, play(c, "p2", "Defy"));
      settle(c);
      return hashState(c.getState());
    };
    expect(run()).toBe(run());
  });
});
