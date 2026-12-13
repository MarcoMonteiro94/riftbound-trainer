/**
 * Token characteristics from Core Rules 187. These definitions are not deck entries.
 * Recruit, Sprite and Gold copy the Riftcodex prints; the others are written by hand
 * from the texts that play them (the catalog has no print). The keywords an effect
 * names ("with [Deflect]", "with [Temporary]" on a Sprite aside) are not part of the
 * definition: the `keywords` of `playToken` grants them (184.3). Shadow Clone's attack
 * ability and the Reflection copy (446) wait for their own issues.
 */
import type { CardDefinition, CardDefinitionMap } from "../engine";
import { tokenDefinitionId, type PlayableTokenName } from "../engine/dsl/token";

type Characteristics = Pick<CardDefinition, "type" | "tags" | "might" | "keywords" | "abilities">;

const characteristics = {
  Recruit: { type: "unit", might: 1, tags: ["Recruit"] },
  Sprite: { type: "unit", might: 3, tags: ["Fae"], keywords: [{ id: "temporary" }] },
  "Sand Soldier": { type: "unit", might: 2, tags: ["Sand Soldier"] },
  Mech: { type: "unit", might: 3, tags: ["Mech"] },
  Gold: {
    type: "gear",
    tags: [],
    abilities: [
      {
        id: "add",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { killSelf: true, exhaustSelf: true },
        effect: { kind: "add", power: ["A"] },
      },
    ],
  },
  Bird: { type: "unit", might: 1, tags: ["Bird"] },
  Tentacle: { type: "unit", might: 1, tags: ["Tentacle"] },
  "Shadow Clone": { type: "unit", might: 0, tags: [] },
  Brush: { type: "battlefield", tags: [] },
  "Baron Pit": { type: "battlefield", tags: [] },
} as const satisfies Record<PlayableTokenName | "Brush" | "Baron Pit", Characteristics>;

export const TOKEN_DEFINITIONS: CardDefinitionMap = Object.freeze(
  Object.fromEntries(
    Object.entries(characteristics).map(([name, traits]) => {
      const id = tokenDefinitionId(name);
      return [id, { id, name, domains: [], energyCost: 0, powerCost: [], ...traits }];
    }),
  ),
);
