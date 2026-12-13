import type { CardScript } from "../schema";
import { PLAY_TO_OPEN_BATTLEFIELD } from "./play-to-open-battlefield";

/** "You may play me to an open battlefield." */
export const SNEAKY_DECKHAND: CardScript = {
  name: "Sneaky Deckhand",
  abilities: [PLAY_TO_OPEN_BATTLEFIELD],
};
