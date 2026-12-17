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

  it("bounce on the Heron in response: its trigger still resolves, and the next card is discounted", () => {
    // 383.2.a.1 (Sona example): the "if I'm at a battlefield" is part of the Trigger Condition.
    // It was true when the Hidden card was played, so the ability went on the Chain and still
    // resolves after the Heron is removed in reaction to it.
    const { c, heron, face } = start();
    must(c, reveal(c, face));
    if (c.getState().pendingDecision) pick(c, [heron]);
    const abilities = c.getState().chain.items.filter((i) => i.kind === "ability");
    expect(abilities).toHaveLength(1);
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
    expect(s.delayed.length).toBe(1);
  });

  it("playing from the Facedown Zone counts as playing a card (811.1.c.3), so the Heron triggers", () => {
    const { c, face } = start();
    must(c, reveal(c, face));
    if (c.getState().pendingDecision) pick(c, [c.getState().battlefields[1]!.units[0]!]);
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

describe("hall-discipline-defy scenario (#629.3)", () => {
  const start = () => createScenarioController("hall-discipline-defy");
  const unitOf = (c: Controller) => c.getState().battlefields[1]!.units[0]!;

  /** p1 accepts the Hall, passes, p2 plays Defy; the Hall also asks p2, who declines (no unit there). */
  function defyDiscipline(c: Controller) {
    pick(c, true);
    must(c, { type: "passPriority", seat: c.getState().chain.priority! });
    must(c, play(c, "p2", "Defy"));
    expect(c.getState().pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    pick(c, false);
    settle(c);
  }

  it("starts with Discipline on the Chain and the Hall asking its controller", () => {
    const c = start();
    expect(c.getState().pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(c.getState().chain.items.map((i) => i.kind)).toEqual(["card", "ability"]);
    expect(mightOf(c, unitOf(c))).toBe(2);
  });

  it("Defy on Discipline: the Hall trigger is already on the Chain and still gives +1 Might; Discipline does nothing", () => {
    // 383.3: the Hall's trigger was placed on the Chain when Discipline was played, before Defy.
    // 426.1.a: a countered card does nothing and goes to the Trash (no +2, no draw). 426.1.b only
    // stops *later* "was played" checks, so it does not pull back a trigger already on the Chain.
    // No ruling covers this exact pair: we keep the trigger.
    const c = start();
    const handBefore = c.getState().players.p1.hand.length;
    const unit = unitOf(c);
    defyDiscipline(c);
    const s = c.getState();
    expect(s.chain.items).toHaveLength(0);
    expect(s.players.p1.trash.some((id) => nameOf(c, id) === "Discipline")).toBe(true);
    expect(s.players.p2.trash.some((id) => nameOf(c, id) === "Defy")).toBe(true);
    expect(s.players.p1.hand.length).toBe(handBefore);
    expect(mightOf(c, unit)).toBe(3);
  });

  it("without Defy, Discipline resolves too: +2 Might on top of the Hall's +1, and draws 1", () => {
    const c = start();
    const handBefore = c.getState().players.p1.hand.length;
    const unit = unitOf(c);
    pick(c, true);
    settle(c);
    expect(c.getState().players.p1.hand.length).toBe(handBefore + 1);
    expect(mightOf(c, unit)).toBe(5);
  });

  it("declining the Hall leaves only Discipline's +2", () => {
    const c = start();
    const unit = unitOf(c);
    pick(c, false);
    settle(c);
    expect(mightOf(c, unit)).toBe(4);
  });

  it("replays deterministically", () => {
    const run = () => {
      const c = start();
      defyDiscipline(c);
      return hashState(c.getState());
    };
    expect(run()).toBe(run());
  });
});
