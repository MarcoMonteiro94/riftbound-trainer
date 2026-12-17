import { describe, expect, it } from "vitest";
import { produce } from "immer";
import { allEffects, DEFAULT_RULES } from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";
import { DECK_DEFS } from "./fixtures/decks";

/** #599: `allEffects` guarda o resultado só para estados congelados (imutáveis). */
describe("allEffects (cache por estado congelado)", () => {
  const state = buildState({});
  const defs = DECK_DEFS;
  const providers = DEFAULT_RULES.effectProviders;

  it("devolve a mesma lista para o mesmo estado congelado", () => {
    const frozen = produce(state, () => {});
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(allEffects(frozen, defs, providers)).toBe(allEffects(frozen, defs, providers));
  });

  it("recalcula para um estado novo e nunca guarda um estado mutável", () => {
    const next = produce(state, (draft) => {
      draft.seq += 1;
    });
    expect(allEffects(next, defs, providers)).not.toBe(allEffects(state, defs, providers));
    const loose = { ...next, effects: [...next.effects] };
    expect(allEffects(loose, defs, providers)).not.toBe(allEffects(loose, defs, providers));
  });

  it("o resultado guardado é imutável: quem tentar alterá-lo falha alto", () => {
    const frozen = produce(state, () => {});
    expect(Object.isFrozen(allEffects(frozen, defs, providers))).toBe(true);
  });
});
