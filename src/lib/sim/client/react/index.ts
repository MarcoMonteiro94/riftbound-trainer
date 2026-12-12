/**
 * React bindings of the client driver: `MatchProvider`, the match hooks and
 * the UI helpers derived from the legal intents. Kept out of `client/index.ts`
 * so non-React code (bot, tests, scripts) can import the controller alone.
 */
export * from "./match-context";
export * from "./derive";
