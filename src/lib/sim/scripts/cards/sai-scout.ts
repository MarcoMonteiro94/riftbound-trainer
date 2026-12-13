import type { CardScript } from "../schema";
import { PLAY_TO_OPEN_BATTLEFIELD } from "./play-to-open-battlefield";

/**
 * "[Vision]. You may play me to an open battlefield.": Vision is the engine's Play Effect
 * (817.1.b: look at the top card of the Main Deck, you may recycle it).
 */
export const SAI_SCOUT: CardScript = {
  name: "Sai Scout",
  abilities: [PLAY_TO_OPEN_BATTLEFIELD],
  keywords: [{ id: "vision" }],
};
