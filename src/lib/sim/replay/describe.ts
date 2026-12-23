/**
 * O que um passo do replay diz (#1364): as linhas do log para quem assiste e os
 * marcos. Separado da linha do tempo porque os passos guardados (#1440) usam as
 * mesmas regras.
 */

import { formatEvents, seenCards, type LogEntry, type SeenCards } from "@/lib/sim/client/log";
import { projectState } from "@/lib/sim/engine/projection";
import type { CardDefinitionMap, GameEvent, GameState, Seat } from "@/lib/sim/engine";
import type { ReplayLine, ReplayMark, ReplayPointMark } from "./timeline";

export function marksOf(
  step: number,
  events: readonly GameEvent[],
  scoreBefore: Readonly<Record<Seat, number>>,
): ReplayMark[] {
  const score = { ...scoreBefore };
  const marks: ReplayMark[] = [];
  // A marca de Conquer/Hold que ainda espera o `pointsGained` dela.
  let scoring: number | null = null;
  const point = (kind: ReplayPointMark["kind"], seat: Seat) =>
    marks.push({ step, kind, seat, points: 0, score: { ...score } }) - 1;
  for (const event of events) {
    if (event.kind === "turnStarted") marks.push({ step, kind: "turn", seat: event.turnPlayer });
    else if (event.kind === "combatStarted") marks.push({ step, kind: "combat", seat: null });
    else if (event.kind === "gameEnded") marks.push({ step, kind: "end", seat: null });
    else if (event.kind === "scored") scoring = point(event.method, event.seat);
    else if (event.kind === "pointsGained" || event.kind === "pointsLost") {
      const delta = event.kind === "pointsGained" ? event.amount : -event.amount;
      score[event.seat] += delta;
      const waiting = scoring === null ? undefined : (marks[scoring] as ReplayPointMark);
      const index =
        waiting?.seat === event.seat && delta > 0 ? scoring! : point("point", event.seat);
      const mark = marks[index] as ReplayPointMark;
      marks[index] = { ...mark, points: mark.points + delta, score: { ...score } };
      scoring = null;
    }
  }
  return marks;
}

/** A carta nomeada primeiro no texto da linha. */
function mainCard(entry: LogEntry, state: GameState, seen: SeenCards): ReplayLine["card"] {
  let first = -1;
  let at = Infinity;
  entry.cardNames.forEach((name, index) => {
    const position = entry.text.indexOf(name);
    if (position >= 0 && position < at) [first, at] = [index, position];
  });
  if (first < 0) return null;
  const id = entry.cardRefs[first]!;
  return {
    id,
    defId: state.cards[id]?.defId ?? seen[id] ?? null,
    name: entry.cardNames[first]!,
  };
}

export function describeLines(
  before: GameState,
  state: GameState,
  events: readonly GameEvent[],
  {
    defs,
    viewer,
    playerNames,
  }: {
    readonly defs: CardDefinitionMap;
    readonly viewer: Seat;
    readonly playerNames: Partial<Record<Seat, string>>;
  },
): ReplayLine[] {
  const seen = seenCards(before, state, events, viewer);
  const view = projectState(state, viewer);
  return formatEvents(events, { view, defs, viewer, seen, playerNames }).map((entry) => ({
    text: entry.text,
    minor: entry.minor,
    seat: entry.seat,
    card: mainCard(entry, state, seen),
  }));
}
