/**
 * Agendador das mesas de personas (#1317): mantém até N partidas
 * persona x persona ao mesmo tempo, jogadas no servidor com o mesmo motor,
 * a mesma sala/relógio e a marca interna de persona. Alterna Casual e Ranked;
 * na Ranked as duas personas usam o `ranked_id` fixo e ganham/perdem pontos
 * pelo mesmo caminho das partidas humanas.
 *
 * Prioridade para pessoas: enquanto houver ticket humano esperando na fila,
 * nenhuma mesa nova começa; as mesas em andamento seguem até o fim normal,
 * sem concede artificial, sem histórico nem Elo forçados. A vaga de uma mesa
 * que termina só é reposta quando a fila esvazia (a pessoa saiu da fila ou foi
 * pareada). A persona nunca joga duas partidas ao mesmo tempo (a seleção
 * exclui quem já está em qualquer sala `playing`, inclusive pessoa x persona).
 *
 * A lógica é determinística com relógio/scheduler injetados; sem rede, DB ou
 * timers globais (o `QueueService` fornece o host).
 */

import type { MatchMode } from "@/lib/sim/online";
import type { Persona } from "./personas";
import { pickPersona } from "./personas";
import type { ActiveRoom, RoomScheduleHandle } from "./room-types";

/** Order of modes for new persona tables: one Casual, then one Ranked, ... */
export const PERSONA_TABLE_MODES: readonly MatchMode[] = Object.freeze(["casual", "ranked"]);
/** Retry delay when the schema is not ready or no pair of personas is free. */
export const PERSONA_TABLE_RETRY_MS = 30_000;

export interface PersonaTablesHost {
  readonly now: () => number;
  readonly schedule: (callback: () => void, ms: number) => RoomScheduleHandle;
  readonly maxTables: number;
  readonly catalog: readonly Persona[];
  readonly random: () => number;
  readonly onError: (error: unknown) => void;
  /** Runs a reconcile pass serialized with the runtime's control work. */
  readonly enqueue: (task: () => Promise<void>) => Promise<void>;
  /** True when migration 0016 exists; false keeps tables off without errors. */
  readonly ensureSchema: () => Promise<boolean>;
  /** True while a person plays: no new table starts (#1356). */
  readonly paused: () => boolean;
  /** Human tickets currently waiting in any queue (unexpired). */
  readonly waitingHumans: () => number;
  /** Personas already in a playing room (human or persona seat). */
  readonly busyPersonaIds: () => ReadonlySet<string>;
  /** Playing persona-only rooms to resume after a restart. */
  readonly restoreTables: () => Promise<readonly ActiveRoom[]>;
  /**
   * Called outside the control queue (#1356): the host reads both personas and
   * then serializes the room creation itself.
   */
  readonly createTable: (p1: Persona, p2: Persona, mode: MatchMode) => Promise<ActiveRoom | null>;
  /** Keeps `drain` waiting for a table being opened. */
  readonly track: (work: Promise<unknown>) => void;
  /** True only for rooms whose two seats are personas. */
  readonly isTableRoom: (room: ActiveRoom) => boolean;
  /** The room the runtime holds for a code; undefined once discarded. */
  readonly currentRoom: (code: string) => ActiveRoom | undefined;
}

/** Picks two distinct free personas, preferring ones active at `now`. */
export function pickPersonaPair(options: {
  readonly personas: readonly Persona[];
  readonly now: number;
  readonly busyPersonaIds?: ReadonlySet<string> | readonly string[];
  readonly random?: () => number;
}): { readonly p1: Persona; readonly p2: Persona } | null {
  const busy =
    options.busyPersonaIds === undefined
      ? new Set<string>()
      : new Set<string>(options.busyPersonaIds);
  const random = options.random ?? (() => Math.random());
  const first = pickPersona({
    personas: options.personas,
    now: options.now,
    busyPersonaIds: busy,
    random,
  });
  if (first === null) return null;
  busy.add(first.id);
  const second = pickPersona({
    personas: options.personas,
    now: options.now,
    busyPersonaIds: busy,
    random,
  });
  if (second === null || second.id === first.id) return null;
  return { p1: first, p2: second };
}

export class PersonaTables {
  private readonly host: PersonaTablesHost;
  private readonly maxTables: number;
  private tables: ActiveRoom[] = [];
  /** Personas of the tables still being opened (they count as slots). */
  private readonly opening = new Set<readonly [string, string]>();
  private refreshHandle: RoomScheduleHandle | null = null;
  private refreshAt: number | null = null;
  private modeCursor = 0;
  private started = false;
  private closed = false;
  private restored = false;

  constructor(host: PersonaTablesHost) {
    this.host = host;
    this.maxTables = Number.isFinite(host.maxTables) ? Math.max(0, Math.trunc(host.maxTables)) : 0;
  }

  get activeTables(): readonly ActiveRoom[] {
    return [...this.tables];
  }

  /** Starts filling tables (no-op when disabled, closed or maxTables <= 0). */
  start(): void {
    if (this.closed || this.started || this.maxTables <= 0) return;
    this.started = true;
    this.requestRefresh(0);
  }

  /** Re-evaluates slots now-ish (human queue changed, table finished, ...). */
  refresh(): void {
    if (!this.started || this.closed) return;
    this.requestRefresh(0);
  }

  close(): void {
    this.closed = true;
    this.cancelRefresh();
    this.tables = [];
  }

  private cancelRefresh(): void {
    this.refreshHandle?.cancel();
    this.refreshHandle = null;
    this.refreshAt = null;
  }

  private requestRefresh(delayMs: number): void {
    if (this.closed || !this.started) return;
    const delay = Math.max(0, delayMs);
    const at = this.host.now() + delay;
    if (this.refreshHandle !== null) {
      if (this.refreshAt !== null && this.refreshAt <= at) return;
      this.cancelRefresh();
    }
    this.refreshAt = at;
    this.refreshHandle = this.host.schedule(() => {
      this.refreshHandle = null;
      this.refreshAt = null;
      if (this.closed) return;
      void this.host
        .enqueue(() => this.runOnce())
        .catch((error: unknown) => this.host.onError(error));
    }, delay);
  }

  private isActive(room: ActiveRoom): boolean {
    return this.host.isTableRoom(room) && room.status === "playing";
  }

  /** Keeps only tables still in the runtime (a discarded room frees its slot, #1360). */
  private prune(): void {
    this.tables = this.tables.flatMap((table) => {
      const room = this.host.currentRoom(table.record.code);
      return room !== undefined && this.isActive(room) ? [room] : [];
    });
  }

  private async runOnce(): Promise<void> {
    if (this.closed || !this.started) return;
    this.prune();

    const schemaReady = await this.host.ensureSchema();
    if (!schemaReady) {
      this.requestRefresh(PERSONA_TABLE_RETRY_MS);
      return;
    }

    if (!this.restored) {
      this.restored = true;
      try {
        const restoredRooms = await this.host.restoreTables();
        for (const room of restoredRooms) {
          if (!this.isActive(room)) continue;
          if (this.tables.some((table) => table.record.code === room.record.code)) continue;
          this.tables.push(room);
        }
      } catch (error) {
        this.restored = false;
        this.host.onError(error);
        this.requestRefresh(PERSONA_TABLE_RETRY_MS);
        return;
      }
    }

    for (;;) {
      if (this.closed) return;
      this.prune();
      const waiting = Math.max(0, Math.trunc(this.host.waitingHumans()));
      // While any human waits, no new table starts. Tables in progress finish
      // normally; a freed slot is only refilled after the queue empties.
      if (waiting > 0 || this.host.paused()) break;
      if (this.tables.length + this.opening.size >= this.maxTables) break;
      const busy = new Set<string>(this.host.busyPersonaIds());
      for (const table of this.tables) {
        for (const seat of ["p1", "p2"] as const) {
          const personaId = table.seats[seat]?.personaId;
          if (personaId !== undefined) busy.add(personaId);
        }
      }
      for (const ids of this.opening) for (const id of ids) busy.add(id);
      const pair = pickPersonaPair({
        personas: this.host.catalog,
        now: this.host.now(),
        busyPersonaIds: busy,
        random: this.host.random,
      });
      if (pair === null) break;
      this.openTable(pair.p1, pair.p2);
    }
    // Always check again: a table can vanish from the runtime without a finish
    // or a queue change to announce it (#1360). A table that failed to open is
    // also retried here, not right away.
    this.requestRefresh(PERSONA_TABLE_RETRY_MS);
  }

  private openTable(p1: Persona, p2: Persona): void {
    const position = this.modeCursor + this.opening.size;
    const mode = PERSONA_TABLE_MODES[position % PERSONA_TABLE_MODES.length]!;
    const ids = [p1.id, p2.id] as const;
    this.opening.add(ids);
    this.host.track(
      this.host
        .createTable(p1, p2, mode)
        .catch((error: unknown) => {
          this.host.onError(error);
          return null;
        })
        .then((room) => {
          this.opening.delete(ids);
          if (room === null || this.closed) return;
          this.modeCursor += 1;
          this.tables.push(room);
        }),
    );
  }
}
