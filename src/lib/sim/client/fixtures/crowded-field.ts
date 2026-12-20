/**
 * #1078: um battlefield controlado por p1, lotado (Recruit x4, Daring Poro,
 * Clockwork Keeper x2, Sneaky Deckhand e uma Facedown), com outra Sneaky
 * Deckhand [Hidden] na mão: selecionar essa carta mostra "Play here" sobre o
 * campo cheio. Os intents são de uma partida real do motor (deck/seed fixos);
 * o campo é a Bandle Scouts' Academy para repetir o print da issue.
 */

import type {
  CardDefinition,
  CardDefinitionMap,
  GameConfigInput,
  IntentInput,
} from "@/lib/sim/engine";
import { DECK_A, DECK_B, DECK_DEFS } from "./decks";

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

export const CROWDED_FIELD_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "a-bf-2": free("a-bf-2", "battlefield", { name: "Bandle Scouts' Academy", domains: [] }),
  "a-crowd-recruit": free("a-crowd-recruit", "unit", { name: "Recruit", might: 1 }),
  "a-crowd-poro": free("a-crowd-poro", "unit", { name: "Daring Poro", might: 2 }),
  "a-crowd-keeper": free("a-crowd-keeper", "unit", { name: "Clockwork Keeper", might: 3 }),
  "a-crowd-hidden": free("a-crowd-hidden", "unit", {
    name: "Sneaky Deckhand",
    might: 2,
    keywords: [{ id: "hidden" }],
  }),
};

export const CROWDED_FIELD_CONFIG: GameConfigInput = {
  seed: 7,
  mode: "duel",
  players: {
    p1: {
      ...DECK_A,
      mainDeck: [
        ...Array<string>(10).fill("a-crowd-recruit"),
        ...Array<string>(3).fill("a-crowd-poro"),
        ...Array<string>(3).fill("a-crowd-keeper"),
        ...Array<string>(4).fill("a-crowd-hidden"),
      ],
    },
    p2: DECK_B,
  },
};

export const CROWDED_FIELD_INTENTS: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c70",
    location: { kind: "base", seat: "p1" },
    payWith: [],
  },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c71",
    location: { kind: "base", seat: "p1" },
    payWith: [],
  },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c73",
    location: { kind: "base", seat: "p1" },
    payWith: [],
  },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["c83", "c86", "c89"],
    destination: { kind: "battlefield", id: "c28" },
  },
  { type: "passFocus", seat: "p1" },
  { type: "passFocus", seat: "p2" },
  {
    type: "hide",
    seat: "p1",
    cardId: "c72",
    battlefieldId: "c28",
    payWith: [{ runeId: "c79", ability: "recycle" }],
  },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c96",
    location: { kind: "battlefield", id: "c28" },
    payWith: [],
  },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c80",
    location: { kind: "battlefield", id: "c28" },
    payWith: [],
  },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c117",
    location: { kind: "battlefield", id: "c28" },
    payWith: [],
  },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c126",
    location: { kind: "battlefield", id: "c28" },
    payWith: [],
  },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  {
    type: "playCard",
    seat: "p1",
    cardId: "c135",
    location: { kind: "battlefield", id: "c28" },
    payWith: [],
  },
];
