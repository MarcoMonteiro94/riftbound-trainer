import type { CardScript } from "../schema";

/**
 * "While I'm at a battlefield, players only channel 1 rune at the start of
 * their Channel Phase." A passive on the battlefield caps each player's
 * Channel Phase (`channelLimit`, 315.3.b).
 */
export const SANDSTONE_CHIMERA: CardScript = {
  name: "Sandstone Chimera",
  abilities: [
    {
      id: "capChannelPhase",
      kind: "passive",
      condition: {
        kind: "source",
        filter: { type: "unit", location: "battlefield" },
      },
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "channelLimit", amount: 1 },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: { kind: "channelLimit", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
