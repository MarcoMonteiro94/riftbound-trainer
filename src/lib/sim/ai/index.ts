/**
 * The AI layer: bots that play a seat through the same door as a human (a
 * projected view and the legal intents), and a bot-against-bot runner. Pure
 * like the engine: no React, DB, clock or Math.random. It imports `engine`,
 * `scripts` and `cards`; `client` imports it.
 */
export * from "./bot";
export { randomBot } from "./random-bot";
export { playMatch, type MatchResult, type PlayMatchOptions } from "./play-match";
export {
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
  type HeuristicWeights,
} from "./heuristic";
export {
  determinize,
  DeterminizeError,
  poolFromConfig,
  type DeterminizePool,
  type SeatPool,
} from "./determinize";
export {
  DEFAULT_EXPLORATION,
  DEFAULT_ROLLOUT_DEPTH,
  evaluate,
  mctsBot,
  type MctsBotOptions,
} from "./mcts";
