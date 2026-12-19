/**
 * Token characteristics from Core Rules 187. These definitions are not deck entries.
 * Recruit, Sprite and Gold copy the Riftcodex prints; the others are written by hand
 * from the texts that play them (the catalog has no print). The keywords an effect
 * names ("with [Deflect]", "with [Temporary]" on a Sprite aside) are not part of the
 * definition: the `keywords` of `playToken` grants them (184.3). Shadow Clone carries
 * the attack ability its text spells out. Reflection gains its copied traits through the token step.
 */
import type { CardDefinition, CardDefinitionMap } from "../engine";
import { tokenDefinitionId, type PlayableTokenName } from "../engine/dsl/token";

type Characteristics = Pick<CardDefinition, "type" | "tags" | "might" | "keywords" | "abilities">;

const characteristics = {
  Recruit: { type: "unit", might: 1, tags: ["Recruit"] },
  Sprite: { type: "unit", might: 3, tags: ["Fae"], keywords: [{ id: "temporary" }] },
  "Sand Soldier": { type: "unit", might: 2, tags: ["Shurima"] },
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
  Tentacle: { type: "unit", might: 1, tags: ["Bilgewater"] },
  Reflection: { type: "unit", might: 0, tags: [] },
  "Shadow Clone": {
    type: "unit",
    might: 0,
    tags: [],
    // "When I attack, you may banish a unit from your trash. If you do, give me [Assault 4] this turn."
    abilities: [
      {
        id: "attack",
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "may",
              step: {
                kind: "banish",
                target: { type: "unit", zone: "trash", controller: "friendly" },
                amount: 1,
              },
            },
            {
              kind: "ifYouDid",
              then: {
                kind: "grantKeyword",
                target: "self",
                keyword: "assault",
                value: 4,
                duration: "thisTurn",
              },
            },
          ],
        },
      },
    ],
  },
  Bomb: {
    type: "gear",
    tags: ["Bomb"],
    keywords: [
      { id: "deploy" },
      {
        id: "deathknell",
        ability: {
          id: "bombDeathknell",
          kind: "triggered",
          trigger: { event: "unitKilled", filter: { self: true } },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                when: "resolution",
                filter: { type: "unit", controller: "enemy", location: "hereBattlefield" },
                count: { upTo: 1 },
                bind: "enemy",
              },
              { kind: "deal", target: { bound: "enemy" }, amount: 2 },
              {
                kind: "kill",
                target: {
                  type: "gear",
                  controller: "friendly",
                  token: true,
                  tags: ["Bomb"],
                  location: "hereBattlefield",
                },
              },
            ],
          },
        },
      },
    ],
  },
  Ionian: { type: "unit", might: 1, tags: ["Ionian"] },
  Scrap: {
    type: "gear",
    tags: ["Scrap"],
    // "[Reaction], :rb_exhaust:, Kill this: [Add] :rb_energy_1:."
    abilities: [
      {
        id: "add",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { exhaustSelf: true, killSelf: true },
        effect: { kind: "add", energy: 1 },
      },
    ],
  },
  Brush: {
    type: "battlefield",
    tags: [],
    // "Bird, Cat, Dog, Poro, and Ivern units have +1 Might in Brush."
    abilities: [
      {
        id: "brushMight",
        kind: "passive",
        effects: [
          {
            affects: {
              type: "unit",
              location: "here",
              anyOf: [
                { tags: ["Bird"] },
                { tags: ["Cat"] },
                { tags: ["Dog"] },
                { tags: ["Poro"] },
                { tags: ["Ivern"] },
              ],
            },
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
      {
        // "When you score here, you may replace this with the battlefield it replaced."
        id: "brushRestore",
        kind: "triggered",
        trigger: { event: "scored", player: "you", here: true },
        optional: true,
        effect: { kind: "restoreBattlefield" },
      },
    ],
  },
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

/**
 * `defs` plus the token definitions: the map a real match runs with (the
 * engine looks a token up like any card, and a token is no deck entry). An
 * entry of `defs` is never replaced.
 */
export function withTokenDefinitions(defs: CardDefinitionMap): CardDefinitionMap {
  return { ...TOKEN_DEFINITIONS, ...defs };
}

/**
 * Tokens the catalog has no print for (#754): the table draws a text placeholder for them.
 * RiftHunt, the single catalog source, has no official token print for these (#813;
 * `src/lib/sim/cards/data/README.md`). `tests/unit/cards/token-art.test.ts` keeps this list
 * equal to the definitions without a print, so a token added to `characteristics` either gets
 * art or is listed here.
 */
export const TOKENS_WITHOUT_PRINT: readonly string[] = [
  "Sand Soldier",
  "Tentacle",
  "Shadow Clone",
  "Ionian",
];

/**
 * The official catalog card whose art backs a printless token's drawn frame (#865):
 * Sand Soldier -> Azir, Tentacle -> Illaoi, Shadow Clone -> Zed, Ionian -> Conflicted
 * Conscript. The card data README records why the token itself has no print.
 */
const TOKEN_CREATOR_CARDS: Readonly<Record<string, string>> = {
  "Sand Soldier": "Azir - Emperor of the Sands",
  Tentacle: "Illaoi - Prophet of the Great Kraken",
  "Shadow Clone": "Zed - From the Shadows",
  Ionian: "Conflicted Conscript",
};

/** Canonical catalog name of the card that creates this printless token, if it has one. */
export function tokenCreatorCard(name: string): string | undefined {
  return TOKEN_CREATOR_CARDS[name];
}

const FALLBACK_RULES: Readonly<Record<string, readonly string[]>> = {
  "Shadow Clone": [
    "When I attack, you may banish a unit from your trash. If you do, give me [Assault 4] this turn.",
  ],
};

/** Rules text shown in the preview of a token with no print (empty when it has none). */
export function tokenFallbackRules(name: string): readonly string[] {
  return FALLBACK_RULES[name] ?? [];
}
