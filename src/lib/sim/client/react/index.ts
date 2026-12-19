/**
 * React bindings of the client driver: `MatchProvider` and the match hooks,
 * plus the UI helpers derived from the legal intents (re-exported). Kept out of `client/index.ts`
 * so non-React code (bot, tests, scripts) can import the controller alone.
 */
export * from "./match-context";
export * from "./online";
export * from "../derive";
