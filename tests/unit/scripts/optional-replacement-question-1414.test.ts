/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #1414: a pergunta de uma substituição opcional nomeia a unidade atingida e
 * o resultado (salvar, ou aplicar a carta), com o cartão que substitui, e
 * distingue unidades de mesmo nome que morrem juntas. Percorre as
 * substituições opcionais do catálogo com intents reais.
 */
import { describe, expect, it } from "vitest";
import { yesNoQuestion } from "@/lib/sim/client/decision";
import { first, game, R, VS, type G } from "../engine/fixtures/hand-game";

/** Passa e responde até abrir; devolve as perguntas de substituição vistas. */
function questions(g: G, answer: (decision: any) => unknown = first) {
  const asked: { readonly seat: string; readonly question: string; readonly decision: any }[] = [];
  for (let n = 0; n < 300; n++) {
    const decision = g.s.pendingDecision;
    if (decision) {
      if (decision.kind === "yesNo" && decision.params.replacement === true) {
        asked.push({
          seat: decision.seat,
          question: yesNoQuestion(decision),
          decision,
        });
      }
      if (decision.kind === "assignCombatDamage") {
        const legal = g.legal(decision.seat).filter((intent: any) => intent.type === "decide");
        g.apply(legal[0]!);
      } else {
        g.decide(answer(decision));
      }
    } else if (!g.pass()) {
      return asked;
    }
  }
  throw new Error("questions loop");
}

describe("optional replacement questions (#1414)", () => {
  it("Sett - The Boss names the unit saved with the card and its rules", () => {
    const g = game({
      legend: "Sett - The Boss",
      hand: ["Pit Rookie", "Pit Rookie", "Cull the Weak"],
      runes: [R.body, R.order],
    }).start();
    g.ready_for("p1", "Pit Rookie", 4);
    const firstRookie = g.put("p1", "Pit Rookie");
    g.put("p1", "Pit Rookie", "base", [firstRookie]);
    g.ready_for("p1", "Cull the Weak", 6);
    g.play("p1", "Cull the Weak");
    const asked = questions(g, (decision) => {
      if (decision.kind === "chooseObjects")
        return decision.options.includes(firstRookie) ? [firstRookie] : first(decision);
      if (decision.kind === "yesNo") return false;
      return first(decision);
    });
    const p1 = asked.filter((entry) => entry.seat === "p1");
    expect(p1).toHaveLength(1);
    expect(p1[0]!.question).toBe(
      "Pay 1 Body or Order Power to save Pit Rookie with Sett - The Boss?",
    );
    expect(p1[0]!.decision.params.replacementTarget).toEqual({
      id: firstRookie,
      name: "Pit Rookie",
    });
    expect(p1[0]!.decision.params.replacementSave).toBe(true);
  });

  it("Altar of Blood saves the dying unit of a Combat", () => {
    const g = game(
      { fields: "Altar of Blood", runes: R.body },
      { hand: ["Dune Drake"], runes: R.order },
    ).start();
    g.ready_for("p1", undefined, 8);
    const unit = g.put("p1", VS);
    g.ready_for("p2", "Dune Drake", 8);
    const attackers = [g.put("p2", "Dune Drake"), g.put("p2", "Dune Drake")];
    g.turns(2);
    g.to("p1", unit, 0);
    if (g.s.turn.turnPlayer !== "p2") g.end();
    g.move("p2", attackers, 0);
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    const mine = asked.filter((entry) => entry.seat === "p1");
    expect(mine.map((entry) => entry.question)).toEqual([
      "Pay 3 Power of any domain to save Vanguard Sergeant with Altar of Blood?",
    ]);
  });

  it("Unlicensed Armory names the protected unit", () => {
    const g = game({
      hand: ["Unlicensed Armory", "Cull the Weak", "Daring Poro"],
      runes: [R.fury, R.order],
    }).start();
    g.ready_for("p1", undefined, 8);
    g.put("p1", "Unlicensed Armory");
    const unit = g.put("p1", VS);
    g.ready_for("p1", "Cull the Weak", 8);
    g.activate("p1", "Unlicensed Armory");
    const pick = (decision: any) =>
      decision.kind === "chooseObjects" && decision.options.includes(unit)
        ? [unit]
        : first(decision);
    g.settle(pick, pick);
    g.play("p1", "Cull the Weak");
    const asked = questions(g, (decision) => {
      if (decision.kind === "chooseObjects")
        return decision.options.includes(unit) ? [unit] : first(decision);
      if (decision.kind === "yesNo") return false;
      return first(decision);
    });
    expect(asked.map((entry) => entry.question)).toContain(
      "Pay 1 Fury Power to save Vanguard Sergeant with Unlicensed Armory?",
    );
  });

  it("Mordekaiser - Twice Slain names itself as the unit saved", () => {
    const g = game({
      hand: ["Mordekaiser - Twice Slain", "Daring Poro", "Vengeance"],
      runes: [R.fury, R.order],
    }).start();
    g.ready_for("p1", "Mordekaiser - Twice Slain", 8);
    // Declina [Accelerate] para a unidade entrar exhausted.
    const mordekaiser = g.put("p1", "Mordekaiser - Twice Slain", "base", false);
    g.put("p1", "Daring Poro");
    g.ready_for("p1", "Vengeance", 6);
    g.play("p1", "Vengeance");
    const asked = questions(g, (decision) => {
      if (decision.kind === "chooseObjects")
        return decision.options.includes(mordekaiser) ? [mordekaiser] : first(decision);
      if (decision.kind === "yesNo") return false;
      return first(decision);
    });
    expect(asked.map((entry) => entry.question)).toEqual(["Save Mordekaiser - Twice Slain?"]);
  });

  it("Entrenched Boar names the unit entering ready", () => {
    const g = game({ hand: ["Entrenched Boar"], runes: R.calm }).start();
    g.ready_for("p1", "Entrenched Boar", 4);
    g.play("p1", "Entrenched Boar");
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    expect(asked.map((entry) => entry.question)).toEqual(["Have Entrenched Boar enter ready?"]);
  });

  it("Zilean - Time Mage keeps the sentence without a unit (the event is a token)", () => {
    const g = game({ hand: ["Zilean - Time Mage", "Iterative Design"], runes: R.mind }).start();
    g.ready_for("p1", "Zilean - Time Mage", 6);
    const zilean = g.put("p1", "Zilean - Time Mage");
    g.to("p1", zilean, 0);
    g.ready_for("p1", "Iterative Design", 4);
    g.play("p1", "Iterative Design");
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    expect(asked.map((entry) => entry.question)).toEqual([
      "Apply the replacement effect from Zilean - Time Mage?",
    ]);
  });

  it("Heimerdinger - Academy Instructor keeps the sentence without a unit", () => {
    const g = game({
      hand: ["Heimerdinger - Academy Instructor", "Iterative Design"],
      runes: R.order,
    }).start();
    g.ready_for("p1", "Heimerdinger - Academy Instructor", 8);
    const heimerdinger = g.put("p1", "Heimerdinger - Academy Instructor");
    g.to("p1", heimerdinger, 0);
    g.ready_for("p1", "Iterative Design", 4);
    g.play("p1", "Iterative Design");
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    expect(asked.map((entry) => entry.question)).toEqual([
      "Apply the replacement effect from Heimerdinger - Academy Instructor?",
    ]);
  });

  it("two same-name units dying together get their own #1 and #2 in the questions", () => {
    const g = game(
      { fields: "Altar of Blood", runes: R.body },
      { hand: ["Dune Drake"], runes: R.order },
    ).start();
    g.ready_for("p1", undefined, 10);
    const firstUnit = g.put("p1", VS);
    const secondUnit = g.put("p1", VS);
    g.ready_for("p2", "Dune Drake", 8);
    const attackers = [g.put("p2", "Dune Drake"), g.put("p2", "Dune Drake")];
    g.turns(2);
    g.to("p1", firstUnit, 0);
    g.to("p1", secondUnit, 0);
    if (g.s.turn.turnPlayer !== "p2") g.end();
    g.move("p2", attackers, 0);
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    const mine = asked.filter((entry) => entry.seat === "p1");
    expect(mine.map((entry) => entry.question)).toEqual([
      "Pay 3 Power of any domain to save Vanguard Sergeant #1 with Altar of Blood?",
      "Pay 3 Power of any domain to save Vanguard Sergeant #2 with Altar of Blood?",
    ]);
    expect(mine.map((entry) => entry.decision.params.replacementTarget.id)).toEqual([
      firstUnit,
      secondUnit,
    ]);
  });

  it("numbers same-name dying units only within the same controller", () => {
    const g = game({ fields: "Altar of Blood", runes: R.body }, { runes: R.order }).start();
    g.ready_for("p1", undefined, 8);
    const mine = g.put("p1", VS);
    g.to("p1", mine, 0);
    g.ready_for("p2", VS, 8);
    const theirs = [g.put("p2", VS), g.put("p2", VS)];
    g.turns(2);
    g.move("p2", theirs, 0);
    const asked = questions(g, (decision) => (decision.kind === "yesNo" ? false : first(decision)));
    expect(asked.filter((entry) => entry.seat === "p1").map((entry) => entry.question)).toEqual([
      "Pay 3 Power of any domain to save Vanguard Sergeant with Altar of Blood?",
    ]);
    expect(asked.filter((entry) => entry.seat === "p2").map((entry) => entry.question)).toEqual([
      "Pay 3 Power of any domain to save Vanguard Sergeant with Altar of Blood?",
    ]);
  });
});
