export * from "../lot-573/helpers";

import { spellDef } from "../lot-351/helpers";

/** A free spell that deals 1 damage to the one unit the caster picks. */
export const pingSpell = spellDef("lot589-ping", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "victim" },
    { kind: "deal", target: { bound: "victim" }, amount: 1 },
  ],
});
