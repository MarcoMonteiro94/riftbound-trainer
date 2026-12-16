import type { CardScript } from "../schema";

/**
 * "If you would channel runes, channel that many runes plus 1 exhausted rune
 * instead."
 */
export const SERAPHIC_WYVERN: CardScript = {
  name: "Seraphic Wyvern",
  abilities: [
    {
      id: "channelOneExtraExhaustedRune",
      kind: "replacement",
      event: "channelRunes",
      filter: {},
      condition: { kind: "eventPlayerIs", player: "you" },
      mode: "instead",
      replaceWith: [{ kind: "modifyEvent", extraExhaustedRunes: { add: 1 } }],
    },
  ],
};
