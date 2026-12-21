/**
 * #1165: o fuzzer de intents legais (escolha uniforme entre `legalIntents`,
 * sem estado injetado) quebrava a conservação com Orianna: `standardMove` de
 * gear anexado (718.5.c) e recall de gear com anexos (323.6).
 */
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  DEFAULT_RULES,
  hashState,
  legalIntents,
  replay,
  SEATS,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { auditMatch, mulberry32 } from "./support/audit-deck";

const TRUSTED = { trusted: true } as const;

function fuzz(seed: number): { steps: number; hash: string } {
  const match = auditMatch(seed);
  if (match === undefined) throw new Error(`seed ${seed}: no legal deck could be generated`);
  const { config, defs } = match;
  const r = mulberry32(seed ^ 0x9e3779b9);
  const log: IntentInput[] = [];
  let state = createGame(config, defs, DEFAULT_RULES);
  while (state.status.kind !== "finished") {
    if (log.length >= 2_500) throw new Error(`seed ${seed}: unfinished after 2500 steps`);
    const legal = {
      p1: legalIntents(state, "p1", defs, DEFAULT_RULES, TRUSTED),
      p2: legalIntents(state, "p2", defs, DEFAULT_RULES, TRUSTED),
    };
    const acting = SEATS.filter((s) => legal[s].some((i) => i.type !== "concede"));
    if (
      acting.length === 2 &&
      (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
    )
      acting.splice(1);
    expect(acting).toHaveLength(1);
    const seat: Seat = acting[0]!;
    const options = legal[seat].filter((i) => i.type !== "concede");
    const intent = options[Math.floor(r() * options.length)]!;
    state = applyIntent(state, intent, defs, DEFAULT_RULES, TRUSTED).state;
    log.push(intent);
    assertConservation(state);
  }
  const replayed = replay(config, log, defs, DEFAULT_RULES).state;
  expect(hashState(replayed)).toBe(hashState(state));
  return { steps: log.length, hash: hashState(state) };
}

describe("legal-intents fuzz regressions (#1165)", () => {
  it("seed 310134 finishes conserved (attached unit gear Standard Move path)", () => {
    expect(fuzz(310134).steps).toBeGreaterThan(30);
  }, 120_000);

  it("seed 320397 finishes conserved (Cleanup recall carries Attachments)", () => {
    expect(fuzz(320397).steps).toBeGreaterThan(87);
  }, 120_000);
});
