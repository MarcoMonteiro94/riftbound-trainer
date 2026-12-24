/**
 * Layer 3 — the client driver. Holds the match (config + intent log),
 * dispatches player actions and, later, exposes hooks for the UI. The only sim
 * layer that may use React; the controller itself is pure TypeScript.
 */
export * from "./match-controller";
export * from "./online-controller";
export * from "./online/series-state";
export * from "./sideboard-draft";
export * from "./scenarios";
export * from "./auto-pay";
export * from "./derive";
export * from "./table-view";
export * from "./feedback";
export * from "./combat";
export * from "./seat-names";
export * from "./hot-seat";
export * from "./practice-decks";
export * from "./decision";
export * from "./auto-play";
export * from "./bot-protocol";
export * from "./bot-runner";
export * from "./paced-runner";
export * from "./auto-resolve-pacer";
export * from "./match-store";
export * from "./tutorial";
export * from "./tutorial-store";
