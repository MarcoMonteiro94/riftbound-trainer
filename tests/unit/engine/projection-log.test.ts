import { describe, expect, it } from "vitest";
import {
  HIDDEN_CARD_ID,
  HIDDEN_DEF_ID,
  createGame,
  projectEvents,
  projectLogEntry,
  projectState,
  seenCardsFor,
  visibleCards,
  type ApplyResult,
  type GameEvent,
  type Intent,
} from "@/lib/sim/engine";
import { formatEvents } from "@/lib/sim/client/log";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const CONFIG = duelConfig(7);
const STATE = createGame(CONFIG, DECK_DEFS);

function typed<T extends GameEvent["kind"]>(
  event: Extract<GameEvent, { kind: T }>,
): Extract<GameEvent, { kind: T }> {
  return event;
}

describe("projectEvents: hidden card ids", () => {
  const p1Hand = STATE.players.p1.hand;
  const p2Hand = STATE.players.p2.hand;
  const before = STATE;
  const after = STATE;

  const events: GameEvent[] = [
    typed({ kind: "cardsDrawn", seat: "p2", cards: [p2Hand[0]!, p2Hand[1]!] }),
    typed({ kind: "drew", seat: "p1", cards: [p1Hand[0]!, p1Hand[1]!] }),
    typed({
      kind: "looked",
      seat: "p1",
      owner: "p2",
      count: 2,
      cards: [STATE.players.p2.mainDeck[0]!, STATE.players.p2.mainDeck[1]!],
    }),
    typed({ kind: "discarded", seat: "p2", cards: [p2Hand[2]!], random: true }),
    typed({ kind: "burned", seat: "p1", cards: [STATE.players.p1.mainDeck[0]!] }),
    typed({
      kind: "revealed",
      seat: "p1",
      cards: [p1Hand[2]!],
      defIds: [STATE.cards[p1Hand[2]!]!.defId],
    }),
  ];

  it("replaces hidden ids with the placeholder and keeps list lengths", () => {
    const projected = projectEvents(before, after, events, "p1");
    const cardsDrawn = projected[0] as Extract<GameEvent, { kind: "cardsDrawn" }>;
    const drew = projected[1] as Extract<GameEvent, { kind: "drew" }>;
    const looked = projected[2] as Extract<GameEvent, { kind: "looked" }>;
    const discarded = projected[3] as Extract<GameEvent, { kind: "discarded" }>;
    const burned = projected[4] as Extract<GameEvent, { kind: "burned" }>;
    const revealed = projected[5] as Extract<GameEvent, { kind: "revealed" }>;

    expect(cardsDrawn.cards).toEqual([HIDDEN_CARD_ID, HIDDEN_CARD_ID]);
    expect(drew.cards).toEqual([p1Hand[0]!, p1Hand[1]!]);
    expect(looked.cards).toEqual([HIDDEN_CARD_ID, HIDDEN_CARD_ID]);
    expect(looked.count).toBe(2);
    expect(discarded.cards).toEqual([HIDDEN_CARD_ID]);
    // A Main Deck is secret even from its owner.
    expect(burned.cards).toEqual([HIDDEN_CARD_ID]);
    expect(revealed.cards).toEqual([p1Hand[2]!]);
    expect(revealed.defIds).toEqual([STATE.cards[p1Hand[2]!]!.defId]);
  });

  it("keeps the owner's hand readable and hides the opponent's hand from p2's side", () => {
    const projected = projectEvents(before, after, events, "p2");
    const cardsDrawn = projected[0] as Extract<GameEvent, { kind: "cardsDrawn" }>;
    const drew = projected[1] as Extract<GameEvent, { kind: "drew" }>;
    expect(cardsDrawn.cards).toEqual([p2Hand[0]!, p2Hand[1]!]);
    expect(drew.cards).toEqual([HIDDEN_CARD_ID, HIDDEN_CARD_ID]);
  });

  it("does not mutate the input events", () => {
    const raw = structuredClone(events);
    projectEvents(before, after, events, "p1");
    expect(events).toEqual(raw);
  });
});

describe("projectEvents: hidden source defIds", () => {
  const hidden = STATE.players.p2.hand[0]!;
  const hiddenDef = STATE.cards[hidden]!.defId;
  const visible = STATE.players.p1.hand[0]!;
  const visibleDef = STATE.cards[visible]!.defId;
  const before = STATE;
  const after = STATE;

  const events: GameEvent[] = [
    typed({
      kind: "abilityActivated",
      seat: "p2",
      source: hidden,
      defId: hiddenDef,
      abilityId: "x",
      item: null,
    }),
    typed({
      kind: "abilityActivated",
      seat: "p1",
      source: visible,
      defId: visibleDef,
      abilityId: "x",
      item: null,
    }),
    typed({
      kind: "targeted",
      seat: "p2",
      item: "ci1" as never,
      source: hidden,
      sourceType: "ability",
      targets: [hidden, visible],
      snapshot: [
        { target: hidden, owner: "p2", controller: "p2" },
        { target: visible, defId: visibleDef, owner: "p1", controller: "p1" },
      ],
      sourceDefId: hiddenDef,
    }),
    typed({ kind: "cardPlayed", seat: "p2", card: hidden, defId: hiddenDef, item: "ci2" as never }),
    typed({
      kind: "unitKilled",
      unit: visible,
      owner: "p1",
      trashId: hidden,
      cause: "instruction",
      attributedTo: hidden,
      lookBack: {
        card: { ...STATE.cards[hidden]!, seenBy: ["p2"] },
        where: { zone: "base", seat: "p2" },
      },
    }),
  ];

  it("scrubs defIds of hidden sources and keeps public ones", () => {
    const projected = projectEvents(before, after, events, "p1");
    const hiddenAbility = projected[0] as Extract<GameEvent, { kind: "abilityActivated" }>;
    const visibleAbility = projected[1] as Extract<GameEvent, { kind: "abilityActivated" }>;
    const targeted = projected[2] as Extract<GameEvent, { kind: "targeted" }>;
    const cardPlayed = projected[3] as Extract<GameEvent, { kind: "cardPlayed" }>;
    const unitKilled = projected[4] as Extract<GameEvent, { kind: "unitKilled" }>;

    expect(hiddenAbility.source).toBe(HIDDEN_CARD_ID);
    expect(hiddenAbility.defId).toBe(HIDDEN_DEF_ID);
    expect(visibleAbility.source).toBe(visible);
    expect(visibleAbility.defId).toBe(visibleDef);

    expect(targeted.source).toBe(HIDDEN_CARD_ID);
    expect(targeted.sourceDefId).toBe(HIDDEN_DEF_ID);
    expect(targeted.targets).toEqual([HIDDEN_CARD_ID, visible]);
    expect(targeted.snapshot?.[0]).toEqual({
      target: HIDDEN_CARD_ID,
      owner: "p2",
      controller: "p2",
    });
    expect(targeted.snapshot?.[1]?.target).toBe(visible);
    expect(targeted.snapshot?.[1]?.defId).toBe(visibleDef);

    // cardPlayed.defId is public by rule.
    expect(cardPlayed.card).toBe(HIDDEN_CARD_ID);
    expect(cardPlayed.defId).toBe(hiddenDef);

    expect(unitKilled.unit).toBe(visible);
    expect(unitKilled.trashId).toBe(HIDDEN_CARD_ID);
    expect(unitKilled.attributedTo).toBe(HIDDEN_CARD_ID);
    expect(unitKilled.lookBack?.card.id).toBe(HIDDEN_CARD_ID);
    expect(unitKilled.lookBack?.card.defId).toBe(HIDDEN_DEF_ID);
    expect("seenBy" in (unitKilled.lookBack?.card ?? {})).toBe(false);
  });
});

describe("seenCardsFor and projectLogEntry", () => {
  it("keeps only what the viewer saw, in either state", () => {
    const state = STATE;
    const p1Card = state.players.p1.hand[0]!;
    const p2Card = state.players.p2.hand[0]!;
    const events: GameEvent[] = [
      typed({ kind: "drew", seat: "p1", cards: [p1Card] }),
      typed({ kind: "drew", seat: "p2", cards: [p2Card] }),
    ];
    const seenP1 = seenCardsFor(state, state, events, "p1");
    expect(seenP1).toEqual({ [p1Card]: state.cards[p1Card]!.defId });
    const seenP2 = seenCardsFor(state, state, events, "p2");
    expect(seenP2).toEqual({ [p2Card]: state.cards[p2Card]!.defId });
  });

  it("writes the minimal intent and formats the log without losing counts", () => {
    const state = STATE;
    const p1Card = state.players.p1.hand[0]!;
    const p2Card = state.players.p2.hand[0]!;
    const hiddenDeckCard = state.players.p2.mainDeck[0]!;
    const events: GameEvent[] = [
      typed({ kind: "drew", seat: "p1", cards: [p1Card] }),
      typed({ kind: "cardsDrawn", seat: "p2", cards: [p2Card, state.players.p2.hand[1]!] }),
      typed({ kind: "looked", seat: "p1", owner: "p2", count: 1, cards: [hiddenDeckCard] }),
    ];
    const intent: Intent = { type: "mulligan", seat: "p1", cardIds: [p1Card] };
    const result: ApplyResult = { intent, state, events };
    const entry = projectLogEntry(state, result, "p1");

    expect(entry.intent).toEqual({ type: "mulligan", seat: "p1" });
    expect(Object.keys(entry.intent).sort()).toEqual(["seat", "type"]);
    expect(JSON.stringify(entry)).not.toContain(p2Card);
    expect(JSON.stringify(entry)).not.toContain(hiddenDeckCard);

    const p1Event = entry.events[0] as Extract<GameEvent, { kind: "drew" }>;
    expect(p1Event.cards).toEqual([p1Card]);
    const p2Event = entry.events[1] as Extract<GameEvent, { kind: "cardsDrawn" }>;
    expect(p2Event.cards).toHaveLength(2);
    const lookedEvent = entry.events[2] as Extract<GameEvent, { kind: "looked" }>;
    expect(lookedEvent.cards).toEqual([HIDDEN_CARD_ID]);

    const view = projectState(state, "p1");
    const lines = formatEvents(entry.events, {
      view,
      defs: DECK_DEFS,
      viewer: "p1",
      seen: entry.seen,
    });
    expect(lines[0]!.text).toContain(DECK_DEFS[state.cards[p1Card]!.defId]!.name);
    expect(lines[1]!.text).toBe("Opponent drew 2 cards");
    expect(lines[2]!.text).toBe("You looked at the top 1 card of Opponent's deck");
  });

  it("never includes card ids of the opponent's hidden zones in seen", () => {
    const hiddenIds = [...STATE.players.p2.hand, ...STATE.players.p2.mainDeck];
    const visibleP1 = visibleCards(STATE, "p1");
    for (const id of hiddenIds) expect(visibleP1.has(id)).toBe(false);
    const events: GameEvent[] = hiddenIds
      .slice(0, 3)
      .map((id) => typed({ kind: "drew", seat: "p2", cards: [id] }));
    expect(Object.keys(seenCardsFor(STATE, STATE, events, "p1"))).toEqual([]);
  });
});
