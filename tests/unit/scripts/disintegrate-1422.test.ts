import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, hashState, projectState, replay } from "@/lib/sim/engine";
import { game, R, type G } from "../engine/fixtures/hand-game";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./lot-323/helpers";
import { driveWith } from "./lot-330/helpers";

/**
 * #1422: "If this kills it, do this: draw 1" (Disintegrate) is the condition
 * of a Reflexive Trigger (388.2, 388.3). It only holds when the unit dies in
 * the Cleanup, after the player's replacement choice; a death replaced by
 * Sett - The Boss or Unlicensed Armory does not draw.
 */

function passUntilQuestion(g: G) {
  for (let n = 0; n < 80; n++) {
    if (g.s.pendingDecision !== null) return g.s.pendingDecision;
    if (!g.pass()) break;
  }
  throw new Error(`No decision asked; log=${g.log.slice(-5).join(" | ")}`);
}

function settleChain(g: G) {
  for (let n = 0; n < 80 && g.s.chain.items.length > 0; n++) {
    if (g.s.pendingDecision !== null) {
      throw new Error(
        `Unexpected decision ${JSON.stringify(g.pending())} during settlement; ` +
          `log=${g.log.slice(-5).join(" | ")}`,
      );
    }
    g.pass();
  }
}

function settGame() {
  const g = game({
    legend: "Sett - The Boss",
    hand: ["Pit Rookie", "Daring Poro", "Disintegrate"],
    runes: [R.fury, R.fury, R.body, R.order],
  }).start();
  const poro = g.put("p1", "Daring Poro");
  g.put("p1", "Pit Rookie", "base", [poro]);
  expect(g.buff(poro)).toBe(1);
  g.to("p1", poro, 0);
  g.ready_for("p1", "Disintegrate", 4);
  return { g, poro };
}

function armoryGame() {
  const g = game({
    legend: "Sett - The Boss",
    hand: ["Unlicensed Armory", "Daring Poro", "Disintegrate", "Vanguard Sergeant"],
    runes: [R.fury, R.fury, R.body, R.order],
  }).start();
  const poro = g.put("p1", "Daring Poro");
  const armor = g.put("p1", "Unlicensed Armory");
  g.to("p1", poro, 0);
  g.ready_for("p1", "Disintegrate", 6);
  const discard = g.ids("p1", "hand", "Vanguard Sergeant")[0]!;
  g.activate("p1", "Unlicensed Armory");
  for (let n = 0; n < 4 && g.s.pendingDecision !== null; n++) {
    const d = g.s.pendingDecision;
    if (d.kind !== "chooseObjects") throw new Error(`Unexpected decision ${d.kind}`);
    const options = d.options as string[];
    const pick = options.includes(discard) ? discard : options.includes(poro) ? poro : options[0]!;
    g.decide([pick]);
  }
  g.settle();
  expect(g.s.replacements.some((r) => r.script?.ability.id === "nextDeathPayFuryRecall")).toBe(
    true,
  );
  return { g, poro, armor };
}

describe("Disintegrate after a paid replacement (#1422)", () => {
  it("Sett - The Boss saves the buffed unit: it returns to the Base and no one draws", () => {
    const { g, poro } = settGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    const question = passUntilQuestion(g);
    expect(question).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(question.params).toMatchObject({
      replacement: true,
      replacementSource: "Sett - The Boss",
    });
    g.decide(true);
    settleChain(g);
    expect(g.loc(poro)).toBe("p1.base");
    expect(g.c(poro).exhausted).toBe(true);
    expect(g.buff(poro)).toBe(0);
    expect(g.trash("p1")).not.toContain("Daring Poro");
    expect(g.hand("p1")).toBe(handBefore - 1);
  });

  it("Sett - The Boss declined: the unit dies and Disintegrate draws 1", () => {
    const { g, poro } = settGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    const question = passUntilQuestion(g);
    expect(question).toMatchObject({ kind: "yesNo", seat: "p1" });
    g.decide(false);
    settleChain(g);
    expect(g.c(poro)).toBeUndefined();
    expect(g.trash("p1")).toContain("Daring Poro");
    expect(g.hand("p1")).toBe(handBefore);
  });

  it("Unlicensed Armory saves the unit paying [fury]: it returns to the Base and no one draws", () => {
    const { g, poro } = armoryGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    const question = passUntilQuestion(g);
    expect(question).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(question.params).toMatchObject({
      replacement: true,
      replacementSource: "Unlicensed Armory",
    });
    g.decide(true);
    settleChain(g);
    expect(g.loc(poro)).toBe("p1.base");
    expect(g.c(poro).exhausted).toBe(true);
    expect(g.trash("p1")).not.toContain("Daring Poro");
    expect(g.hand("p1")).toBe(handBefore - 1);
  });

  it("Unlicensed Armory declined: the unit dies and Disintegrate draws 1", () => {
    const { g, poro } = armoryGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    const question = passUntilQuestion(g);
    expect(question).toMatchObject({ kind: "yesNo", seat: "p1" });
    g.decide(false);
    settleChain(g);
    expect(g.c(poro)).toBeUndefined();
    expect(g.trash("p1")).toContain("Daring Poro");
    expect(g.hand("p1")).toBe(handBefore);
  });
});

function normalGame() {
  const g = game(
    {
      legend: "Diana - Scorn of the Moon",
      hand: ["Daring Poro", "Disintegrate"],
      runes: [R.fury, R.body, R.order],
    },
    { hand: ["Premonition"], runes: [R.mind] },
  ).start();
  const poro = g.put("p1", "Daring Poro");
  g.to("p1", poro, 0);
  g.ready_for("p1", "Disintegrate", 4);
  return { g, poro };
}

describe("Disintegrate on a normal lethal death (#1422)", () => {
  it("the draw waits in its own Reflexive Trigger on the Chain and the opponent can respond first", () => {
    const { g, poro } = normalGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    expect(g.s.chain.items).toHaveLength(1);
    g.pass();
    g.pass();
    expect(g.c(poro)).toBeUndefined();
    expect(g.s.chain.items).toHaveLength(1);
    expect(g.s.chain.items[0]).toMatchObject({ kind: "ability", origin: "triggered" });
    expect(g.hand("p1")).toBe(handBefore - 1);
    expect(g.s.chain.priority).toBe("p1");
    g.pass();
    expect(g.s.chain.priority).toBe("p2");
    expect(g.canPlay("p2", "Premonition")).toBe(true);
    const p2HandBefore = g.hand("p2");
    g.play("p2", "Premonition");
    expect(g.s.chain.items).toHaveLength(2);
    expect(g.hand("p1")).toBe(handBefore - 1);
    settleChain(g);
    expect(g.s.chain.items).toHaveLength(0);
    expect(g.hand("p2")).toBe(p2HandBefore - 1 + 3);
    expect(g.hand("p1")).toBe(handBefore);
  });

  it("a Prevent makes the hit non-lethal: no Reflexive Trigger and no draw", () => {
    const g = game({
      legend: "Diana - Scorn of the Moon",
      hand: ["Daring Poro", "Ki Barrier", "Disintegrate"],
      runes: [R.fury, R.body, R.order],
    }).start();
    const poro = g.put("p1", "Daring Poro");
    g.to("p1", poro, 0);
    g.ready_for("p1", "Disintegrate", 6);
    const handBefore = g.hand("p1");
    g.play("p1", "Ki Barrier");
    if (g.s.pendingDecision !== null) g.decide([poro]);
    g.settle();
    expect(g.c(poro).damage).toBe(0);
    g.play("p1", "Disintegrate");
    g.settle();
    expect(g.c(poro)).toBeDefined();
    expect(g.c(poro).damage).toBe(0);
    expect(g.hand("p1")).toBe(handBefore - 2);
  });

  it("the unit leaves the board in response (Gust): the target is invalid and they draw nothing", () => {
    const g = game(
      {
        legend: "Diana - Scorn of the Moon",
        hand: ["Daring Poro", "Disintegrate"],
        runes: [R.fury, R.body, R.order],
      },
      { hand: ["Gust"], runes: [R.chaos] },
    ).start();
    const poro = g.put("p1", "Daring Poro");
    g.to("p1", poro, 0);
    g.ready_for("p1", "Disintegrate", 4);
    const handBefore = g.hand("p1");
    const porosBefore = g.ids("p1", "hand", "Daring Poro").length;
    g.play("p1", "Disintegrate");
    g.pass();
    expect(g.s.chain.priority).toBe("p2");
    expect(g.canPlay("p2", "Gust")).toBe(true);
    g.play("p2", "Gust");
    if (g.s.pendingDecision !== null) g.decide([poro]);
    settleChain(g);
    expect(g.s.chain.items).toHaveLength(0);
    expect(g.ids("p1", "hand", "Daring Poro")).toHaveLength(porosBefore + 1);
    expect(g.hand("p1")).toBe(handBefore);
  });
});

describe("two units die in the same Cleanup (#1422)", () => {
  it("only the unit Disintegrate killed satisfies the condition: draw 1, not 2", () => {
    const disintegrate = free("Disintegrate");
    const poro = free("Daring Poro");
    const filler = free("Demacian Diplomat");
    const defs = defsOf(disintegrate, poro, filler);
    const game = makeGame(
      {
        p1: { hand: [disintegrate.id], mainDeck: [filler.id, filler.id] },
        p2: { base: [poro.id, poro.id] },
      },
      defs,
    );
    const [target, other] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [target!, other!]);
    game.play(disintegrate.id);
    game.decide([target!]);
    // The other unit is lethally damaged before the resolution; both die in the same Cleanup.
    game.edit((draft) => {
      draft.cards[other!]!.damage = 2;
    });
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });
});

describe("projection while Sett asks, pays and Disintegrate draws (#1422)", () => {
  const rawHiddenIds = (g: G) => [...g.s.players.p1.hand, ...g.s.players.p1.mainDeck];
  const hiddenIdIn = (text: string, ids: readonly string[]) =>
    ids.filter((id) => new RegExp(`\\b${id}\\b`).test(text));

  it("the question, the payment and the draw do not leak hidden cards to the opponent", () => {
    const { g } = settGame();
    g.play("p1", "Disintegrate");
    passUntilQuestion(g);
    const during = projectState(g.s, "p2");
    expect(during.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [null, null],
      params: { replacement: true },
    });
    expect(during.pendingKillTriggers).toBeUndefined();
    expect(hiddenIdIn(JSON.stringify(during), rawHiddenIds(g))).toEqual([]);
    g.decide(true);
    settleChain(g);
    const paid = projectState(g.s, "p2");
    expect(paid.pendingDecision).toBeNull();
    expect(paid.pendingKillTriggers).toBeUndefined();
    expect(paid.chain.items).toHaveLength(0);
    expect(paid.players.p1.hand.every((id) => paid.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(true);
    expect(hiddenIdIn(JSON.stringify(paid), rawHiddenIds(g))).toEqual([]);
  });

  it("after declining the draw, the drawn card stays hidden from the opponent", () => {
    const { g } = settGame();
    const handBefore = g.hand("p1");
    g.play("p1", "Disintegrate");
    passUntilQuestion(g);
    g.decide(false);
    settleChain(g);
    expect(g.hand("p1")).toBe(handBefore);
    const view = projectState(g.s, "p2");
    expect(view.chain.items).toHaveLength(0);
    expect(view.pendingKillTriggers).toBeUndefined();
    expect(view.players.p1.hand).toHaveLength(g.hand("p1"));
    expect(view.players.p1.hand.every((id) => view.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(true);
    expect(hiddenIdIn(JSON.stringify(view), rawHiddenIds(g))).toEqual([]);
  });
});

describe("determinism and replay (#1422)", () => {
  it("the same seed and moves give the same final state, saved or declined", () => {
    for (const pay of [true, false]) {
      const run = () => {
        const { g } = settGame();
        g.play("p1", "Disintegrate");
        passUntilQuestion(g);
        g.decide(pay);
        settleChain(g);
        return g;
      };
      const first = run();
      const second = run();
      expect(hashState(first.s)).toBe(hashState(second.s));
      const replayed = replay(first.config, first.intents, first.defs).state;
      expect(hashState(replayed)).toBe(hashState(first.s));
    }
  });
});

describe("Alpha Strike: 'for each unit this kills' after a replacement (#1422)", () => {
  const alpha = free("Alpha Strike");
  const unit = free("Vanguard Sergeant");
  const poro = free("Daring Poro");
  const sett = free("Sett - The Boss");
  const defs = defsOf(alpha, unit, poro, sett);

  function alphaStrike(pay: boolean) {
    const game = makeGame(
      { p1: { hand: [alpha.id], base: [unit.id] }, p2: { legend: sett.id, base: [poro.id] } },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", unit.id);
    const [victim] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [attacker!]);
    placeAt(game, 0, "p2", [victim!]);
    game.edit((draft) => {
      draft.cards[victim!]!.counters = { buff: 1 };
      draft.runePools.p2.universal = 1;
    });
    game.play(alpha.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return pay;
      return [decision.options[0]!];
    });
    return { game, victim: victim! };
  }

  it("pays Sett - The Boss: the unit is saved and no XP is gained", () => {
    const { game, victim } = alphaStrike(true);
    expect(game.state.players.p2.base).toContain(victim);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });

  it("declines Sett - The Boss: the unit dies and 1 XP is gained", () => {
    const { game, victim } = alphaStrike(false);
    expect(game.state.cards[victim]).toBeUndefined();
    expect(game.state.players.p1.xp ?? 0).toBe(1);
  });
});

describe("Alpha Strike: two kills, replacement and order (#1422)", () => {
  const alpha = free("Alpha Strike");
  const attacker = free("Vanguard Sergeant");
  const poro = free("Daring Poro");
  const zhonya = free("Zhonya's Hourglass");
  const defs = defsOf(alpha, attacker, poro, zhonya);

  function setup(withZhonya: boolean) {
    const game = makeGame(
      {
        p1: { hand: [alpha.id], base: [attacker.id] },
        p2: { base: [poro.id, poro.id, ...(withZhonya ? [zhonya.id] : [])] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", attacker.id);
    const [a, b] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [unit!]);
    placeAt(game, 0, "p2", [a!, b!]);
    return { game, a: a!, b: b! };
  }

  function driveAlpha(game: ReturnType<typeof makeGame>, saveId?: string) {
    const asked: string[] = [];
    driveWith(game, (decision) => {
      asked.push(decision.kind);
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if ((decision.params as { action?: string }).action === "save") {
          return [saveId !== undefined && options.includes(saveId) ? saveId : options[0]!];
        }
        return [...options];
      }
      if (decision.kind === "distribute") {
        const targets = decision.options as readonly string[];
        const total = (decision.params as { total?: number }).total ?? 0;
        const each = Math.floor(total / targets.length);
        return Object.fromEntries(targets.map((id) => [id, each]));
      }
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
      return [decision.options[0]!];
    });
    return asked;
  }

  it("two kills gain 2 XP without an orderItems question", () => {
    const { game, a, b } = setup(false);
    game.play(alpha.id);
    const asked = driveAlpha(game);
    expect(game.state.cards[a]).toBeUndefined();
    expect(game.state.cards[b]).toBeUndefined();
    expect(game.state.players.p1.xp ?? 0).toBe(2);
    expect(asked).not.toContain("orderItems");
  });

  it("Zhonya's Hourglass saves one of the two: only the killed one gives XP", () => {
    const { game, a, b } = setup(true);
    game.play(alpha.id);
    driveAlpha(game, b);
    expect(game.state.cards[a]).toBeUndefined();
    expect(game.state.players.p2.base).toContain(b);
    expect(game.state.cards[b]!.damage).toBe(0);
    expect(game.state.players.p1.xp ?? 0).toBe(1);
  });
});

describe("Zhonya's Hourglass: which death a paid draw or XP counts (#1422)", () => {
  const disintegrate = free("Disintegrate");
  const poro = free("Daring Poro");
  const zhonya = free("Zhonya's Hourglass");
  const filler = free("Demacian Diplomat");
  const defs = defsOf(disintegrate, poro, zhonya, filler);

  function setup() {
    const game = makeGame(
      {
        p1: { hand: [disintegrate.id], mainDeck: [filler.id] },
        p2: { base: [zhonya.id, poro.id, poro.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", poro.id);
    const [, other] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [target!]);
    return { game, target: target!, other: other! };
  }

  function driveSave(game: ReturnType<typeof makeGame>, saveId: string) {
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if ((decision.params as { action?: string }).action === "save") {
          return [options.includes(saveId) ? saveId : options[0]!];
        }
        return [options[0]!];
      }
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
      return [decision.options[0]!];
    });
  }

  it("Zhonya's Hourglass saves the Disintegrate target: no draw", () => {
    const { game, target, other } = setup();
    game.play(disintegrate.id);
    game.edit((draft) => {
      draft.cards[other]!.damage = 2;
    });
    driveSave(game, target);
    expect(game.state.players.p2.base).toContain(target);
    expect(game.state.cards[other]).toBeUndefined();
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(0);
  });

  it("Zhonya's Hourglass saves the other unit: the Disintegrate target dies and draws 1", () => {
    const { game, target, other } = setup();
    game.play(disintegrate.id);
    game.edit((draft) => {
      draft.cards[other]!.damage = 2;
    });
    driveSave(game, other);
    expect(game.state.cards[target]).toBeUndefined();
    expect(game.state.players.p2.base).toContain(other);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });
});
