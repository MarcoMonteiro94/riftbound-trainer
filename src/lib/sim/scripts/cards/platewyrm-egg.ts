import type { CardScript } from "../schema";

/**
 * "This enters exhausted.
 * [Empower] — :rb_energy_1:, :rb_exhaust: (Pay the cost: Empower this. Use only if not Empowered.)
 * [Reaction][>] :rb_exhaust:: [Add] :rb_energy_1:. If this is [Empowered], [Add] :rb_energy_2: instead."
 *
 * The two Reaction Add abilities are conditional on the source's Empowered status; both resolve
 * immediately as Add abilities (401.2, 430.2).
 */
export const PLATEWYRM_EGG: CardScript = {
  name: "Platewyrm Egg",
  abilities: [
    {
      id: "enterExhausted",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: true }],
    },
    {
      id: "addOneEnergy",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
    {
      id: "addTwoEnergyEmpowered",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      condition: { kind: "sourceEmpowered" },
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 2 },
    },
  ],
  keywords: [{ id: "empower", value: { energy: 1, exhaustSelf: true } }],
};
