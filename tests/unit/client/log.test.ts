/**
 * The turn log formatter (#110, #150): every GameEvent kind becomes an English
 * line in the official vocabulary (DESIGN.md),
 * grouped under one header per turn, using only what the viewer's projection
 * shows.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  chainItemId,
  decisionId,
  createGame,
  legalIntents,
  projectState,
  SEATS,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { formatEvents, groupLogByTurn, type LogEntry } from "@/lib/sim/client/log";
import { DECK_DEFS, duelConfig } from "@tests/unit/engine/fixtures/decks";

const DEFS = DECK_DEFS;
const TURNS = 10;

/** Same bot as the engine smoke test: the first legal intent, preferring `playCard`. */
function botPick(intents: readonly IntentInput[]): IntentInput | null {
  const options = intents.filter((intent) => intent.type !== "concede");
  return options.find((intent) => intent.type === "playCard") ?? options[0] ?? null;
}

interface Batch {
  readonly events: readonly GameEvent[];
  /** The state right after the intent that produced `events`. */
  readonly after: GameState;
}

/** Play 10 full turns of the smoke test, keeping each intent's events. */
function playTurns(seed: number): { readonly state: GameState; readonly batches: Batch[] } {
  let state = createGame(duelConfig(seed), DEFS);
  const batches: Batch[] = [];
  for (let step = 0; state.turn.number <= TURNS; step++) {
    if (step >= 2000) throw new Error("No progress");
    const pick = SEATS.map((seat) => botPick(legalIntents(state, seat, DEFS))).find(Boolean);
    const result = applyIntent(state, pick!, DEFS);
    state = result.state;
    batches.push({ events: result.events, after: state });
  }
  return { state, batches };
}

/** Format each intent's events with the view right after it, as the client does. */
function formatPerBatch(batches: readonly Batch[], viewer: Seat): LogEntry[] {
  return batches.flatMap((batch) =>
    formatEvents(batch.events, { view: projectState(batch.after, viewer), defs: DEFS, viewer }),
  );
}

const RAW_ID = /(^|[^A-Za-z0-9])c\d+(?!\d)/;
const BAD_TEXT = /undefined|null|NaN|\[object Object\]|\?p[12]:/;

function expectClean(entries: readonly LogEntry[]): void {
  for (const entry of entries) {
    expect(entry.text, JSON.stringify(entry)).not.toMatch(BAD_TEXT);
    expect(entry.text, JSON.stringify(entry)).not.toMatch(RAW_ID);
    expect(entry.text.trim(), JSON.stringify(entry)).not.toBe("");
    expect(entry.text, JSON.stringify(entry)).not.toMatch(PT_BR_WORDS);
    expect(Number.isInteger(entry.turn)).toBe(true);
  }
}

/* ---------------------------------------------------------------- */
/*  One sample per kind: adding a kind to GameEvent breaks typecheck */
/* ---------------------------------------------------------------- */

const id = cardInstanceId;
const SAMPLES: { [K in GameEvent["kind"]]: Extract<GameEvent, { kind: K }> } = {
  turnStarted: { kind: "turnStarted", number: 3, turnPlayer: "p1" },
  phaseStarted: { kind: "phaseStarted", turn: 3, phase: "main" },
  stepStarted: { kind: "stepStarted", phase: "beginning", step: "scoring" },
  burnOut: { kind: "burnOut", seat: "p2", recycled: 4, pointTo: "p1" },
  gameEnded: { kind: "gameEnded", winner: "p1", reason: "victory" },
  runeActivated: {
    kind: "runeActivated",
    seat: "p1",
    rune: id("c900"),
    ability: "recycle",
    added: { power: "fury", amount: 1 },
  },
  cardPlayed: {
    kind: "cardPlayed",
    seat: "p2",
    card: id("c901"),
    defId: "b-unit-1",
    item: chainItemId("i1"),
  },
  cardResolved: {
    kind: "cardResolved",
    seat: "p2",
    card: id("c901"),
    defId: "b-unit-1",
    item: chainItemId("i1"),
  },
  attached: {
    kind: "attached",
    card: id("c902"),
    unit: id("c903"),
    seat: "p1",
  },
  abilityActivated: {
    kind: "abilityActivated",
    seat: "p1",
    source: id("c903"),
    defId: "b-unit-1",
    abilityId: "draw",
    item: chainItemId("i2"),
  },
  cardsDrawn: { kind: "cardsDrawn", seat: "p2", cards: [id("c902")] },
  mulliganChosen: { kind: "mulliganChosen", seat: "p1" },
  mulligan: { kind: "mulligan", seat: "p1", count: 2 },
  battlefieldChosen: { kind: "battlefieldChosen", seat: "p1" },
  battlefieldsRevealed: { kind: "battlefieldsRevealed", battlefields: [] },
  coinToss: { kind: "coinToss", winner: "p2" },
  turnOrderChosen: { kind: "turnOrderChosen", seat: "p2", order: "second", firstPlayer: "p1" },
  decisionRequested: {
    kind: "decisionRequested",
    id: decisionId("d1"),
    seat: "p1",
    decision: "yesNo",
  },
  optionalSkipped: { kind: "optionalSkipped", seat: "p1" },
  decided: { kind: "decided", id: decisionId("d1"), seat: "p1", decision: "yesNo" },
  targeted: {
    kind: "targeted",
    seat: "p1",
    item: chainItemId("i1"),
    source: id("c901"),
    sourceType: "spell",
    targets: [id("c903"), id("c909")],
  },
  countered: {
    kind: "countered",
    seat: "p2",
    item: chainItemId("i3"),
    itemKind: "card",
    source: id("c9"),
    by: "p1",
  },
  chainItemRemoved: {
    kind: "chainItemRemoved",
    seat: "p2",
    item: chainItemId("i2"),
    reason: "noLegalTargets",
  },
  tokenCeasedToExist: {
    kind: "tokenCeasedToExist",
    card: id("c905"),
    defId: "b-unit-1",
    seat: "p2",
  },
  playedCardEntered: {
    kind: "playedCardEntered",
    source: cardInstanceId("ch-source"),
    card: cardInstanceId("placed"),
    seat: "p1",
  },
  cleanup: { kind: "cleanup", special: "combat", reasons: ["phaseTransition"] },
  unitKilled: {
    kind: "unitKilled",
    unit: id("c903"),
    owner: "p2",
    trashId: id("c904"),
    cause: "lethal",
    attributedTo: id("c905"),
  },
  battlefieldControlLost: { kind: "battlefieldControlLost", battlefield: id("c906"), seat: "p1" },
  recalled: { kind: "recalled", card: id("c907"), seat: "p2" },
  cardHidden: { kind: "cardHidden", battlefield: id("c906"), seat: "p1" },
  hiddenRemoved: {
    kind: "hiddenRemoved",
    battlefield: id("c906"),
    owner: "p2",
    trashId: id("c908"),
  },
  pointsGained: { kind: "pointsGained", seat: "p1", amount: 2 },
  pointsLost: { kind: "pointsLost", seat: "p2", amount: 1 },
  scored: { kind: "scored", seat: "p1", battlefield: id("c906"), method: "conquer" },
  finalPointDenied: { kind: "finalPointDenied", seat: "p1", battlefield: id("c906") },
  controlEstablished: { kind: "controlEstablished", battlefield: id("c906"), seat: "p2" },
  showdownStaged: { kind: "showdownStaged", battlefield: id("c906") },
  showdownStarted: { kind: "showdownStarted", battlefield: id("c906"), focus: "p1" },
  focusPassed: { kind: "focusPassed", battlefield: id("c906"), from: "p1", to: "p2" },
  showdownEnded: { kind: "showdownEnded", battlefield: id("c906"), passedBy: "p2" },
  combatStaged: { kind: "combatStaged", battlefield: id("c906") },
  combatStarted: {
    kind: "combatStarted",
    battlefield: id("c906"),
    attacker: "p1",
    defender: "p2",
  },
  combatDamageAssigned: {
    kind: "combatDamageAssigned",
    battlefield: id("c906"),
    seat: "p1",
    assignments: [
      { unit: id("c903"), amount: 2, excess: 0 },
      { unit: id("c909"), amount: 1, excess: 0 },
    ],
    excessDamage: 0,
  },
  damageDealt: {
    kind: "damageDealt",
    target: id("c903"),
    amount: 3,
    source: id("c905"),
    responsible: "p1",
    combat: true,
  },
  damagePrevented: {
    kind: "damagePrevented",
    target: id("c903"),
    amount: 2,
    source: id("c905"),
    responsible: "p1",
    combat: false,
  },
  unitDesignated: {
    kind: "unitDesignated",
    battlefield: id("c910"),
    unit: id("c903"),
    role: "attacker",
    seat: "p1",
  },
  mightGiven: {
    kind: "mightGiven",
    seat: "p1",
    source: id("c905"),
    unit: id("c903"),
    amount: 1,
    duration: "thisTurn",
  },
  unitsHealed: { kind: "unitsHealed", units: [id("c903"), id("c909")] },
  combatEnded: {
    kind: "combatEnded",
    battlefield: id("c906"),
    result: { winner: "p1", loser: "p2" },
  },
  unitMoved: {
    kind: "unitMoved",
    unit: id("c905"),
    from: { kind: "base", seat: "p1" },
    to: { kind: "battlefield", id: id("c906") },
    by: "p1",
  },
  controllerChanged: { kind: "controllerChanged", card: id("c905"), from: "p1", to: "p2" },
  exhausted: { kind: "exhausted", card: id("c905"), by: "p1" },
  readied: { kind: "readied", card: id("c905"), by: "p1" },
  stunned: { kind: "stunned", unit: id("c905"), by: "p2" },
  becameMighty: { kind: "becameMighty", unit: id("c905"), from: 4, to: 5 },
  becameEmpowered: { kind: "becameEmpowered", card: id("c905"), by: "p1" },
  mightChanged: { kind: "mightChanged", unit: id("c905"), from: 4, to: 10 },
  countersChanged: {
    kind: "countersChanged",
    card: id("c905"),
    counter: "buff",
    added: -1,
    spent: true,
    by: "p1",
  },
  xpChanged: { kind: "xpChanged", seat: "p1", amount: 2 },
  runesChanneled: { kind: "runesChanneled", seat: "p2", runes: [id("c910")] },
  drew: { kind: "drew", seat: "p2", cards: [id("c906"), id("c907")] },
  discarded: { kind: "discarded", seat: "p1", cards: [id("c908")], random: true },
  recycled: { kind: "recycled", seat: "p1", count: 2 },
  banished: { kind: "banished", card: id("c909"), owner: "p2", banishedId: id("c910"), by: "p1" },
  returnedToHand: { kind: "returnedToHand", card: id("c911"), owner: "p1", handId: id("c912") },
  leftBoard: { kind: "leftBoard", card: id("c915"), owner: "p1" },
  revealed: { kind: "revealed", seat: "p1", cards: [id("c913")], defIds: ["unit"] },
  looked: { kind: "looked", seat: "p1", owner: "p2", count: 3, cards: [] },
  predicted: { kind: "predicted", seat: "p1", count: 2, recycled: 1 },
  burned: { kind: "burned", seat: "p2", cards: [id("c914")] },
};

describe("formatEvents: every GameEvent kind", () => {
  // A started game, so names resolve against a real projection.
  const view = projectState(createGame(duelConfig(3), DEFS), "p1");

  for (const [kind, event] of Object.entries(SAMPLES)) {
    it(`formats ${kind}`, () => {
      const entries = formatEvents([event], { view, defs: DEFS, viewer: "p1" });
      expect(entries).toHaveLength(1);
      expect(entries[0]!.kind).toBe(kind);
      expectClean(entries);
    });
  }

  it("throws on a kind it does not know (the switch is exhaustive)", () => {
    const unknown = { kind: "somethingNew" } as unknown as GameEvent;
    expect(() => formatEvents([unknown], { view, defs: DEFS, viewer: "p1" })).toThrow(
      /somethingNew/,
    );
  });

  it("names a played card as printed and refers to it", () => {
    const [entry] = formatEvents([SAMPLES.cardPlayed], { view, defs: DEFS, viewer: "p1" });
    expect(entry!.text).toBe(`Opponent played ${DEFS["b-unit-1"]!.name}`);
    expect(entry!.seat).toBe("p2");
    expect(entry!.cardRefs).toEqual([SAMPLES.cardPlayed.card]);
  });

  it("says when a spell was played with Flow", () => {
    const flow: GameEvent = { ...SAMPLES.cardPlayed, playedVia: "flow" };
    const [entry] = formatEvents([flow], { view, defs: DEFS, viewer: "p1" });
    expect(entry!.text).toBe(`Opponent played ${DEFS["b-unit-1"]!.name} with Flow`);
  });

  it("names a killed unit through its public trash id", () => {
    const trash = view.battlefields[0]!.card;
    const killed: GameEvent = { ...SAMPLES.unitKilled, trashId: trash, attributedTo: null };
    const [entry] = formatEvents([killed], { view, defs: DEFS, viewer: "p1" });
    expect(entry!.text).toContain(DEFS[view.cards[trash]!.defId]!.name);
    expect(entry!.cardRefs).toContain(trash);
  });
});

describe("formatEvents: tokens (#51)", () => {
  const view = projectState(createGame(duelConfig(3), DEFS), "p1");

  it("names a dead token by the event that says it ceased to exist", () => {
    const ceased = SAMPLES.tokenCeasedToExist;
    const killed: GameEvent = { ...SAMPLES.unitKilled, trashId: ceased.card, attributedTo: null };
    const entries = formatEvents([killed, ceased], { view, defs: DEFS, viewer: "p1" });
    const name = DEFS["b-unit-1"]!.name;
    expect(entries.map((entry) => entry.text)).toEqual([
      `Opponent's ${name} died to lethal damage`,
      `${name} token ceased to exist`,
    ]);
    expect(entries[1]!.minor).toBe(true);
  });
});

describe("formatEvents: zone steps (#49)", () => {
  const view = projectState(createGame(duelConfig(3), DEFS), "p1");

  it("names a revealed card by its public print", () => {
    const revealed: GameEvent = { ...SAMPLES.revealed, defIds: ["b-unit-1"] };
    const [entry] = formatEvents([revealed], { view, defs: DEFS, viewer: "p2" });
    expect(entry!.text).toBe(`Opponent revealed ${DEFS["b-unit-1"]!.name}`);
  });

  it("shows the opponent's look and burn as counts only", () => {
    const entries = formatEvents([SAMPLES.looked, SAMPLES.burned], {
      view,
      defs: DEFS,
      viewer: "p1",
    });
    expect(entries.map((entry) => entry.text)).toEqual([
      "You looked at the top 3 cards of Opponent's deck",
      "Opponent burned 1 card from their deck",
    ]);
    expect(entries.every((entry) => entry.cardRefs.length === 0)).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  English, official vocabulary (#150)                              */
/* ---------------------------------------------------------------- */

/** Every sample as p1 sees it: the sample ids are unknown, so generic nouns. */
const ENGLISH: { [K in GameEvent["kind"]]: string } = {
  turnStarted: "Turn 3 · You",
  phaseStarted: "Main phase",
  stepStarted: "Scoring step",
  burnOut:
    "Opponent burned out: 4 cards went from the trash back to the deck and you gained 1 point",
  gameEnded: "You won the game",
  runeActivated: "You recycled a Rune and added 1 Fury Power",
  cardPlayed: `Opponent played ${DEFS["b-unit-1"]!.name}`,
  cardResolved: "A card finished resolving",
  attached: "You attached a card to a card",
  abilityActivated: "You used an ability of a card",
  cardsDrawn: "Opponent drew 1 card",
  mulliganChosen: "You locked in your mulligan",
  mulligan: "You mulliganed 2 cards",
  battlefieldChosen: "You chose a battlefield",
  battlefieldsRevealed: "Battlefields revealed",
  coinToss: "Opponent won the coin toss",
  turnOrderChosen: "Opponent chose to go second",
  decisionRequested: "You may use an optional effect",
  optionalSkipped: "An optional effect was skipped: nothing valid to choose",
  decided: "You decided",
  targeted: "You targeted a card and a card",
  countered: "Opponent's spell was countered",
  chainItemRemoved: "Opponent's triggered ability left the chain: no legal targets",
  tokenCeasedToExist: `${DEFS["b-unit-1"]!.name} token ceased to exist`,
  playedCardEntered: "A card entered the Board",
  cleanup: "Combat Cleanup",
  unitKilled: "Opponent's unit died to lethal damage",
  battlefieldControlLost: "You lost control of a Battlefield",
  recalled: "A card returned to Opponent's Base",
  cardHidden: "You hid a card at a Battlefield",
  hiddenRemoved: "Opponent's hidden card at a Battlefield went to the trash",
  pointsGained: "You gained 2 points",
  pointsLost: "Opponent lost 1 point",
  scored: "You conquered a Battlefield and scored",
  finalPointDenied:
    "You conquered a Battlefield without having scored every Battlefield: a draw instead of the final point",
  controlEstablished: "Opponent took control of a Battlefield",
  showdownStaged: "Showdown staged at a Battlefield",
  showdownStarted: "Showdown at a Battlefield: you have Focus",
  focusPassed: "You passed Focus to Opponent",
  showdownEnded: "Opponent passed Focus; Showdown at a Battlefield ended",
  combatStaged: "Combat staged at a Battlefield",
  combatStarted: "You attacked Opponent at a Battlefield",
  combatDamageAssigned: "You assigned damage: 2 to a unit and 1 to a unit",
  damageDealt: "A unit took 3 damage",
  damagePrevented: "2 damage to a unit was prevented",
  unitDesignated: "A unit became an Attacker at a Battlefield",
  mightGiven: "A card gave +1 Might to a unit this turn",
  unitsHealed: "A unit and a unit were healed",
  combatEnded: "You won the Combat at a Battlefield",
  unitMoved: "A unit moved from your Base to a Battlefield",
  controllerChanged: "Opponent took control of a card from you",
  exhausted: "A card was exhausted",
  readied: "You readied a card",
  stunned: "A unit was stunned",
  becameEmpowered: "A card became Empowered",
  becameMighty: "A unit became Mighty",
  mightChanged: "A unit's Might changed from 4 to 10",
  countersChanged: "A card spent 1 buff",
  xpChanged: "You gained 2 XP",
  runesChanneled: "Opponent channeled 1 Rune",
  drew: "Opponent drew 2 cards",
  discarded: "You discarded a card at random",
  recycled: "You recycled 2 cards",
  banished: "A card was banished",
  returnedToHand: "A card returned to your hand",
  leftBoard: "A card left the board",
  revealed: "You revealed a card",
  looked: "You looked at the top 3 cards of Opponent's deck",
  predicted: "You predicted 2 cards and recycled 1",
  burned: "Opponent burned 1 card from their deck",
};

/**
 * pt-BR words the old log used. Checked on every formatted line: only words
 * that cannot be English, so a card name or an English line never trips it.
 */
const PT_BR_WORDS =
  /[À-ÿ]|\b(?:turno|fase|etapa|jogou|comprou|venceu|partida|ganhou|perdeu|gastou|recebeu|moveu|voltou|voltaram|morreu|sofreu|esgotou|reciclou|adicionou|trocou|manteve|desistiu|atacou|distribuiu|causou|curad[ao]s?|passou|tomou|conquistou|pontuou|canalizou|exaurida|preparada|atordoada|decidiu|precisa|carta|cartas|unidade|campo|batalha|runa|runas|ponto|pontos|dano|limpeza|confronto|combate|foco|oponente|descarte|baralho|marcador(?:es)?|descartou|banida|revelou|olhou|previu|queimou|topo|ao acaso|uma|foi|foram|terminou|vencedor)\b/i;
/** The source check also catches the short pt-BR function words. */
const PT_BR = new RegExp(`${PT_BR_WORDS.source}|\\b(?:de|do|da|em|para|com|sem|base de)\\b`, "i");

/** The string and template literals of a TS source, `${…}` parts removed. */
function literalsOf(source: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < source.length; i++) {
    const quote = source[i]!;
    if (source.startsWith("//", i)) {
      i = source.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (source.startsWith("/*", i)) {
      i = source.indexOf("*/", i) + 1;
      continue;
    }
    if (quote !== '"' && quote !== "'" && quote !== "`") continue;
    let text = "";
    let depth = 0;
    for (i++; i < source.length; i++) {
      const char = source[i]!;
      if (char === "\\") {
        text += source[++i];
        continue;
      }
      if (quote === "`" && depth === 0 && source.startsWith("${", i)) {
        depth = 1;
        text += " ";
        i++;
        continue;
      }
      if (depth > 0) {
        // Inside `${…}`: nested literals are found by the outer loop's next pass.
        if (char === "{") depth++;
        else if (char === "}") depth--;
        else if (char === '"' || char === "`") {
          const end = source.indexOf(char, i + 1);
          out.push(...literalsOf(source.slice(i, end + 1)));
          i = end;
        }
        continue;
      }
      if (char === quote) break;
      text += char;
    }
    out.push(text);
  }
  return out;
}

describe("formatEvents in English (#150)", () => {
  const view = projectState(createGame(duelConfig(3), DEFS), "p1");
  const one = (event: GameEvent, viewer: Seat = "p1") =>
    formatEvents([event], {
      view: projectState(createGame(duelConfig(3), DEFS), viewer),
      defs: DEFS,
      viewer,
    })[0]!;

  for (const [kind, text] of Object.entries(ENGLISH)) {
    it(`writes ${kind} as "${text}"`, () => {
      const event = SAMPLES[kind as GameEvent["kind"]];
      expect(formatEvents([event], { view, defs: DEFS, viewer: "p1" })[0]!.text).toBe(text);
    });
  }

  it("names the seats from the viewer's side", () => {
    expect(one(SAMPLES.turnStarted, "p2").text).toBe("Turn 3 · Opponent");
    // 735: an Additional Turn says so in its header.
    expect(one({ ...SAMPLES.turnStarted, extra: true }).text).toBe(
      "Turn 3 · You · Additional Turn",
    );
    expect(one(SAMPLES.cardPlayed, "p2").text).toBe(`You played ${DEFS["b-unit-1"]!.name}`);
    expect(one(SAMPLES.showdownStarted, "p2").text).toBe(
      "Showdown at a Battlefield: Opponent has Focus",
    );
    expect(one(SAMPLES.recalled, "p2").text).toBe("A card returned to your Base");
    expect(one(SAMPLES.unitKilled, "p2").text).toBe("Your unit died to lethal damage");
    expect(one({ kind: "mulligan", seat: "p2", count: 0 }, "p2").text).toBe(
      "You kept your opening hand",
    );
    expect(one({ kind: "mulligan", seat: "p2", count: 0 }).text).toBe(
      "Opponent kept their opening hand",
    );
    expect(one({ kind: "mulliganChosen", seat: "p2" }, "p2").text).toBe(
      "You locked in your mulligan",
    );
    expect(one({ kind: "mulliganChosen", seat: "p2" }).text).toBe(
      "Opponent locked in their mulligan",
    );
  });

  it("covers the other branches in English", () => {
    expect(one({ kind: "phaseStarted", turn: 3, phase: "channel" }).text).toBe("Channel phase");
    expect(
      one({
        kind: "runeActivated",
        seat: "p1",
        rune: id("c900"),
        ability: "exhaust",
        added: { energy: 2 },
      }).text,
    ).toBe("You exhausted a Rune and added 2 Energy");
    expect(one({ kind: "burnOut", seat: "p1", recycled: 0, pointTo: "p2" }).text).toBe(
      "You burned out with an empty trash and Opponent gained 1 point",
    );
    expect(one({ kind: "gameEnded", winner: "p2", reason: "concede" }).text).toBe(
      "Opponent won: you conceded",
    );
    expect(one({ ...SAMPLES.scored, method: "hold" }).text).toBe(
      "You held a Battlefield and scored",
    );
    expect(one({ ...SAMPLES.cleanup, special: "ending" }).text).toBe("Ending Cleanup");
    expect(one({ ...SAMPLES.cleanup, special: null }).text).toBe("Cleanup");
    expect(one({ ...SAMPLES.combatEnded, result: "noResult" }).text).toBe(
      "The Combat at a Battlefield ended with no winner",
    );
    expect(one({ ...SAMPLES.runesChanneled, seat: "p1", runes: [id("c1"), id("c2")] }).text).toBe(
      "You channeled 2 Runes",
    );
    expect(one({ ...SAMPLES.looked, seat: "p2" }).text).toBe(
      "Opponent looked at the top 3 cards of their deck",
    );
    expect(one({ ...SAMPLES.drew, seat: "p1" }).text).toBe("You drew a card and a card");
    expect(one({ ...SAMPLES.discarded, random: false }).text).toBe("You discarded a card");
    expect(one({ ...SAMPLES.xpChanged, amount: -3 }).text).toBe("You spent 3 XP");
    expect(one({ ...SAMPLES.countersChanged, counter: "power", added: 2 }).text).toBe(
      "A card gained 2 power counters",
    );
    expect(one({ ...SAMPLES.countersChanged, spent: false }).text).toBe("A card lost 1 buff");
    expect(one({ ...SAMPLES.unitsHealed, units: [id("c903")] }).text).toBe("A unit was healed");
    expect(one({ ...SAMPLES.cardsDrawn, seat: "p1", cards: [id("c1"), id("c2")] }).text).toBe(
      "You drew 2 cards",
    );
  });

  it("names cards with the seat words around them", () => {
    const [a, b] = view.players.p1.hand;
    const nameOf = (cid: CardInstanceId) => DEFS[view.cards[cid]!.defId]!.name;
    const bfCard = view.battlefields[0]!.card;
    const ctx = { view, defs: DEFS, viewer: "p1" as Seat };
    const line = (event: GameEvent) => formatEvents([event], ctx)[0]!;

    const killed = line({ ...SAMPLES.unitKilled, owner: "p1", trashId: a!, attributedTo: b! });
    expect(killed.text).toBe(`Your ${nameOf(a!)} died to lethal damage (by ${nameOf(b!)})`);
    expect(killed.cardRefs).toEqual([a, b]);
    expect(line({ ...SAMPLES.damageDealt, target: a!, source: b! }).text).toBe(
      `${nameOf(b!)} dealt 3 damage to ${nameOf(a!)}`,
    );
    expect(line({ kind: "cardsDrawn", seat: "p1", cards: [a!, b!] }).text).toBe(
      `You drew ${nameOf(a!)} and ${nameOf(b!)}`,
    );
    expect(
      line({
        kind: "unitMoved",
        unit: a!,
        from: { kind: "base", seat: "p1" },
        to: { kind: "battlefield", id: bfCard },
        by: "p1",
      }).text,
    ).toBe(`${nameOf(a!)} moved from your Base to ${nameOf(bfCard)}`);
  });

  it("uses the object forms when the viewer is on the other side", () => {
    expect(one(SAMPLES.focusPassed, "p2").text).toBe("Opponent passed Focus to you");
    expect(one(SAMPLES.combatStarted, "p2").text).toBe("Opponent attacked you at a Battlefield");
    expect(one(SAMPLES.controllerChanged, "p2").text).toBe(
      "You took control of a card from Opponent",
    );
    expect(one(SAMPLES.burnOut, "p2").text).toBe(
      "You burned out: 4 cards went from the trash back to the deck and Opponent gained 1 point",
    );
    expect(one(SAMPLES.combatEnded, "p2").text).toBe("Opponent won the Combat at a Battlefield");
  });

  it("the pt-BR guard catches the lines the old log wrote", () => {
    const old = [
      "p1 venceu a partida",
      "p1 esgotou uma runa e adicionou 1 de Energia",
      "p2 trocou 2 cartas (mulligan)",
      "p1 venceu: o oponente desistiu",
      "p1 atacou p2 em um campo de batalha",
      "Jinx foi curada",
      "p2 sofreu Burn Out com o descarte vazio",
      "p1 passou a controlar Zaun",
      "p2 canalizou 2 runas",
      "Jinx foi atordoada",
    ];
    for (const line of old) expect(line).toMatch(PT_BR_WORDS);
    expect("You do not have Focus").not.toMatch(PT_BR_WORDS);
  });

  it("leaves no pt-BR string in log.ts", () => {
    const source = readFileSync(
      new URL("../../../src/lib/sim/client/log.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/[À-ÿ]/);
    const literals = literalsOf(source);
    // Templates are read with their `${…}` parts blanked.
    expect(literals.some((literal) => literal.includes("died"))).toBe(true);
    expect(literals).toContain(" (by  )");
    for (const literal of literals) expect(literal).not.toMatch(PT_BR);
  });
});

/* ---------------------------------------------------------------- */
/*  The 10-turn smoke game                                          */
/* ---------------------------------------------------------------- */

describe("formatEvents on the 10-turn smoke game", () => {
  const run = playTurns(11);
  const allEvents = run.batches.flatMap((batch) => batch.events);

  it("covers draws, plays and turns in the run", () => {
    const kinds = new Set(allEvents.map((event) => event.kind));
    for (const kind of ["turnStarted", "cardsDrawn", "cardPlayed", "runeActivated"] as const) {
      expect(kinds.has(kind)).toBe(true);
    }
  });

  for (const viewer of SEATS) {
    it(`gives clean lines for ${viewer}, per intent and in one go`, () => {
      const perBatch = formatPerBatch(run.batches, viewer);
      expect(perBatch).toHaveLength(allEvents.length);
      expectClean(perBatch);

      const whole = formatEvents(allEvents, {
        view: projectState(run.state, viewer),
        defs: DEFS,
        viewer,
      });
      expect(whole).toHaveLength(allEvents.length);
      expectClean(whole);
      expect(whole.map((entry) => entry.turn)).toEqual(perBatch.map((entry) => entry.turn));
    });

    it(`refers only to cards ${viewer} can see or saw played`, () => {
      for (const batch of run.batches) {
        const view = projectState(batch.after, viewer);
        const entries = formatEvents(batch.events, { view, defs: DEFS, viewer });
        const played = new Set<CardInstanceId>(
          batch.events.flatMap((event) => (event.kind === "cardPlayed" ? [event.card] : [])),
        );
        const trash = new Set<CardInstanceId>(
          batch.events.flatMap((event) => (event.kind === "unitKilled" ? [event.trashId] : [])),
        );
        for (const entry of entries) {
          for (const ref of entry.cardRefs) {
            const seen = view.cards[ref] !== undefined || played.has(ref) || trash.has(ref);
            expect(seen, `${ref} in ${entry.text}`).toBe(true);
          }
        }
      }
    });
  }

  it("shows the opponent's draw without the card's name, the viewer's own with it", () => {
    const viewer: Seat = "p1";
    let own = 0;
    let theirs = 0;
    for (const batch of run.batches) {
      const view = projectState(batch.after, viewer);
      const entries = formatEvents(batch.events, { view, defs: DEFS, viewer });
      batch.events.forEach((event, index) => {
        if (event.kind !== "cardsDrawn") return;
        const entry = entries[index]!;
        expect(entry.kind).toBe("cardsDrawn");
        expect(entry.seat).toBe(event.seat);
        const names = event.cards.map((card) => DEFS[batch.after.cards[card]!.defId]!.name);
        if (event.seat === viewer) {
          own += 1;
          for (const name of names) expect(entry.text).toContain(name);
          expect(entry.cardRefs).toEqual(event.cards);
        } else {
          theirs += 1;
          expect(entry.text).toBe("Opponent drew 1 card");
          expect(entry.cardRefs).toEqual([]);
        }
      });
    }
    expect(own).toBeGreaterThan(0);
    expect(theirs).toBeGreaterThan(0);
  });

  it("does not name the opponent's draw even when given the full state", () => {
    const batch = run.batches.find((b) =>
      b.events.some((event) => event.kind === "cardsDrawn" && event.seat === "p2"),
    )!;
    const entries = formatEvents(batch.events, { view: batch.after, defs: DEFS, viewer: "p1" });
    const draw = entries.find((entry) => entry.kind === "cardsDrawn" && entry.seat === "p2")!;
    expect(draw.text).toBe("Opponent drew 1 card");
    expect(draw.cardRefs).toEqual([]);
  });

  it("never names a card hidden from the viewer, even from the full state", () => {
    const hidden = run.state.players.p2.hand[0]!;
    const event: GameEvent = { kind: "recalled", card: hidden, seat: "p2" };
    const [entry] = formatEvents([event], { view: run.state, defs: DEFS, viewer: "p1" });
    expect(entry!.text).toBe("A card returned to Opponent's Base");
    expect(entry!.cardRefs).toEqual([]);
  });

  it("has one header per turn, at the start of its turn", () => {
    for (const viewer of SEATS) {
      const entries = formatPerBatch(run.batches, viewer);
      const headers = entries.filter((entry) => entry.kind === "turnStarted");
      expect(headers.map((entry) => entry.turn)).toEqual(
        Array.from({ length: TURNS + 1 }, (_, i) => i + 1),
      );
      // #773: the number is the Turn Player's own count, the one the panel shows.
      const own: Record<string, number> = { p1: 0, p2: 0 };
      for (const header of headers) {
        own[header.seat!]! += 1;
        expect(header.text).toBe(
          `Turn ${own[header.seat!]} · ${header.seat === viewer ? "You" : "Opponent"}`,
        );
      }

      const groups = groupLogByTurn(entries);
      // Setup (mulligans, turn 0) has no header; every turn after it has one.
      expect(groups.map((group) => group.turn)).toEqual(
        Array.from({ length: TURNS + 2 }, (_, i) => i),
      );
      expect(groups[0]!.header).toBeNull();
      for (const group of groups.slice(1)) {
        expect(group.header?.kind).toBe("turnStarted");
        expect(group.entries.every((entry) => entry.turn === group.turn)).toBe(true);
        expect(group.entries.some((entry) => entry.kind === "turnStarted")).toBe(false);
      }
    }
  });
});

describe("showdownEnded names who passed Focus last (#733)", () => {
  const ended = (passedBy?: Seat): GameEvent =>
    passedBy === undefined
      ? { kind: "showdownEnded", battlefield: id("c906") }
      : { kind: "showdownEnded", battlefield: id("c906"), passedBy };
  const line = (event: GameEvent, viewer: Seat) =>
    formatEvents([event], {
      view: projectState(createGame(duelConfig(3), DEFS), viewer),
      defs: DEFS,
      viewer,
    })[0]!.text;

  it("shows the opponent's closing pass before the end of the Showdown", () => {
    expect(line(ended("p2"), "p1")).toBe("Opponent passed Focus; Showdown at a Battlefield ended");
  });
  it("shows the viewer's own closing pass", () => {
    expect(line(ended("p1"), "p1")).toBe("You passed Focus; Showdown at a Battlefield ended");
  });
  it("names the bot 'Bot' when the match is against it (#749)", () => {
    const entries = formatEvents([ended("p2")], {
      view: projectState(createGame(duelConfig(3), DEFS), "p1"),
      defs: DEFS,
      viewer: "p1",
      opponentName: "Bot",
    });
    expect(entries[0]!.text).toBe("Bot passed Focus; Showdown at a Battlefield ended");
  });
  it("keeps the plain line when no one is named", () => {
    expect(line(ended(), "p1")).toBe("Showdown at a Battlefield ended");
  });
});
