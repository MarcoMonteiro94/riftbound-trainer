/**
 * O modelo do painel do log (#121), puro e sem React: agrupa as ações por turno,
 * e parte uma linha em texto e referências às cartas que ela nomeia.
 */

import type { LogEntry } from "@/lib/sim/client/log";
import type { CardInstanceId, Seat } from "@/lib/sim/engine";

export interface LoggedAction {
  /** O assento do intent. */
  readonly seat: Seat;
  readonly lines: readonly LogEntry[];
  /** Posição do intent no log da partida. */
  readonly index: number;
}

/** As linhas de uma ação que caem em um turno. */
export interface TurnChunk {
  readonly action: LoggedAction;
  readonly lines: readonly LogEntry[];
}

export interface TurnSection {
  readonly turn: number;
  /** "Setup", "Turn 2 · You" ou "Turn 2". */
  readonly title: string;
  readonly chunks: readonly TurnChunk[];
}

/**
 * Agrupa as ações visíveis por turno. Uma ação que atravessa a virada ("End Turn")
 * aparece nos dois turnos, só com as linhas de cada um; o cabeçalho "Turn N · …"
 * é o título da seção, não uma linha.
 */
export function groupActionsByTurn(actions: readonly LoggedAction[]): TurnSection[] {
  const sections: { turn: number; title: string | null; chunks: TurnChunk[] }[] = [];
  const sectionOf = (turn: number) => {
    let section = sections.at(-1);
    if (section === undefined || section.turn !== turn) {
      section = { turn, title: null, chunks: [] };
      sections.push(section);
    }
    return section;
  };
  for (const action of actions) {
    let chunk: { turn: number; lines: LogEntry[] } | null = null;
    for (const line of action.lines) {
      if (line.minor) continue;
      const section = sectionOf(line.turn);
      if (line.kind === "turnStarted" && section.title === null) {
        section.title = line.text;
        chunk = null;
        continue;
      }
      if (chunk === null || chunk.turn !== line.turn) {
        chunk = { turn: line.turn, lines: [] };
        section.chunks.push({ action, lines: chunk.lines });
      }
      chunk.lines.push(line);
    }
  }
  return sections.map(({ turn, title, chunks }) => ({
    turn,
    title: title ?? (turn === 0 ? "Setup" : `Turn ${turn}`),
    chunks,
  }));
}

export type LinePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "card"; readonly text: string; readonly ref: CardInstanceId };

/** Parte a linha em trechos de texto e nomes de carta (na ordem em que aparecem). */
export function splitLine(line: LogEntry): LinePart[] {
  const found: { start: number; end: number; ref: CardInstanceId }[] = [];
  line.cardRefs.forEach((ref, i) => {
    const name = line.cardNames[i];
    if (!name) return;
    let from = 0;
    for (;;) {
      const start = line.text.indexOf(name, from);
      if (start < 0) return;
      const end = start + name.length;
      from = end;
      if (found.some((f) => start < f.end && end > f.start)) continue;
      found.push({ start, end, ref });
      return;
    }
  });
  found.sort((a, b) => a.start - b.start);
  const parts: LinePart[] = [];
  let cursor = 0;
  for (const f of found) {
    if (f.start > cursor) parts.push({ kind: "text", text: line.text.slice(cursor, f.start) });
    parts.push({ kind: "card", text: line.text.slice(f.start, f.end), ref: f.ref });
    cursor = f.end;
  }
  if (cursor < line.text.length) parts.push({ kind: "text", text: line.text.slice(cursor) });
  return parts;
}
