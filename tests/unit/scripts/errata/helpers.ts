export * from "../lot-330/helpers";

import type { CardDefinition } from "@/lib/sim/engine";

/** A free reaction spell with a probe script, to hit units from the test. */
export function probe(name: string, step: unknown): { def: CardDefinition; script: unknown } {
  const id = name.toLowerCase().replaceAll(" ", "-");
  return {
    def: {
      id,
      name,
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      keywords: [{ id: "reaction" }],
    },
    script: { name, abilities: [], effect: step },
  };
}
