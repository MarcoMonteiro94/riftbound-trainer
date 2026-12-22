/**
 * #1336: cenas determinísticas para o pagamento manual de runas com 1 a 12 runas
 * e um Showdown aberto no primeiro ou no segundo battlefield. A mão traz uma
 * spell [Reaction] que custa 2 Power (Fury), então "Choose runes" fica disponível
 * no Showdown e todos os botões Recycle aparecem.
 */

import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";
import type {
  CardDefinition,
  CardDefinitionMap,
  GameConfigInput,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";

const free = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...extra,
});

const entersReady: NonNullable<CardDefinition["abilities"]> = [
  {
    id: "enterReady",
    kind: "replacement",
    event: "enterBoard",
    filter: { self: true },
    mode: "as",
    replaceWith: [{ kind: "modifyEntry", exhausted: false }],
  },
];

export const RECYCLE_1336_DEFS: CardDefinitionMap = Object.fromEntries(
  [
    free("a-legend", "legend", { domains: ["fury", "calm"] }),
    free("a-champion", "unit", { might: 1 }),
    free("a-recycle-probe", "spell", {
      name: "Rune Probe",
      timing: "reaction",
      powerCost: ["A", "A"],
    }),
    free("a-recycle-unit", "unit", {
      name: "Rune Unit",
      might: 1,
      abilities: entersReady,
    }),
    free("a-rune-fury", "rune", {
      name: "Fury Rune",
      domains: ["fury"],
      abilities: BASIC_RUNE_ABILITIES,
    }),
    free("a-rune-calm", "rune", {
      name: "Calm Rune",
      domains: ["calm"],
      abilities: BASIC_RUNE_ABILITIES,
    }),
    free("a-bf-1", "battlefield", { domains: [] }),
    free("a-bf-2", "battlefield", { domains: [] }),
    free("a-bf-3", "battlefield", { domains: [] }),
    free("b-legend", "legend", { domains: ["mind", "body"] }),
    free("b-champion", "unit", { domains: ["mind"], might: 1 }),
    free("b-unit", "unit", { domains: ["mind"], might: 1 }),
    free("b-rune-mind", "rune", {
      name: "Mind Rune",
      domains: ["mind"],
      abilities: BASIC_RUNE_ABILITIES,
    }),
    free("b-bf-1", "battlefield", { domains: [] }),
    free("b-bf-2", "battlefield", { domains: [] }),
    free("b-bf-3", "battlefield", { domains: [] }),
  ].map((def) => [def.id, def]),
);

export const RECYCLE_1336_CONFIG: GameConfigInput = {
  seed: 7,
  mode: "duel",
  players: {
    p1: {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [
        ...Array<string>(20).fill("a-recycle-probe"),
        ...Array<string>(8).fill("a-recycle-unit"),
      ],
      runeDeck: [...Array<string>(6).fill("a-rune-fury"), ...Array<string>(6).fill("a-rune-calm")],
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    },
    p2: {
      legend: "b-legend",
      champion: "b-champion",
      mainDeck: [...Array<string>(20).fill("b-unit")],
      runeDeck: [...Array<string>(12).fill("b-rune-mind")],
      battlefields: ["b-bf-1", "b-bf-2", "b-bf-3"],
    },
  },
};

export type Recycle1336Side = "left" | "right";

const KEEP_BOTH_AND_START: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];

/** Battlefield card ids in RECYCLE_1336_CONFIG, in board order. */
const BATTLEFIELDS = ["c76", "c2"] as const;

/** Rune card id channeled on turn 1 and kept in the Base for every turn. */
const FIRST_RUNE = "c86";
/** Rune Unit played on turn 1 to the Base; Standard Move uses its board id. */
const BASE_UNIT = "c91";
/** Rune Probe in the opening hand, kept until the Showdown. */
export const RECYCLE_1336_PROBE_NAME = "Rune Probe";

/** Runes channeled on each turn (two per turn), in card-id order. */
const RUNES_BY_TURN: readonly (readonly [string, string])[] = [
  ["c86", "c87"],
  ["c96", "c97"],
  ["c102", "c103"],
  ["c108", "c109"],
  ["c114", "c115"],
  ["c120", "c121"],
];

function baseRunesFor(count: number): string[] {
  const turns = Math.ceil(count / 2);
  const all = RUNES_BY_TURN.slice(0, turns).flat();
  return count % 2 === 1 ? all.filter((id) => id !== FIRST_RUNE) : all;
}

export function recycleRunesIntents(count: number, side: Recycle1336Side): IntentInput[] {
  const turns = Math.ceil(count / 2);
  const intents: IntentInput[] = [
    ...KEEP_BOTH_AND_START,
    {
      type: "playCard",
      seat: "p1",
      cardId: "c78",
      location: { kind: "base", seat: "p1" },
      payWith: [],
    },
  ];
  for (let turn = 1; turn < turns; turn++) {
    intents.push({ type: "endTurn", seat: "p1" }, { type: "endTurn", seat: "p2" });
  }
  // Odd counts: channel 2 per turn, then recycle one rune on the final turn.
  if (count % 2 === 1) {
    intents.push({ type: "activateRune", seat: "p1", runeId: FIRST_RUNE, ability: "recycle" });
  }
  // A mixture of ready and exhausted runes while paying: exhaust a rune that is not
  // the last one, so the 5-rune phone row still shows the next pair at the edge.
  const runes = baseRunesFor(count);
  if (runes.length >= 2) {
    const target = runes[Math.min(2, runes.length - 1)]!;
    intents.push({ type: "activateRune", seat: "p1", runeId: target, ability: "exhaust" });
  }
  intents.push({
    type: "standardMove",
    seat: "p1",
    unitIds: [BASE_UNIT],
    destination: { kind: "battlefield", id: BATTLEFIELDS[side === "left" ? 0 : 1] },
  });
  return intents;
}

export const RECYCLE_1336_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export type Recycle1336Count = (typeof RECYCLE_1336_COUNTS)[number];
export const RECYCLE_1336_SIDES = ["left", "right"] as const;

export const RECYCLE_1336_IDS = RECYCLE_1336_SIDES.flatMap((side) =>
  RECYCLE_1336_COUNTS.map((count) => `recycle-1336-${side}-${count}` as const),
);
export type Recycle1336Id = (typeof RECYCLE_1336_IDS)[number];

export function isRecycle1336Id(id: string): id is Recycle1336Id {
  return (RECYCLE_1336_IDS as readonly string[]).includes(id);
}

export function recycle1336Parts(id: Recycle1336Id): {
  readonly count: Recycle1336Count;
  readonly side: Recycle1336Side;
} {
  const [, , side, raw] = id.split("-");
  return {
    count: Number(raw) as Recycle1336Count,
    side: side as Recycle1336Side,
  };
}

export const RECYCLE_1336_VIEWER: Seat = "p1";
