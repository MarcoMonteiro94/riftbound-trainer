/**
 * Layer 1 — the rules engine. Pure TypeScript: given a state and an intent it
 * returns the next state. No React, Next, DB, network, clock or Math.random
 * (randomness comes from a seeded RNG carried in the state). ESLint enforces it.
 */
export * from "./types";
export * from "./rng";
export * from "./errors";
export * from "./intents";
export * from "./zones";
export * from "./conservation";
export * from "./runes";
export * from "./config";
export { drawCards, recycle, recycleInOrder } from "./deck";
export * from "./replacement";
export * from "./damage";
export * from "./combat-assignment";
export { createGame } from "./create-game";
export * from "./projection";
export * from "./labels";
export * from "./cleanup";
export * from "./layers";
export * from "./restrictions";
export * from "./keywords";
export * from "./tags";
export * from "./points";
export * from "./scoring";
export * from "./chain";
export * from "./turn";
export * from "./turn-counters";
export * from "./extra-turns";
export * from "./query";
export * from "./locations";
export * from "./battlefields";
export * from "./movement";
export * from "./standard-move";
export * from "./rune-abilities";
export * from "./play";
export { HIDE_COST, hideCostOptions } from "./hide";
export * from "./finalize";
export * from "./card-cost";
export * from "./costs";
export * from "./optional-keywords";
export * from "./additional-costs";
export * from "./rules";
export * from "./dsl";
export * from "./decisions";
export * from "./decision-kinds";
export * from "./combat";
export * from "./combat-damage";
export * from "./combat-resolution";
export {
  DEFAULT_SHOWDOWN_RULES,
  START_SHOWDOWN,
  beginShowdown,
  endShowdown,
  passFocusOn,
  stageShowdowns,
  startShowdown,
  type ShowdownContext,
  type ShowdownHook,
  type ShowdownRules,
} from "./showdown";
export { REDUCERS, type Reducer, type ReducerContext } from "./reducers";
export {
  applyIntent,
  checkIntent,
  type ApplyOptions,
  type ApplyResult,
  type CheckResult,
} from "./apply-intent";
export * from "./hash";
export {
  candidateIntents,
  legalIntents,
  legalIntentSteps,
  canonicalPayment,
} from "./legal-intents";
export { replay, type ReplayResult } from "./replay";
