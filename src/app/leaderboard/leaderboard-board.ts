/**
 * Regras de apresentação do pódio (#1300): posições, filtro por Legend e busca
 * sobre as linhas que a API devolve (até 500). Puro: sem React, DOM ou relógio;
 * o "agora" entra como argumento. A ordem e o desempate vêm da API (#1299).
 */
import type { LeaderboardEntry } from "@/lib/leaderboard";
import { cardSlug } from "@/lib/sim/cards/card-detail";

export interface BoardRow {
  /** Índice na resposta da API: chave única mesmo entre jogadores idênticos. */
  readonly id: number;
  /** Posição mostrada: a real, ou a de dentro da Legend quando há filtro. */
  readonly position: number;
  readonly entry: LeaderboardEntry;
}

export interface BoardFilters {
  /** Slug da Legend (`irelia-blade-dancer`) ou "" para todas. */
  readonly legend: string;
  readonly search: string;
}

export function boardFor(entries: readonly LeaderboardEntry[], filters: BoardFilters): BoardRow[] {
  let rows: BoardRow[] = entries.map((entry, id) => ({ id, position: entry.rank, entry }));
  if (filters.legend !== "") {
    const inLegend = rows.filter(
      ({ entry }) => entry.legend !== null && cardSlug(entry.legend) === filters.legend,
    );
    rows = inLegend.reduce<BoardRow[]>((ranked, row, index) => {
      const previous = ranked[index - 1];
      const position =
        previous !== undefined && previous.entry.rating === row.entry.rating
          ? previous.position
          : index + 1;
      ranked.push({ ...row, position });
      return ranked;
    }, []);
  }
  const needle = filters.search.trim().toLowerCase();
  return needle === ""
    ? rows
    : rows.filter(({ entry }) => entry.displayName.toLowerCase().includes(needle));
}

export const TOP_ROWS = 100;
const PODIUM = 3;
/** `id` da sua linha quando você ficou fora das linhas devolvidas pela API. */
const OUTSIDE_ID = -1;

const sameEntry = (a: LeaderboardEntry, b: LeaderboardEntry) =>
  a.rank === b.rank &&
  a.displayName === b.displayName &&
  a.rating === b.rating &&
  a.peakRating === b.peakRating &&
  a.games === b.games &&
  a.wins === b.wins &&
  a.losses === b.losses &&
  a.legend === b.legend &&
  a.lastMatchAt === b.lastMatchAt;

/**
 * Onde você está nas linhas da API. A resposta pública não traz id de conta,
 * então entre jogadores idênticos decide quem está logo à sua frente (`ahead`).
 */
export function findMyIndex(
  entries: readonly LeaderboardEntry[],
  me: LeaderboardEntry | null,
  ahead: LeaderboardEntry | null,
): number | null {
  if (me === null) return null;
  const mine = entries.flatMap((entry, index) => (sameEntry(entry, me) ? [index] : []));
  const behindAhead = mine.find((index) => {
    const previous = entries[index - 1];
    return ahead === null ? previous === undefined : previous && sameEntry(previous, ahead);
  });
  return behindAhead ?? mine[0] ?? null;
}

export interface LayoutInput extends BoardFilters {
  readonly me: LeaderboardEntry | null;
  readonly ahead: LeaderboardEntry | null;
}

export interface BoardLayout {
  /** 1º, 2º e 3º (null = lugar vazio); null durante a busca. */
  readonly podium: readonly (BoardRow | null)[] | null;
  readonly rows: readonly (BoardRow | "gap")[];
  readonly mineId: number | null;
  /** Jogadores que passam no filtro (antes do corte nos 100). */
  readonly total: number;
}

export function layoutBoard(
  entries: readonly LeaderboardEntry[],
  { me, ahead, legend, search }: LayoutInput,
): BoardLayout {
  const board = boardFor(entries, { legend, search });
  const myIndex = findMyIndex(entries, me, ahead);
  const outside = me !== null && myIndex === null && legend === "";
  const mineId = outside ? OUTSIDE_ID : myIndex;
  if (search.trim() !== "") return { podium: null, rows: board, mineId, total: board.length };

  const podium = Array.from({ length: PODIUM }, (_, slot) => board[slot] ?? null);
  const rows: (BoardRow | "gap")[] = board.slice(PODIUM, TOP_ROWS);
  const beyond = outside
    ? { id: OUTSIDE_ID, position: me.rank, entry: me }
    : board.slice(TOP_ROWS).find((row) => row.id === mineId);
  if (beyond !== undefined) rows.push("gap", beyond);
  return { podium, rows, mineId, total: board.length };
}
