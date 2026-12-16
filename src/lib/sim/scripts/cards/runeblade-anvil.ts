import type { CardScript } from "../schema";

const banishTopAndPermit = (abilityId: string) => ({
  kind: "sequence" as const,
  steps: [
    { kind: "look" as const, amount: 1, bind: "top" },
    { kind: "banish" as const, target: { bound: "top" }, bind: "banished" },
    {
      kind: "createDelayed" as const,
      delayed: {
        window: { duration: "untilYourNextEndingPhase" as const },
        ability: {
          id: abilityId,
          kind: "passive" as const,
          effects: [
            {
              affects: { bound: "banished" },
              op: { kind: "permission" as const, fromZone: "banishment" as const },
              duration: "thisTurn" as const,
            },
          ],
        },
      },
    },
  ],
});

/**
 * "When you play this or when this leaves the board, banish the top card of
 * your Main Deck. Until your next Ending Phase, you may play that card. (You
 * still pay its costs.) :rb_energy_2: :rb_rune_fury:, :rb_exhaust:: Kill this."
 */
export const RUNEBLADE_ANVIL: CardScript = {
  name: "Runeblade Anvil",
  abilities: [
    {
      id: "onPlayBanishTop",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: banishTopAndPermit("mayPlayBanishedOnPlay"),
    },
    {
      id: "onLeaveBanishTop",
      kind: "triggered",
      trigger: { event: "leftBoard", filter: { self: true } },
      effect: banishTopAndPermit("mayPlayBanishedOnLeave"),
    },
    {
      id: "killSelf",
      kind: "activated",
      cost: { energy: 2, power: ["fury"], exhaustSelf: true },
      effect: { kind: "kill", target: "self" },
    },
  ],
};
