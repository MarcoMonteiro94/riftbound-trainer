/**
 * #599: um combate grande (Rumble × Lux, 8 contra 9 unidades) não pode levar
 * dezenas de segundos em `legalIntents`/`applyIntent`. Orçamentos do issue:
 * `legalIntents` < 200 ms e `applyIntent` < 100 ms por passo; a atribuição de
 * dano é validada em O(n) e não enumera distribuições.
 */
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  checkIntent,
  decisionKind,
  DEFAULT_RULES,
  legalIntents,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { defsOf, free, makeGame, placeAt } from "./lot-317/helpers";

const rumble = free("Rumble - Mechanized Menace");
const lux = free("Lux - Light of Demacia");
const jammer = free("Gem Jammer");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(rumble, lux, jammer, sergeant, poro);

/** Combate no battlefield 0: p1 ataca com 8 Gem Jammers, p2 defende com 5 Sergeants e 4 Poros. */
function bigCombat() {
  const game = makeGame(
    {
      p1: { legend: rumble.id, base: Array(8).fill(jammer.id) },
      p2: {
        legend: lux.id,
        base: [...Array(5).fill(sergeant.id), ...Array(4).fill(poro.id)],
      },
    },
    defs,
    [],
  );
  const attackers = [...game.state.players.p1.base];
  const defenders = [...game.state.players.p2.base];
  placeAt(game, 0, "p2", [...attackers, ...defenders]);
  game.edit((draft) => {
    draft.battlefields[0]!.contestedBy = "p1";
    draft.chain.priority = "p1";
    draft.showdown = {
      battlefield: draft.battlefields[0]!.card,
      kind: "combat",
      focus: "p1",
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: Object.fromEntries([
          ...attackers.map((id) => [id, "attacker"] as const),
          ...defenders.map((id) => [id, "defender"] as const),
        ]),
        step: "showdown",
      },
    };
  });
  return { game, attackers, defenders };
}

/** Menor de `runs` medições, depois de um aquecimento: o orçamento é do custo, não do ruído do CI. */
function best<T>(run: () => T, runs = 3): { ms: number; value: T } {
  let value = run();
  let ms = Infinity;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    value = run();
    ms = Math.min(ms, performance.now() - start);
  }
  return { ms, value };
}

describe("combate grande (#599)", () => {
  it("tem 6+ unidades de cada lado", () => {
    const { attackers, defenders } = bigCombat();
    expect(attackers.length).toBeGreaterThanOrEqual(6);
    expect(defenders.length).toBeGreaterThanOrEqual(6);
  });

  it("legalIntents < 200 ms e applyIntent < 100 ms em cada passo do combate", () => {
    const { game } = bigCombat();
    let state: GameState = game.state;
    let steps = 0;
    for (; steps < 12 && state.showdown?.combat !== undefined; steps++) {
      const seat = state.pendingDecision?.seat ?? state.showdown.focus ?? "p1";
      const legal = best(() => legalIntents(state, seat, game.defs));
      expect(legal.ms, `legalIntents no passo ${steps}`).toBeLessThan(200);
      const intent = legal.value.find((candidate) => candidate.type !== "concede");
      expect(intent, `passo ${steps}`).toBeDefined();
      const applied = best(() => applyIntent(state, intent!, game.defs));
      expect(applied.ms, `applyIntent no passo ${steps}`).toBeLessThan(100);
      state = applied.value.state;
    }
    expect(steps).toBeGreaterThan(2);
  });

  it("as respostas de assignCombatDamage já são legais: pular a simulação não muda a lista", () => {
    const { game } = bigCombat();
    let state: GameState = game.state;
    for (let i = 0; i < 12 && state.pendingDecision?.kind !== "assignCombatDamage"; i++) {
      const seat = state.pendingDecision?.seat ?? state.showdown?.focus ?? "p1";
      const next = legalIntents(state, seat, game.defs).find((c) => c.type !== "concede");
      if (next === undefined) break;
      state = applyIntent(state, next, game.defs).state;
    }
    const decision = state.pendingDecision;
    expect(decision?.kind).toBe("assignCombatDamage");
    expect(decisionKind(decision!.kind, DEFAULT_RULES).candidatesAreLegal).toBe(true);
    const offered = legalIntents(state, decision!.seat, game.defs);
    const checked = (intent: IntentInput) =>
      checkIntent(state, intent, game.defs, DEFAULT_RULES).ok;
    expect(offered.filter((intent) => intent.type === "decide").length).toBeGreaterThan(0);
    for (const intent of offered) expect(checked(intent), JSON.stringify(intent)).toBe(true);
  });
});
