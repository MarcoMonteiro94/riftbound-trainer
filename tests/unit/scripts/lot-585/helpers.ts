export * from "../lot-553/helpers";

import type { CardDefinitionMap } from "@/lib/sim/engine";
import { makeGame553 } from "../lot-553/helpers";

/** Like `makeGame553`, also stripping the Scrap token's traits (already in `TOKEN_DEFINITIONS`). */
export function makeGame585(
  setup: Parameters<typeof makeGame553>[0],
  definitions: CardDefinitionMap,
  extraScripts: readonly unknown[] = [],
) {
  const scrap = definitions["token:Scrap"];
  const defs =
    scrap === undefined
      ? definitions
      : { ...definitions, "token:Scrap": { ...scrap, keywords: undefined, abilities: undefined } };
  return makeGame553(setup, defs, extraScripts);
}
