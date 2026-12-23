/**
 * Estados de preview da mesa (página `/dev/table`, E2E da #113): os cenários
 * de `scenarios.ts` mais um "board cheio" montado à mão sobre os starters
 * Annie × Garen. O board cheio não sai de uma sequência de intents: é o estado
 * do Main Phase com cartas movidas entre zonas (só movidas, então
 * `assertConservation` continua valendo), para mostrar de uma vez cada estado
 * visual da mesa: unidade exausta, com dano, com buff, com keyword concedida,
 * Might abaixo da impressa, unidade atordoada, battlefield controlado, contestado,
 * Facedown ocupada (sua, visível, e do oponente, escondida), mão grande.
 */

import { produce, type Draft } from "immer";
import {
  findCatalogCard,
  starterConfig,
  starterDefinitionMap,
  toCardDefinition,
} from "@/lib/sim/cards";
import {
  mintInstanceId,
  projectState,
  tokenDefinitionId,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type GameState,
  type PlayerZones,
  type Seat,
} from "@/lib/sim/engine";
import { createMatchController } from "../match-controller";
import { SCENARIO_IDS, createScenarioController, SCENARIOS } from "../scenarios";

export const TABLE_PREVIEW_IDS = [
  "full-board",
  "crowded-battlefield",
  "board-1440",
  "recruit-swarm",
  "token-board",
  "unit-fan-6",
  "unit-fan-10",
  "unit-fan-7-2",
  "unit-solo-9-open",
  "unit-solo-you-9",
  "unit-solo-you-10",
  "unit-solo-opp-9",
  "unit-solo-opp-10",
  "unit-solo-opp-9-open",
  "unit-gear-1",
  "unit-gear-2",
  "unit-gear-4",
  "unit-gear-6",
  ...SCENARIO_IDS,
] as const;
export type TablePreviewId = (typeof TABLE_PREVIEW_IDS)[number];

export function isTablePreviewId(value: unknown): value is TablePreviewId {
  return typeof value === "string" && (TABLE_PREVIEW_IDS as readonly string[]).includes(value);
}

export interface TablePreview {
  /** The full state (host view); project it for the viewer before rendering. */
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
}

type ZoneKey = "mainDeck" | "runeDeck" | "hand" | "championZone";

/** Takes the first card named `name` out of one of `from`, in order. */
function take(
  draft: Draft<GameState>,
  defs: CardDefinitionMap,
  seat: Seat,
  name: string,
  from: readonly ZoneKey[] = ["hand", "mainDeck"],
): CardInstanceId {
  const zones = draft.players[seat] as Draft<PlayerZones>;
  for (const key of from) {
    const zone = zones[key] as CardInstanceId[];
    const index = zone.findIndex((id) => defs[draft.cards[id]!.defId]?.name === name);
    if (index >= 0) return zone.splice(index, 1)[0]!;
  }
  throw new Error(`table preview: no "${name}" for ${seat} in ${from.join(", ")}`);
}

/** Takes the top `count` cards of a zone. */
function takeTop(draft: Draft<GameState>, seat: Seat, key: ZoneKey, count: number) {
  const zone = draft.players[seat][key] as CardInstanceId[];
  return zone.splice(0, count);
}

/** The full board: p1 (Annie) to play in their Main Phase of turn 6. */
export function fullBoardPreview(): TablePreview {
  const defs = starterDefinitionMap();
  const start = createMatchController({
    config: starterConfig(7),
    defs,
    viewer: "p1",
    // Os mesmos intents do cenário "main-phase": os dois mantêm e p1 começa.
    initialIntents: SCENARIOS["main-phase"].intents,
  }).getState();

  const state = produce(start, (draft) => {
    const enter = (id: CardInstanceId, patch: Partial<Draft<CardInstance>> = {}) => {
      Object.assign(draft.cards[id]!, { timestamp: draft.nextTimestamp++ }, patch);
      return id;
    };
    const [held, contested] = draft.battlefields;
    if (!held || !contested) throw new Error("table preview: a Duel has 2 battlefields");

    // Battlefield 1: held by p1. Annie exhausted, Sai Scout damaged, Pouty
    // Poro buffed, Mystic Poro with a granted keyword and +2 Might this turn.
    held.controller = "p1";
    const annie = enter(take(draft, defs, "p1", "Annie - Fiery", ["championZone"]), {
      exhausted: true,
    });
    const scout = enter(take(draft, defs, "p1", "Sai Scout"), {
      damage: 2,
      damageBy: { p2: 2 },
    });
    const poro = enter(take(draft, defs, "p1", "Pouty Poro"), { counters: { buff: 1 } });
    const mystic = enter(take(draft, defs, "p1", "Mystic Poro"));
    held.units.push(annie, scout, poro, mystic);
    // p1 holds this battlefield, so its Facedown card is p1's: visible to p1 only.
    held.facedown = take(draft, defs, "p1", "Gust");
    for (const op of [
      { kind: "grantKeyword", keyword: { id: "assault", value: 2 } },
      { kind: "modifyMight", amount: 2 },
    ] as const) {
      const timestamp = draft.nextTimestamp++;
      draft.effects.push({
        id: `effect:${timestamp}`,
        timestamp,
        sourceId: mystic,
        target: mystic,
        layer: op.kind === "grantKeyword" ? 3 : 4,
        op,
        duration: "thisTurn",
      });
    }

    // Battlefield 2: p2 holds it, p1 moved in (Contested), and p2 has a card
    // in its Facedown Zone.
    contested.controller = "p2";
    contested.contestedBy = "p1";
    const rugged = enter(take(draft, defs, "p2", "Garen - Rugged"));
    const sergeant = enter(take(draft, defs, "p2", "Vanguard Sergeant"), { exhausted: true });
    const marauder = enter(take(draft, defs, "p1", "Maddened Marauder"), {
      damage: 1,
      damageBy: { p2: 1 },
    });
    contested.units.push(rugged, sergeant, marauder);
    contested.facedown = take(draft, defs, "p2", "Confront");

    // Bases: units, one exhausted; p2 has a stunned unit.
    draft.players.p1.base.push(
      enter(take(draft, defs, "p1", "Tibbers")),
      enter(take(draft, defs, "p1", "Traveling Merchant"), { exhausted: true, stunned: true }),
    );
    const drake = enter(take(draft, defs, "p2", "Dune Drake"));
    const weaken = draft.nextTimestamp++;
    draft.effects.push({
      id: `effect:${weaken}`,
      timestamp: weaken,
      sourceId: drake,
      target: drake,
      layer: 4,
      op: { kind: "modifyMight", amount: -2 },
      duration: "thisTurn",
    });
    draft.players.p2.base.push(
      drake,
      enter(take(draft, defs, "p2", "Petty Officer"), { stunned: true }),
    );

    // Runes: 5 each, some exhausted; p1 has Energy and Power in the pool.
    for (const seat of ["p1", "p2"] as const) {
      const extra = takeTop(draft, seat, "runeDeck", seat === "p1" ? 3 : 5);
      draft.players[seat].base.push(...extra);
      const runes = draft.players[seat].base.filter(
        (id) => defs[draft.cards[id]!.defId]?.type === "rune",
      );
      runes.slice(0, seat === "p1" ? 2 : 1).forEach((id) => (draft.cards[id]!.exhausted = true));
    }
    draft.runePools.p1.energy = 2;
    draft.runePools.p1.power.chaos = 1;

    // Trash, hands (12 and 11 cards) and points.
    draft.players.p1.trash.push(take(draft, defs, "p1", "Incinerate"));
    draft.players.p2.trash.push(take(draft, defs, "p2", "Back to Back"));
    draft.players.p1.hand.push(
      ...takeTop(draft, "p1", "mainDeck", 12 - draft.players.p1.hand.length),
    );
    draft.players.p2.hand.push(
      ...takeTop(draft, "p2", "mainDeck", 11 - draft.players.p2.hand.length),
    );
    draft.players.p1.points = 5;
    draft.players.p2.points = 6;

    draft.turn.number = 6;
    draft.turn.turnsStarted = { p1: 3, p2: 3 };
  });
  return { state, defs, viewer: "p1" };
}

/**
 * #610: the full board with crowded battlefields. Each side's next units from the Main Deck
 * join them: 5 of p1's at the held one, and 4 of p2's (2 exhausted) against 3 of p1's at the
 * contested one. Both Facedown Zones stay occupied.
 */
export function crowdedBattlefieldPreview(): TablePreview {
  const { state: full, defs, viewer } = fullBoardPreview();
  const state = produce(full, (draft) => {
    const [held, contested] = draft.battlefields;
    if (!held || !contested) throw new Error("table preview: a Duel has 2 battlefields");
    const units = (seat: Seat, count: number) => {
      const deck = draft.players[seat].mainDeck;
      const picked = deck.filter((id) => defs[draft.cards[id]!.defId]?.type === "unit");
      if (picked.length < count) throw new Error(`table preview: ${seat} has too few units`);
      const ids = picked.slice(0, count);
      draft.players[seat].mainDeck = deck.filter((id) => !ids.includes(id));
      for (const id of ids) draft.cards[id]!.timestamp = draft.nextTimestamp++;
      return ids;
    };
    held.units.push(...units("p1", 1));
    const [first, second] = units("p2", 2);
    draft.cards[first!]!.exhausted = true;
    contested.units.push(first!, second!, ...units("p1", 2));
  });
  return { state, defs, viewer };
}

/**
 * O board da #642 (1440x900): o board cheio com p1 fora do segundo battlefield,
 * que fica com 5 unidades de p2 (uma exausta, um Recruit entre elas), e Recruit
 * tokens na Base de p2, um pronto e um exausto, depois de um Recruit the Vanguard.
 */
export function crowdedBoardPreview(): TablePreview {
  const { defs, state: full } = fullBoardPreview();
  const state = produce(full, (draft) => {
    const contested = draft.battlefields[1]!;
    const enter = (id: CardInstanceId, patch: Partial<Draft<CardInstance>> = {}) => {
      Object.assign(draft.cards[id]!, { timestamp: draft.nextTimestamp++ }, patch);
      return id;
    };
    const recruit = (exhausted: boolean) => {
      const id = mintInstanceId(draft);
      draft.cards[id] = {
        id,
        defId: tokenDefinitionId("Recruit"),
        owner: "p2",
        controller: "p2",
        token: true,
        exhausted,
        damage: 0,
        damageBy: {},
        lastDamage: null,
        timestamp: draft.nextTimestamp++,
      };
      return id;
    };
    // p1 voltou com o Marauder para a Base: o battlefield é só de p2.
    const marauder = contested.units.find((id) => draft.cards[id]!.controller === "p1")!;
    contested.units = contested.units.filter((id) => id !== marauder);
    draft.players.p1.base.push(marauder);
    contested.contestedBy = null;
    contested.units.push(
      enter(take(draft, defs, "p2", "Daring Poro")),
      enter(take(draft, defs, "p2", "Crackshot Corsair")),
      recruit(false),
    );
    draft.players.p2.base.push(recruit(false), recruit(true));
    draft.players.p2.trash.push(take(draft, defs, "p2", "Recruit the Vanguard"));
  });
  return { state, defs, viewer: "p1" };
}

/**
 * #683: the full board with 5 of p2's Recruit tokens at the contested battlefield, next to
 * Garen and the Vanguard Sergeant, after two Recruit the Vanguard: a row of identical units.
 */
export function recruitSwarmPreview(): TablePreview {
  const { defs, state: full } = fullBoardPreview();
  const state = produce(full, (draft) => {
    const contested = draft.battlefields[1]!;
    for (let n = 0; n < 5; n += 1) {
      const id = mintInstanceId(draft);
      draft.cards[id] = {
        id,
        defId: tokenDefinitionId("Recruit"),
        owner: "p2",
        controller: "p2",
        token: true,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
        timestamp: draft.nextTimestamp++,
      };
      contested.units.push(id);
    }
    draft.players.p2.trash.push(take(draft, defs, "p2", "Recruit the Vanguard"));
  });
  return { state, defs, viewer: "p1" };
}

/**
 * #754: the full board with the tokens that have no print (Sand Soldier, Shadow Clone for p1;
 * Tentacle, Ionian for p2) next to a Recruit, which has one, on each Base.
 */
export function tokenBoardPreview(): TablePreview {
  const { defs, state: full } = fullBoardPreview();
  const state = produce(full, (draft) => {
    const token = (seat: Seat, name: string, exhausted = false) => {
      const id = mintInstanceId(draft);
      draft.cards[id] = {
        id,
        defId: tokenDefinitionId(name),
        owner: seat,
        controller: seat,
        token: true,
        exhausted,
        damage: 0,
        damageBy: {},
        lastDamage: null,
        timestamp: draft.nextTimestamp++,
      };
      draft.players[seat].base.push(id);
    };
    token("p1", "Sand Soldier");
    token("p1", "Shadow Clone");
    token("p1", "Recruit");
    token("p2", "Tentacle");
    token("p2", "Ionian", true);
    token("p2", "Recruit");
  });
  return { state, defs, viewer: "p1" };
}

const FAN_UNITS_P1 = [
  "Daring Poro",
  "Clockwork Keeper",
  "Traveling Merchant",
  "Steel Paws",
  "Apprentice Smith",
  "Crackshot Corsair",
  "Dune Drake",
  "Vanguard Sergeant",
  "Sai Scout",
  "Mystic Poro",
] as const;

const FAN_UNITS_P2 = [
  "Pouty Poro",
  "Faithful Manufactor",
  "Honest Broker",
  "Noxian Drummer",
  "Vanguard Attendant",
  "Petty Officer",
  "Royal Guard",
  "Adaptatron",
  "Affectionate Poro",
  "Bandle Soldier",
] as const;

const PREVIEW_GEAR = [
  "Hand Hammer",
  "Brutalizer",
  "B.F. Sword",
  "Sacred Shears",
  "Doran's Shield",
  "Soul Sword",
] as const;

/** Adds a real catalog card definition under a preview-only id. */
function previewDef(defs: Record<string, CardDefinition>, name: string, id: string) {
  const catalog = findCatalogCard(name);
  if (!catalog) throw new Error(`table preview: missing catalog card "${name}"`);
  const existing = Object.entries(defs).find(([, def]) => def.name === name);
  if (existing) return existing[0];
  const def: CardDefinition = { ...toCardDefinition(catalog), id };
  defs[id] = def;
  return id;
}

function previewCard(
  draft: Draft<GameState>,
  defId: string,
  seat: Seat,
  patch: Partial<Draft<CardInstance>> = {},
): CardInstanceId {
  const id = mintInstanceId(draft);
  draft.cards[id] = {
    id,
    defId,
    owner: seat,
    controller: seat,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
    timestamp: draft.nextTimestamp++,
    ...patch,
  };
  return id;
}

/** #1341: six or ten mixed ready/exhausted units on each side of one battlefield. */
export function unitFanPreview(count: 6 | 10): TablePreview {
  const { state: full, defs: baseDefs, viewer } = fullBoardPreview();
  const defs = { ...baseDefs } as Record<string, CardDefinition>;
  const p1Defs = FAN_UNITS_P1.map((name, index) => previewDef(defs, name, `fan-p1-${index}`));
  const p2Defs = FAN_UNITS_P2.map((name, index) => previewDef(defs, name, `fan-p2-${index}`));
  const state = produce(full, (draft) => {
    for (const other of draft.battlefields) {
      other.units = [];
      other.gear = [];
      other.facedown = null;
      other.controller = null;
      other.contestedBy = null;
    }
    const bf = draft.battlefields[0]!;
    bf.controller = "p1";
    for (let index = 0; index < count; index += 1) {
      bf.units.push(previewCard(draft, p1Defs[index]!, "p1", { exhausted: index % 3 === 1 }));
      bf.units.push(previewCard(draft, p2Defs[index]!, "p2", { exhausted: index % 3 === 0 }));
    }
  });
  return { state, defs, viewer };
}

/** #1341: an asymmetric battlefield, 7 units on one side and 2 on the other with a Facedown. */
export function unitFanAsymmetricPreview(): TablePreview {
  const { state: full, defs: baseDefs, viewer } = fullBoardPreview();
  const defs = { ...baseDefs } as Record<string, CardDefinition>;
  const p1Defs = FAN_UNITS_P1.map((name, index) => previewDef(defs, name, `fan-p1-${index}`));
  const p2Defs = FAN_UNITS_P2.map((name, index) => previewDef(defs, name, `fan-p2-${index}`));
  const facedownDef = previewDef(defs, "Confront", "fan-facedown");
  const state = produce(full, (draft) => {
    for (const other of draft.battlefields) {
      other.units = [];
      other.gear = [];
      other.facedown = null;
      other.controller = null;
      other.contestedBy = null;
    }
    const bf = draft.battlefields[0]!;
    bf.controller = "p1";
    for (let index = 0; index < 7; index += 1) {
      bf.units.push(previewCard(draft, p1Defs[index]!, "p1", { exhausted: index % 3 === 1 }));
    }
    for (let index = 0; index < 2; index += 1) {
      bf.units.push(previewCard(draft, p2Defs[index]!, "p2", { exhausted: index === 0 }));
    }
    bf.facedown = previewCard(draft, facedownDef, "p2");
  });
  return { state, defs, viewer };
}

/**
 * #1341: 9 or 10 units on one side only, the other side empty; `facedown` puts a card of that
 * side in the Facedown Zone.
 */
export function unitFanSoloPreview(seat: Seat, count: 9 | 10, facedown: boolean): TablePreview {
  const { state: full, defs: baseDefs, viewer } = fullBoardPreview();
  const defs = { ...baseDefs } as Record<string, CardDefinition>;
  const names = seat === "p1" ? FAN_UNITS_P1 : FAN_UNITS_P2;
  const unitDefs = names.map((name, index) => previewDef(defs, name, `fan-${seat}-${index}`));
  const facedownDef = previewDef(defs, "Confront", "fan-facedown");
  const state = produce(full, (draft) => {
    for (const other of draft.battlefields) {
      other.units = [];
      other.gear = [];
      other.facedown = null;
      other.controller = null;
      other.contestedBy = null;
    }
    const bf = draft.battlefields[0]!;
    bf.controller = seat;
    for (let index = 0; index < count; index += 1) {
      bf.units.push(previewCard(draft, unitDefs[index]!, seat, { exhausted: index % 3 === 1 }));
    }
    if (facedown) bf.facedown = previewCard(draft, facedownDef, seat);
  });
  return { state, defs, viewer };
}

/** #1342: a unit with 1, 2, 4 or 6 Equipment, ready in the Base and exhausted at a battlefield. */
export function unitGearPreview(count: 1 | 2 | 4 | 6): TablePreview {
  const { state: full, defs: baseDefs, viewer } = fullBoardPreview();
  const defs = { ...baseDefs } as Record<string, CardDefinition>;
  const names = PREVIEW_GEAR.slice(0, count);
  const gearDefs = names.map((name, index) => previewDef(defs, name, `gear-1342-${index}`));
  const baseUnitDef = previewDef(defs, "Apprentice Smith", "gear-unit-base");
  const fieldUnitDef = previewDef(defs, "Steel Paws", "gear-unit-field");
  const state = produce(full, (draft) => {
    const p1 = draft.players.p1 as Draft<PlayerZones>;
    p1.base = [];
    const bf = draft.battlefields[0]!;
    bf.units = [];
    bf.gear = [];
    bf.facedown = null;
    bf.controller = "p1";
    bf.contestedBy = null;

    const baseUnit = previewCard(draft, baseUnitDef, "p1");
    const baseGear = gearDefs.map((defId) =>
      previewCard(draft, defId, "p1", { attachedTo: baseUnit }),
    );
    draft.cards[baseUnit]!.attachments = baseGear;
    p1.base.push(baseUnit, ...baseGear);

    const fieldUnit = previewCard(draft, fieldUnitDef, "p1", { exhausted: true });
    const fieldGear = gearDefs.map((defId) =>
      previewCard(draft, defId, "p1", { attachedTo: fieldUnit }),
    );
    draft.cards[fieldUnit]!.attachments = fieldGear;
    bf.units.push(fieldUnit);
    bf.gear.push(...fieldGear);
  });
  return { state, defs, viewer };
}

/** The seat a preview is seen from, without building it. */
export function tablePreviewViewer(id: TablePreviewId): Seat {
  if (id in SCENARIOS) return SCENARIOS[id as keyof typeof SCENARIOS].viewer;
  return "p1";
}

export function tablePreview(id: TablePreviewId): TablePreview {
  if (id === "full-board") return fullBoardPreview();
  if (id === "crowded-battlefield") return crowdedBattlefieldPreview();
  if (id === "board-1440") return crowdedBoardPreview();
  if (id === "recruit-swarm") return recruitSwarmPreview();
  if (id === "token-board") return tokenBoardPreview();
  if (id === "unit-fan-6") return unitFanPreview(6);
  if (id === "unit-fan-10") return unitFanPreview(10);
  if (id === "unit-fan-7-2") return unitFanAsymmetricPreview();
  if (id === "unit-solo-9-open") return unitFanSoloPreview("p1", 9, false);
  if (id === "unit-solo-you-9") return unitFanSoloPreview("p1", 9, true);
  if (id === "unit-solo-you-10") return unitFanSoloPreview("p1", 10, true);
  if (id === "unit-solo-opp-9") return unitFanSoloPreview("p2", 9, true);
  if (id === "unit-solo-opp-10") return unitFanSoloPreview("p2", 10, true);
  if (id === "unit-solo-opp-9-open") return unitFanSoloPreview("p2", 9, false);
  if (id === "unit-gear-1") return unitGearPreview(1);
  if (id === "unit-gear-2") return unitGearPreview(2);
  if (id === "unit-gear-4") return unitGearPreview(4);
  if (id === "unit-gear-6") return unitGearPreview(6);
  const { defs, viewer } = SCENARIOS[id];
  return { state: createScenarioController(id).getState(), defs, viewer };
}

/**
 * A rune row per seat (#539): `"RRE"` puts 3 runes on the seat's Base, ready, ready and
 * exhausted, in that order. Runes only move between the Base and the top of the Rune Deck,
 * so conservation holds; a pattern longer than the seat's 12 runes is cut short.
 */
export type RuneRows = Partial<Record<Seat, string>>;

export function withRuneRows(preview: TablePreview, rows: RuneRows): TablePreview {
  const { defs } = preview;
  const state = produce(preview.state, (draft) => {
    for (const [seat, pattern] of Object.entries(rows) as [Seat, string | undefined][]) {
      if (pattern === undefined || !/^[RE]*$/.test(pattern)) continue;
      const zones = draft.players[seat];
      const isRune = (id: CardInstanceId) => defs[draft.cards[id]!.defId]?.type === "rune";
      const onBase = zones.base.filter(isRune);
      zones.base = zones.base.filter((id) => !isRune(id));
      zones.runeDeck.unshift(...onBase);
      const runes = zones.runeDeck.splice(0, Math.min(pattern.length, zones.runeDeck.length));
      runes.forEach((id, index) => {
        draft.cards[id]!.exhausted = pattern[index] === "E";
      });
      zones.base.push(...runes);
    }
  });
  return { ...preview, state };
}

/**
 * Mão com `count` cartas por assento (#747): completa com o topo do Main Deck ou devolve o
 * excesso ao topo dele. Só move cartas entre a mão e o deck, então a conservação vale.
 */
export type HandSizes = Partial<Record<Seat, number>>;

export function withHandSizes(preview: TablePreview, sizes: HandSizes): TablePreview {
  const state = produce(preview.state, (draft) => {
    for (const [seat, count] of Object.entries(sizes) as [Seat, number | undefined][]) {
      if (count === undefined || !Number.isInteger(count) || count < 0) continue;
      const zones = draft.players[seat];
      if (zones.hand.length > count) zones.mainDeck.unshift(...zones.hand.splice(count));
      else zones.hand.push(...takeTop(draft, seat, "mainDeck", count - zones.hand.length));
    }
  });
  return { ...preview, state };
}

/** The viewer's projection of a preview: what the table renders. */
export function projectedPreview(
  id: TablePreviewId,
  rows: RuneRows = {},
  hands: HandSizes = {},
): TablePreview {
  const preview = withHandSizes(withRuneRows(tablePreview(id), rows), hands);
  return { ...preview, state: projectState(preview.state, preview.viewer) };
}
