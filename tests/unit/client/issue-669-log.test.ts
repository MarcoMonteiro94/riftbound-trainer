/**
 * #669: the practice log is formatted all at once with the view of now, so a
 * card that changed zones since (a Rune recycled to the Rune Deck, a unit that
 * died) lost its name: "Opponent exhausted a Rune", "A card was readied".
 * Every line about a card the viewer could see when it happened names it.
 */

import { describe, expect, it } from "vitest";
import { createMatchController, type MatchController } from "@/lib/sim/client";
import { formatEvents, mergeSeen, seenCards } from "@/lib/sim/client/log";
import {
  SEATS,
  visibleCards,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "@tests/unit/engine/fixtures/decks";

const DEFS = DECK_DEFS;

/** First legal intent, preferring to play a card; never concedes. */
function pick(intents: readonly IntentInput[]): IntentInput | null {
  const options = intents.filter((intent) => intent.type !== "concede");
  return options.find((intent) => intent.type === "playCard") ?? options[0] ?? null;
}

interface Played {
  readonly controller: MatchController;
  /** The full state before and after each log entry. */
  readonly states: readonly GameState[];
}

function play(seed: number, turns: number): Played {
  const controller = createMatchController({ config: duelConfig(seed), defs: DEFS, viewer: "p1" });
  const states: GameState[] = [controller.getState()];
  for (let step = 0; controller.getState().turn.number <= turns; step++) {
    if (step >= 3000) throw new Error("No progress");
    const intent = SEATS.map((seat) => pick(controller.legalIntents(seat))).find(Boolean);
    expect(controller.dispatch(intent!).ok).toBe(true);
    states.push(controller.getState());
  }
  return { controller, states };
}

/** The card a line is about, for the kinds that are about one card. */
function subject(event: GameEvent): CardInstanceId | null {
  switch (event.kind) {
    case "runeActivated":
      return event.rune;
    case "exhausted":
    case "readied":
    case "becameEmpowered":
    case "cardPlayed":
    case "returnedToHand":
    case "countersChanged":
      return event.card;
    case "stunned":
    case "unitMoved":
    case "unitDesignated":
    case "mightChanged":
    case "becameMighty":
      return event.unit;
    default:
      return null;
  }
}

describe("#669: every log line about a public card names it", () => {
  for (const viewer of ["p1", "p2"] as const satisfies readonly Seat[]) {
    it(`a whole match formatted at once with the view of now, as ${viewer}`, () => {
      const { controller, states } = play(669, 12);
      const log = controller.getLog();
      const events = log.flatMap((entry) => entry.events);
      const lines = formatEvents(events, {
        view: controller.getView(viewer),
        defs: DEFS,
        viewer,
        seen: mergeSeen(log, viewer),
      });
      expect(lines).toHaveLength(events.length);

      let index = 0;
      let checked = 0;
      const kinds = new Set<string>();
      log.forEach((entry, i) => {
        const before = states[i]!;
        const after = states[i + 1]!;
        for (const event of entry.events) {
          const line = lines[index++]!;
          const cid = subject(event);
          if (cid === null) continue;
          const state = [after, before].find((s) => visibleCards(s, viewer).has(cid));
          if (state === undefined) continue;
          const name = DEFS[state.cards[cid]!.defId]!.name;
          expect(line.text, `${event.kind}: ${JSON.stringify(event)}`).toContain(name);
          checked++;
          kinds.add(event.kind);
        }
      });
      // The match covers what the issue saw: runes exhausted and readied later.
      expect(checked).toBeGreaterThan(50);
      expect(kinds).toContain("runeActivated");
      expect(kinds).toContain("readied");
    });
  }

  it("without what was seen, the view of now loses names (the bug)", () => {
    const { controller } = play(669, 12);
    const log = controller.getLog();
    const events = log.flatMap((entry) => entry.events);
    const context = { view: controller.getView("p1"), defs: DEFS, viewer: "p1" as const };
    const generic = (seen: boolean) =>
      formatEvents(events, seen ? { ...context, seen: mergeSeen(log, "p1") } : context).filter(
        (line) => /\b(?:a|A) (?:Rune|card|unit)\b/.test(line.text),
      ).length;
    expect(generic(false)).toBeGreaterThan(generic(true));
  });

  it("seenCards never names a card hidden from the seat", () => {
    const { controller, states } = play(7, 6);
    controller.getLog().forEach((entry, i) => {
      for (const seat of SEATS) {
        const seen = seenCards(states[i]!, states[i + 1]!, entry.events, seat);
        expect(entry.seen[seat]).toEqual(seen);
        for (const cid of Object.keys(seen)) {
          const visible = [states[i]!, states[i + 1]!].some((s) =>
            visibleCards(s, seat).has(cid as CardInstanceId),
          );
          expect(visible, `${seat} sees ${cid}`).toBe(true);
        }
      }
    });
  });
});
