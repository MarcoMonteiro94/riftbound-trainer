/**
 * #1315: a persona recebe apenas a projeção do próprio assento (`botInput`),
 * nunca o estado completo. Este teste falha se ids/defs/names de cartas
 * ocultas do oponente chegarem à persona.
 */

import { describe, expect, it } from "vitest";
import { starterMatchSetup, type DeckList } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import { chooseTimeoutIntent, MatchSession } from "@/lib/sim/online";
import {
  buildPersonaInput,
  choosePersonaIntent,
  findPersona,
  personaActionableCount,
} from "@/server/online/personas";

const SEATS: readonly Seat[] = ["p1", "p2"];

function advanceSetup(session: MatchSession): void {
  let guard = 0;
  while ((session.state.turn.phase as string) !== "main" && guard < 40) {
    guard += 1;
    let applied = false;
    for (const seat of SEATS) {
      if ((session.state.turn.phase as string) === "main") break;
      const intent = chooseTimeoutIntent(session.state, seat, session.defs);
      if (intent === null) continue;
      if (
        !session.legalFor(seat).some((legal) => JSON.stringify(legal) === JSON.stringify(intent))
      ) {
        continue;
      }
      const result = session.apply(seat, {
        intentId: `setup-${seat}-${guard}`,
        expectedSeq: session.seq,
        intent,
      });
      expect(result.ok, `setup intent for ${seat}`).toBe(true);
      applied = true;
    }
    if (!applied) break;
  }
  expect(session.state.turn.phase).toBe("main");
}

function starterLists(): { p1: DeckList; p2: DeckList } {
  const setup = starterMatchSetup(7);
  const toList = (config: typeof setup.config.players.p1): DeckList => ({
    legend: setup.defs[config.legend]!.name,
    champion: setup.defs[config.champion]!.name,
    mainDeck: [{ name: setup.defs[config.mainDeck[0]!]!.name, count: config.mainDeck.length }],
    runes: [{ name: setup.defs[config.runeDeck[0]!]!.name, count: config.runeDeck.length }],
    battlefields: config.battlefields.map((id) => setup.defs[id]!.name),
  });
  return { p1: toList(setup.config.players.p1), p2: toList(setup.config.players.p2) };
}

describe("#1315 persona never receives the opponent's hidden cards", () => {
  for (const seat of SEATS) {
    it(`${seat}'s persona input only contains the projected view and visible defs`, () => {
      const setup = starterMatchSetup(7);
      const lists = starterLists();
      const session = MatchSession.fromConfig(
        { ...setup.config, setup: "interactive" },
        setup.defs,
        lists,
        { matchId: `hidden-${seat}` },
      );
      advanceSetup(session);
      const state = session.state;
      const opponent = seat === "p1" ? "p2" : "p1";
      const opponentHand = state.players[opponent].hand;
      const opponentDeck = state.players[opponent].mainDeck;
      expect(opponentHand.length).toBeGreaterThan(0);
      const hiddenIds = [...opponentHand, ...opponentDeck].filter(
        (id) => state.cards[id] !== undefined,
      );
      expect(hiddenIds.length).toBeGreaterThan(0);
      const hiddenDefIds = new Set(hiddenIds.map((id) => state.cards[id]!.defId));
      // Pick a card name that only the opponent's hidden zones hold.
      const ownVisibleDefs = new Set(
        Object.values(session.snapshotFor(seat).defs).map((def) => def.name),
      );
      const hiddenNames = [...hiddenDefIds]
        .map((defId) => setup.defs[defId]?.name)
        .filter((name): name is string => name !== undefined && !ownVisibleDefs.has(name));
      expect(hiddenNames.length).toBeGreaterThan(0);

      const persona = findPersona("kuroz7")!;
      const input = buildPersonaInput(state, seat, setup.defs, persona, {
        matchId: `hidden-${seat}`,
      });

      // View is the projection, never the full state.
      expect(input.view.rng).not.toEqual(state.rng);
      for (const cardId of input.view.players[opponent].hand) {
        expect(cardId.startsWith("?"), `hidden hand id ${cardId}`).toBe(true);
      }
      for (const cardId of hiddenIds) {
        expect(input.view.cards[cardId], `hidden card ${cardId} in view`).toBeUndefined();
      }
      const serialized = `${JSON.stringify(input.view)}\n${JSON.stringify(input.defs)}\n${JSON.stringify(input.legal)}`;
      for (const name of hiddenNames) {
        expect(serialized, `persona input leaked hidden card name ${name}`).not.toContain(name);
      }
      // Defs handed to the persona are only the visible ones.
      for (const defId of hiddenDefIds) {
        if (input.view.cards === undefined) continue;
        if (Object.values(input.view.cards).some((card) => card.defId === defId)) continue;
        expect(input.defs[defId], `hidden def ${defId}`).toBeUndefined();
      }

      // The active persona can still pick a legal move from what it sees.
      const count = personaActionableCount(input.legal);
      if (state.turn.turnPlayer === seat) {
        expect(count).toBeGreaterThan(0);
        const intent = choosePersonaIntent(input, persona);
        expect(input.legal).toContainEqual(intent);
      }
    });
  }
});
