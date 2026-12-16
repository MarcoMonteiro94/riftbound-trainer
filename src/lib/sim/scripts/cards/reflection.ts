import type { CardScript } from "../schema";

/** Reflection token: "I become a copy of something when played. I don't get that card's play effects." Done by the token step (`copyFrom`), not by an ability. */
export const REFLECTION_TOKEN: CardScript = {
  name: "Reflection",
  abilities: [],
};
