/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { numberPayment, yesNoQuestion } from "@/lib/sim/client/decision";
import { projectState } from "@/lib/sim/engine";
import { first, game, R, VS, type G } from "../engine/fixtures/hand-game";

/**
 * #1400 (CR 204.3.a, 430.3, 357.1.a): o custo pago na resolução aceita runas
 * (e outras habilidades de Add com [Reaction]) na hora. Cada carta é jogada da
 * mão, com o Rune Pool vazio, só com intents legais.
 */

const emptyPool = (g: G, seat: "p1" | "p2") => {
  const pool = g.pool(seat);
  return (
    pool.energy + pool.universal + Object.values<number>(pool.power).reduce((a, b) => a + b, 0)
  );
};

/** Passa e responde o que não interessa até a pergunta que cobra um custo de runa. */
function untilAsked(g: G, answer: (d: any) => unknown = first) {
  for (let n = 0; n < 60; n++) {
    const d = g.s.pendingDecision;
    if (d && "cost" in d.params) return d;
    if (d?.kind === "assignCombatDamage")
      g.apply(g.legal(d.seat).find((i) => i.type === "decide")!);
    else if (d) g.decide(answer(d));
    else if (!g.pass()) return null;
  }
  throw new Error("untilAsked loop");
}

const yesIntent = (g: G) =>
  g
    .legal(g.s.pendingDecision!.seat)
    .find((i: any) => i.type === "decide" && i.answer === true) as any;

const names = (g: G, seat: "p1" | "p2", name: string) => g.ids(seat, "all", name);

/** p1 com uma Sergeant exhausted num battlefield e o Portal na mão. */
function portalScene(extra: { runes?: string | string[] } = {}) {
  const g = game({ hand: ["Portable Portal"], runes: extra.runes ?? R.body }).start();
  g.ready_for("p1", undefined, 9);
  const a = g.put("p1", VS);
  g.to("p1", a, 0);
  g.turns(2);
  const b = g.put("p1", VS, 0);
  g.ready_for("p1", "Portable Portal");
  g.play("p1", "Portable Portal", 0);
  return { g, b };
}

describe("payToDo pays with runes at resolution (#1400)", () => {
  it("Portable Portal: asks with an empty pool, and yes recycles a rune and readies the unit", () => {
    const { g, b } = portalScene();
    // A unidade entrou neste turno: exhausted.
    expect(g.c(b).exhausted).toBe(true);
    const asked = untilAsked(g, (d) => (d.kind === "chooseObjects" ? [b] : first(d)));
    expect(asked?.params.cost).toEqual({ energy: 0, power: ["body"] });
    expect(emptyPool(g, "p1")).toBe(0);
    expect(yesIntent(g).payWith).toHaveLength(1);
    const runes = g.runes("p1").length;
    g.decide(true);
    g.settle();
    expect(g.runes("p1")).toHaveLength(runes - 1);
    expect(g.c(b).exhausted).toBe(false);
  });

  it("Portable Portal: yes without a payment and with an empty pool is refused", () => {
    const { g, b } = portalScene();
    const d = untilAsked(g, (x) => (x.kind === "chooseObjects" ? [b] : first(x)))!;
    expect(() => g.apply({ type: "decide", seat: "p1", decisionId: d.id, answer: true })).toThrow(
      /Rune Pool/,
    );
  });

  it("Portable Portal: no rune can pay [body], so nothing is asked and nothing changes", () => {
    const { g, b } = portalScene({ runes: R.order });
    const asked = untilAsked(g, (d) => (d.kind === "chooseObjects" ? [b] : first(d)));
    expect(asked).toBeNull();
    expect(g.c(b).exhausted).toBe(true);
  });

  it("Guards!: pays [order] with a rune to ready the token", () => {
    const g = game({ hand: ["Guards!"], runes: R.order }).start();
    g.ready_for("p1", "Guards!", 6);
    g.play("p1", "Guards!");
    expect(untilAsked(g)).not.toBeNull();
    expect(emptyPool(g, "p1")).toBe(0);
    g.decide(true);
    g.settle();
    const [token] = names(g, "p1", "Sand Soldier");
    expect(g.c(token!).exhausted).toBe(false);
  });

  it("Reckless Innovator: pays [chaos] with a rune to draw 1", () => {
    const g = game({ hand: ["Reckless Innovator"], runes: R.chaos }).start();
    g.ready_for("p1", undefined, 6);
    const u = g.put("p1", "Reckless Innovator", "base", (d: any) => first(d));
    g.turns(2);
    const hand = g.hand("p1");
    g.move("p1", [u], 0);
    const d = untilAsked(g, (x) => (x.kind === "chooseMode" ? [x.options[1]] : first(x)));
    expect(d?.params.cost).toEqual({ energy: 0, power: ["chaos"] });
    g.decide(true);
    g.settle();
    expect(g.hand("p1")).toBe(hand + 1);
  });

  it("Emperor's Dais: pays [1] with a rune to return the unit and play a Sand Soldier", () => {
    const g = game({ fields: "Emperor's Dais", runes: R.order }).start();
    g.ready_for("p1", undefined, 4);
    const u = g.put("p1", VS);
    g.turns(2);
    const ready = g.ready("p1");
    g.move("p1", [u], 0);
    expect(untilAsked(g)).not.toBeNull();
    expect(emptyPool(g, "p1")).toBe(0);
    g.decide(true);
    g.settle(first);
    expect(g.ready("p1")).toBe(ready - 1);
    expect(names(g, "p1", "Sand Soldier")).toHaveLength(1);
  });

  it("Blood Rose: pays [1] with a rune to gain 1 XP", () => {
    const g = game({ hand: ["Blood Rose"], runes: R.body }).start();
    g.ready_for("p1", undefined, 6);
    g.put("p1", "Blood Rose");
    g.ready_for("p1", VS, 8);
    g.play("p1", VS, "base");
    expect(untilAsked(g)).not.toBeNull();
    const ready = g.ready("p1");
    g.decide(true);
    g.settle();
    expect(g.xp("p1")).toBe(1);
    expect(g.ready("p1")).toBe(ready - 1);
  });

  it("Rebuttal: its controller, the opponent, pays with their own runes", () => {
    const g = game(
      { hand: ["Discipline"], runes: R.calm },
      { hand: ["Rebuttal"], runes: [R.mind, R.chaos] },
    ).start();
    const u = g.put("p1", VS);
    g.ready_for("p1", "Discipline", 6);
    g.play("p1", "Discipline");
    if (g.s.pendingDecision) g.decide([u]);
    g.apply({ type: "passPriority", seat: "p1" });
    g.play("p2", "Rebuttal");
    const d = untilAsked(g, (x) => (x.kind === "chooseObjects" ? [x.options[0]] : first(x)))!;
    expect(d.seat).toBe("p2");
    expect(emptyPool(g, "p2")).toBe(0);
    // Quem não paga não vê opções nem runas do pagamento.
    const seen = projectState(g.s, "p1").pendingDecision!;
    expect(seen.options).not.toContain(true);
    expect(seen.params).not.toHaveProperty("payWith");
    const mine = g.runes("p1").length;
    const theirs = g.runes("p2").length;
    g.decide(true);
    expect(g.runes("p2")).toHaveLength(theirs - 1);
    expect(g.runes("p1")).toHaveLength(mine);
  });

  it("Bullet Time: 'pay any amount' counts every rune that can still pay", () => {
    const g = game({ hand: ["Bullet Time"], runes: [R.body, R.chaos] }, { runes: R.order }).start();
    g.ready_for("p2", VS, 6);
    const e = g.put("p2", VS);
    g.to("p2", e, 0);
    g.ready_for("p1", "Bullet Time", 6);
    g.play("p1", "Bullet Time");
    const d = untilAsked(g, (x) => (x.kind === "chooseObjects" ? [g.bf(0)] : first(x)))!;
    expect(d.kind).toBe("chooseNumber");
    // Cada runa na Base ainda recicla por 1 Power, exhausted ou não.
    expect(d.params.max).toBe(g.runes("p1").length);
    expect(numberPayment(d, 4)).toBe("You pay 4 Power of any domain.");
    const runes = g.runes("p1").length;
    g.decide(4);
    g.settle();
    expect(g.runes("p1")).toHaveLength(runes - 4);
    expect(g.loc(e)).toBe("gone");
  });

  it("Hextech Anomaly: pays Power with runes to add Energy", () => {
    const g = game({ hand: ["Hextech Anomaly"], runes: R.mind }).start();
    g.ready_for("p1", undefined, 6);
    g.put("p1", "Hextech Anomaly");
    g.turns(2);
    g.activate("p1", "Hextech Anomaly");
    const d = untilAsked(g)!;
    expect(d.params.max).toBe(g.runes("p1").length);
    const runes = g.runes("p1").length;
    g.decide(2);
    expect(g.runes("p1")).toHaveLength(runes - 2);
    expect(g.pool("p1").energy).toBe(2);
  });

  it("Ancient Henge: pays Energy with runes to add rainbow Power", () => {
    const g = game({ hand: ["Ancient Henge"], runes: R.body }).start();
    g.ready_for("p1", undefined, 8);
    g.put("p1", "Ancient Henge");
    g.turns(2);
    g.activate("p1", "Ancient Henge");
    const d = untilAsked(g)!;
    expect(d.params.max).toBe(g.ready("p1"));
    const ready = g.ready("p1");
    g.decide(3);
    expect(g.ready("p1")).toBe(ready - 3);
    expect(g.pool("p1").universal).toBe(3);
  });

  it("Dancing Grenade: the unit's controller pays [rainbow] with a rune to play it again", () => {
    const g = game({ hand: ["Dancing Grenade"], runes: R.fury }, { runes: R.order }).start();
    g.ready_for("p2", VS, 6);
    const e = g.put("p2", VS);
    g.ready_for("p1", "Dancing Grenade", 6);
    g.play("p1", "Dancing Grenade");
    const d = untilAsked(g, (x) => (x.kind === "chooseObjects" ? [e] : first(x)))!;
    expect(d.seat).toBe("p2");
    const runes = g.runes("p2").length;
    g.decide(true);
    expect(g.runes("p2")).toHaveLength(runes - 1);
  });
});

/** p1 com a Legend Sett, `buffed` Sergeants com buff, na vez de p1 com Cull the Weak. */
function settScene(runes: string[] = [R.body, R.order]) {
  const g = game({
    legend: "Sett - The Boss",
    hand: ["Pit Rookie", "Cull the Weak"],
    runes,
  }).start();
  g.ready_for("p1", undefined, 10);
  const u = g.put("p1", VS);
  g.put("p1", "Pit Rookie", "base", [u]);
  g.ready_for("p1", "Cull the Weak", 10);
  g.play("p1", "Cull the Weak");
  return { g, u };
}

const chooseUnit = (u: string) => (d: any) => (d.options.includes(u) ? [u] : first(d));
const legendExhausted = (g: G) => g.c(g.s.players.p1.legendZone[0]!).exhausted;

/** p1 com um Pit Rookie com buff (Might 3) e uma Falling Star (3 de dano) já jogada nele. */
function starScene(runes: string[]) {
  const g = game({
    legend: "Sett - The Boss",
    hand: ["Pit Rookie", "Falling Star"],
    runes,
  }).start();
  g.ready_for("p1", undefined, 10);
  const other = g.put("p1", VS);
  const u = g.put("p1", "Pit Rookie");
  g.put("p1", "Pit Rookie", "base", [u]);
  g.ready_for("p1", "Falling Star", 10);
  let picks = 0;
  const target = (d: any) => [picks++ === 0 ? u : other].filter((id) => d.options.includes(id));
  g.play("p1", "Falling Star");
  return { g, u, target };
}

/** Duas Sergeants com buff num battlefield, p1 com `left` runas, e p2 ataca. */
function combatScene(left: number) {
  const g = game(
    { legend: "Sett - The Boss", hand: ["Pit Rookie"], runes: [R.body] },
    { runes: R.order },
  ).start();
  g.ready_for("p2", VS, 10);
  const big = [g.put("p2", VS), g.put("p2", VS), g.put("p2", VS)];
  g.ready_for("p1", undefined, 10);
  const units = [g.put("p1", VS), g.put("p1", VS)];
  for (const u of units) g.put("p1", "Pit Rookie", "base", [u]);
  g.turns(2);
  g.move("p1", units, 0);
  g.settle();
  // Na própria vez, p1 recicla runas até sobrarem `left` (o pool esvazia no fim do turno).
  while (g.runes("p1").length > left) {
    g.apply({
      type: "activateRune",
      seat: "p1",
      runeId: g.runes("p1")[0] as never,
      ability: "recycle",
    });
  }
  g.turns(1);
  expect(emptyPool(g, "p1")).toBe(0);
  g.move("p2", big, 0);
  return g;
}

describe("optional replacements with a rune cost (#1400)", () => {
  it("Sett: a spell kill asks with an empty pool and yes recycles a rune", () => {
    const { g, u } = settScene();
    const d = untilAsked(g, chooseUnit(u))!;
    expect(d.params.cost).toEqual({ energy: 0, power: ["C"] });
    expect(emptyPool(g, "p1")).toBe(0);
    expect(d.params.replacementTarget).toEqual({ id: u, name: "Vanguard Sergeant" });
    expect(d.params.replacementSave).toBe(true);
    expect(yesNoQuestion(d)).toBe(
      "Pay 1 Body or Order Power to save Vanguard Sergeant with Sett - The Boss?",
    );
    const seen = projectState(g.s, "p2").pendingDecision!;
    expect(seen.params).toEqual({ replacement: true });
    // #1414: o oponente não recebe a pergunta, o nome nem o pagamento.
    expect(JSON.stringify(seen)).not.toContain("Vanguard Sergeant");
    expect(JSON.stringify(seen)).not.toContain("Body or Order");
    const runes = g.runes("p1").length;
    g.decide(true);
    g.settle();
    expect(g.runes("p1")).toHaveLength(runes - 1);
    expect(names(g, "p1", VS)).toHaveLength(1);
    expect(g.buff(names(g, "p1", VS)[0]!)).toBe(0);
    expect(legendExhausted(g)).toBe(true);
  });

  it("Sett: a unit saved from damage comes back healed", () => {
    const { g, u, target } = starScene([R.fury, R.fury, R.body, R.order]);
    expect(untilAsked(g, target)?.params.replacement).toBe(true);
    g.decide(true);
    expect(untilAsked(g, target)).toBeNull();
    expect(g.loc(u)).toBe("p1.base");
    expect(g.c(u).damage ?? 0).toBe(0);
    expect(g.c(u).exhausted).toBe(true);
  });

  it("Sett: a Fury rune cannot pay [C] of Body and Order, so nothing is asked", () => {
    const { g, u, target } = starScene([R.fury]);
    expect(untilAsked(g, target)).toBeNull();
    expect(names(g, "p1", "Pit Rookie")).toHaveLength(1);
    expect(g.c(u)).toBeUndefined();
  });

  it("Sett: declining lets the unit die and pays nothing", () => {
    const { g, u } = settScene();
    untilAsked(g, chooseUnit(u));
    const runes = g.runes("p1").length;
    g.decide(false);
    g.settle();
    expect(g.runes("p1")).toHaveLength(runes);
    expect(names(g, "p1", VS)).toHaveLength(0);
  });

  it("Sett: two units die at once in combat, one rune saves one", () => {
    const g = combatScene(1);
    const d = untilAsked(g)!;
    expect(d.seat).toBe("p1");
    expect(g.runes("p1")).toHaveLength(1);
    g.decide(true);
    // A segunda morte não pergunta: não há mais runa nem Legend ready.
    expect(untilAsked(g)).toBeNull();
    expect(g.runes("p1")).toHaveLength(0);
    expect(names(g, "p1", VS)).toHaveLength(1);
  });

  it("Sett: with no rune left, nothing is asked and both units die", () => {
    const g = combatScene(0);
    expect(untilAsked(g)).toBeNull();
    expect(names(g, "p1", VS)).toHaveLength(0);
    expect(legendExhausted(g)).toBe(false);
  });

  it("Unlicensed Armory: the delayed replacement pays [fury] with a rune", () => {
    const g = game({
      hand: ["Unlicensed Armory", "Cull the Weak", "Daring Poro"],
      runes: [R.fury, R.order],
    }).start();
    g.ready_for("p1", undefined, 8);
    g.put("p1", "Unlicensed Armory");
    const u = g.put("p1", VS);
    g.ready_for("p1", "Cull the Weak", 8);
    g.activate("p1", "Unlicensed Armory");
    g.settle(chooseUnit(u), chooseUnit(u));
    g.play("p1", "Cull the Weak");
    expect(untilAsked(g, chooseUnit(u))).not.toBeNull();
    g.decide(true);
    g.settle();
    expect(names(g, "p1", VS)).toHaveLength(1);
  });

  it("Altar of Blood: the dying unit's controller pays three rainbow with runes", () => {
    const g = game({ fields: "Altar of Blood", runes: R.body }, { runes: R.order }).start();
    g.ready_for("p1", undefined, 8);
    const u = g.put("p1", VS);
    g.to("p1", u, 0);
    g.ready_for("p2", VS, 8);
    const e = [g.put("p2", VS), g.put("p2", VS)];
    g.turns(2);
    g.move("p2", e, 0);
    const d = untilAsked(g)!;
    expect(d.seat).toBe("p1");
    const runes = g.runes("p1").length;
    g.decide(true);
    // As unidades de p2 também morrem: p2 responde pela dele.
    g.settle(
      (x: any) => (x.seat === "p2" ? false : first(x)),
      () => false,
    );
    expect(g.runes("p1")).toHaveLength(runes - 3);
    expect(names(g, "p1", VS)).toHaveLength(1);
  });
});

describe("how the runes pay (#1400)", () => {
  it("an exhausted rune still recycles for Power", () => {
    const { g, b } = portalScene();
    untilAsked(g, (d) => (d.kind === "chooseObjects" ? [b] : first(d)));
    // O Portal e a Sergeant exauriram runas: o pagamento recicla uma delas.
    const exhausted = g.runes("p1").filter((id) => g.c(id).exhausted);
    expect(exhausted.length).toBeGreaterThan(0);
    const [entry] = yesIntent(g).payWith;
    expect(entry).toMatchObject({ ability: "recycle" });
    expect(exhausted).toContain(entry.runeId);
  });

  it("a Gold gear token pays when no rune has the domain", () => {
    const g = game({ hand: ["Reckless Innovator", "Portable Portal"], runes: R.chaos }).start();
    g.ready_for("p1", undefined, 6);
    const r = g.put("p1", "Reckless Innovator", "base", (d: any) => first(d));
    g.turns(2);
    g.move("p1", [r], 0);
    g.settle((d: any) => (d.kind === "chooseMode" ? [d.options[0]] : first(d)));
    const [gold] = names(g, "p1", "Gold");
    expect(gold).toBeDefined();
    g.turns(2);
    const b = g.put("p1", VS, 0);
    g.ready_for("p1", "Portable Portal");
    g.play("p1", "Portable Portal", 0);
    expect(untilAsked(g, (d) => (d.kind === "chooseObjects" ? [b] : first(d)))).not.toBeNull();
    expect(yesIntent(g).payWith).toEqual([{ sourceId: gold, abilityId: "add" }]);
    g.decide(true);
    g.settle();
    expect(g.c(b).exhausted).toBe(false);
    expect(names(g, "p1", "Gold")).toHaveLength(0);
  });
});
