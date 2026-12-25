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
  BOT_LEVELS,
  CLASSIC_MASTER,
  createArenaBot,
  createBot,
  createPracticeBot,
  isArenaLevel,
  isBotLevel,
  PLANNER_STRENGTH,
  PRACTICE_MASTER,
  type ArenaLevel,
  LEVEL_BUDGETS,
  LEVEL_ROLLOUT_DEPTH,
  LEVEL_NOISE,
  LEVEL_TIME_BUDGETS,
  type BotLevel,
  type CreateBotOptions,
} from "./levels";
export {
  createHeuristicBot,
  type HeuristicBotOptions,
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
export {
  createTurnPlanner,
  DEFAULT_TURN_PLANNER_WEIGHTS,
  TURN_PLANNER_BUDGETS,
  type TurnPlanner,
  type TurnPlannerDecision,
  type TurnPlannerFallback,
  type TurnPlannerOptions,
  type TurnPlannerPause,
  type TurnPlannerWeights,
} from "./turn-planner";
