/**
 * #1295: a full board for the main-button position matrix: a spell on the
 * Chain (so the chain/showdown action is present), eleven cards in p1's hand
 * and ten units per side spread over the two battlefields (five each). Built
 * from the same deterministic config as the `spell-on-chain` scenario.
 */

import { produce } from "immer";
import { mintInstanceId, type CardInstanceId, type GameState } from "@/lib/sim/engine";
import { createMatchController } from "../match-controller";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "./decks";

const SEED = 7;

/** Real printed names so the full board renders the catalogue battlefields and units. */
export const MAIN_BUTTON_FULL_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "a-bf-1": { ...DECK_DEFS["a-bf-1"]!, name: "Abandoned Hall" },
  "a-bf-2": { ...DECK_DEFS["a-bf-2"]!, name: "Bandle Scouts' Academy" },
  "a-bf-3": { ...DECK_DEFS["a-bf-3"]!, name: "Navori Fighting Pit" },
  "b-bf-1": { ...DECK_DEFS["b-bf-1"]!, name: "Navori Fighting Pit" },
  "b-bf-2": { ...DECK_DEFS["b-bf-2"]!, name: "Abandoned Hall" },
  "b-bf-3": { ...DECK_DEFS["b-bf-3"]!, name: "Bandle Scouts' Academy" },
  "a-unit-2": { ...DECK_DEFS["a-unit-2"]!, name: "Mystic Poro", might: 2 },
  "a-spell": { ...DECK_DEFS["a-spell"]!, name: "Flash" },
};

export interface MainButtonFull {
  readonly state: GameState;
}

function build(): MainButtonFull {
  const config = duelConfig(SEED);
  const start = createMatchController({
    config,
    defs: MAIN_BUTTON_FULL_DEFS,
    viewer: "p1",
    initialIntents: [
      { type: "mulligan", seat: "p1", cardIds: [] },
      { type: "mulligan", seat: "p2", cardIds: [] },
      { type: "startGame", seat: "p1" },
      {
        type: "playCard",
        seat: "p1",
        cardId: "c73",
        payWith: [{ runeId: "c78", ability: "exhaust" }],
      },
    ],
  }).getState();
  const state = produce(start, (draft) => {
    const fillHand = (seat: "p1" | "p2", count: number) => {
      const hand = draft.players[seat].hand;
      const deck = draft.players[seat].mainDeck;
      const take = Math.max(0, count - hand.length);
      hand.push(...deck.splice(0, take));
    };
    fillHand("p1", 11);
    fillHand("p2", 11);
    const addUnits = (
      battlefield: (typeof draft.battlefields)[number],
      seat: "p1" | "p2",
      count: number,
    ) => {
      for (let index = 0; index < count; index += 1) {
        const id: CardInstanceId = mintInstanceId(draft);
        draft.cards[id] = {
          id,
          defId: "a-unit-2",
          owner: seat,
          controller: seat,
          exhausted: index % 2 === 1,
          damage: 0,
          damageBy: {},
          lastDamage: null,
          timestamp: draft.nextTimestamp++,
        };
        battlefield.units.push(id);
      }
    };
    for (const battlefield of draft.battlefields) {
      addUnits(battlefield, "p1", 5);
      addUnits(battlefield, "p2", 5);
    }
  });
  return { state };
}

export const MAIN_BUTTON_FULL = build();
