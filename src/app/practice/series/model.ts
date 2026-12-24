/**
 * O que as telas da melhor de 3 mostram (#1488), puro e sempre do ponto de
 * vista de quem olha ("you" x "opponent"). Sem protocolo e sem socket: a série
 * online e, depois, a contra o bot (#1498) traduzem para estes tipos.
 */

import { findCatalogCard, type CatalogCard, type DeckList } from "@/lib/sim/cards";
import {
  draftDeltas,
  draftOf,
  type SideboardDraft,
  type Zone,
} from "@/lib/sim/client/sideboard-draft";

export interface SeriesScore {
  readonly you: number;
  readonly opponent: number;
}

/** One finished game. */
export interface SeriesGame {
  readonly outcome: "won" | "lost" | "draw";
  /** Absent in a series that did not record them. */
  readonly points?: SeriesScore;
  readonly replayHref?: string;
}

export const OUTCOME_TEXT: Readonly<Record<SeriesGame["outcome"], string>> = {
  won: "Won",
  lost: "Lost",
  draw: "Draw",
};

/** "Game 2 of 3"; draws can take a best of 3 past three games. */
export const gameLabel = (game: number): string =>
  game <= 3 ? `Game ${game} of 3` : `Game ${game}`;

export const scoreText = (score: SeriesScore): string => `${score.you}–${score.opponent}`;

/** The points of a game worth writing down: nothing for a 0–0 concede. */
export const pointsText = (points: SeriesScore | undefined): string =>
  points === undefined || points.you + points.opponent === 0 ? "" : scoreText(points);

export interface StripCell {
  readonly game: number;
  readonly text: string;
  readonly tone: "won" | "lost" | "draw" | "next" | "later";
}

/** The three cells of the series strip between games. */
export function stripCells(games: readonly SeriesGame[], wins: SeriesScore): StripCell[] {
  const cells: StripCell[] = games.slice(-2).map((played, index, shown) => ({
    game: games.length - shown.length + index + 1,
    text:
      played.outcome === "draw"
        ? OUTCOME_TEXT.draw
        : `${OUTCOME_TEXT[played.outcome]} ${pointsText(played.points)}`.trim(),
    tone: played.outcome,
  }));
  cells.push({ game: games.length + 1, text: "Next", tone: "next" });
  while (cells.length < 3) {
    cells.push({
      game: cells.at(-1)!.game + 1,
      text: wins.you + wins.opponent === 0 ? "Next" : "If needed",
      tone: "later",
    });
  }
  return cells;
}

export function formatTimeLeft(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export interface SideboardRow {
  readonly name: string;
  readonly count: number;
  /** Copies more or fewer than the list the game was played with. */
  readonly delta: number;
  readonly type: CatalogCard["type"] | undefined;
  readonly energy: number | null;
}

const TYPE_ORDER: Readonly<Partial<Record<CatalogCard["type"], number>>> = {
  unit: 0,
  spell: 1,
  gear: 2,
};

/** One column: every card that is, or was, on that side. Units, spells, gear; by Energy. */
export function sideboardRows(list: DeckList, draft: SideboardDraft, zone: Zone): SideboardRow[] {
  const before = draftOf(list)[zone];
  const now = draft[zone];
  const deltas = draftDeltas(list, draft)[zone];
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((name) => (before[name] ?? 0) > 0 || (now[name] ?? 0) > 0)
    .map((name) => {
      const card = findCatalogCard(name);
      return {
        name,
        count: now[name] ?? 0,
        delta: deltas[name] ?? 0,
        type: card?.type,
        energy: card?.energyCost ?? null,
      };
    })
    .sort(
      (a, b) =>
        (TYPE_ORDER[a.type ?? "gear"] ?? 3) - (TYPE_ORDER[b.type ?? "gear"] ?? 3) ||
        (a.energy ?? 0) - (b.energy ?? 0) ||
        a.name.localeCompare(b.name),
    );
}
