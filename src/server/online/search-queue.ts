/**
 * Fila das buscas das personas (#1318). O servidor tem uma CPU compartilhada
 * com as partidas entre pessoas, e uma decisão do planejador pode passar de
 * 1 s: ela nunca roda de uma vez. O gerador é consumido em fatias curtas, com o
 * event loop livre entre elas, e só uma fatia por vez no processo. Busca de
 * sala com pessoa passa na frente e toda busca tem prazo (#1356).
 */

import { performance } from "node:perf_hooks";

/**
 * Prazo de uma busca de persona (#1356): vencido, a heurística joga. Na cota
 * de CPU da Fly uma decisão do planejador pode levar dezenas de segundos.
 */
export const PERSONA_SEARCH_DEADLINE_MS = 4_000;
/** Fatia máxima de uma busca antes de devolver o controle (ms). */
export const PERSONA_SEARCH_SLICE_MS = 8;

export interface SearchStats {
  /** Tempo somado das fatias (o quanto a busca ocupou a CPU). */
  readonly busyMs: number;
  readonly slices: number;
  /** A fatia mais longa (um passo do gerador não é interrompido). */
  readonly maxSliceMs: number;
}

export interface SearchOutcome<T> extends SearchStats {
  readonly value: T;
}

export interface SearchQueueOptions {
  readonly sliceMs?: number;
  readonly now?: () => number;
  readonly yieldToLoop?: () => Promise<void>;
}

const yieldWithImmediate = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

export interface SearchRunOptions {
  /** Sala com pessoa: passa na frente, inclusive de uma busca já começada. */
  readonly urgent?: boolean;
  /** Prazo desde o pedido, em ms: vencido, a busca é cancelada. */
  readonly deadlineMs?: number;
}

interface SearchJob {
  readonly urgent: boolean;
  /** `true`: cancelada ou fora do prazo (já resolvida como `null`). */
  drop(now: number): boolean;
  /** Roda uma fatia; `true` quando a busca terminou. */
  slice(): boolean;
}

export class SearchQueue {
  private jobs: SearchJob[] = [];
  private pumping = false;
  private readonly sliceMs: number;
  private readonly now: () => number;
  private readonly yieldToLoop: () => Promise<void>;

  constructor(options: SearchQueueOptions = {}) {
    this.sliceMs = options.sliceMs ?? PERSONA_SEARCH_SLICE_MS;
    this.now = options.now ?? (() => performance.now());
    this.yieldToLoop = options.yieldToLoop ?? yieldWithImmediate;
  }

  /**
   * Roda o gerador de `start` em fatias: as urgentes primeiro, na ordem em que
   * chegaram, e uma fatia por vez no processo (a busca não urgente fica
   * suspensa enquanto houver urgente). `null` quando `isCancelled` ficar
   * verdadeiro ou o prazo vencer, antes de começar ou entre fatias.
   */
  run<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean = () => false,
    options: SearchRunOptions = {},
  ): Promise<SearchOutcome<T> | null> {
    const deadlineAt =
      options.deadlineMs === undefined ? Infinity : this.now() + options.deadlineMs;
    return new Promise((resolve, reject) => {
      let generator: Generator<unknown, T, void> | null = null;
      let busyMs = 0;
      let slices = 0;
      let maxSliceMs = 0;
      this.jobs.push({
        urgent: options.urgent === true,
        drop: (now) => {
          if (now < deadlineAt && !isCancelled()) return false;
          resolve(null);
          return true;
        },
        slice: () => {
          const startedAt = this.now();
          let step: IteratorResult<unknown, T>;
          try {
            do {
              generator ??= start();
              step = generator.next();
            } while (step.done !== true && this.now() - startedAt < this.sliceMs);
          } catch (error) {
            reject(error);
            return true;
          }
          const spent = Math.max(0, this.now() - startedAt);
          busyMs += spent;
          maxSliceMs = Math.max(maxSliceMs, spent);
          slices += 1;
          if (step.done !== true) return false;
          resolve({ value: step.value, busyMs, slices, maxSliceMs });
          return true;
        },
      });
      if (!this.pumping) void this.pump();
    });
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    while (this.jobs.length > 0) {
      // Sempre depois de um giro do loop: quem pediu a busca ainda precisa
      // terminar de enviar o estado.
      await this.yieldToLoop();
      const now = this.now();
      this.jobs = this.jobs.filter((job) => !job.drop(now));
      const job = this.jobs.find((candidate) => candidate.urgent) ?? this.jobs[0];
      if (job?.slice() === true) this.jobs.splice(this.jobs.indexOf(job), 1);
    }
    this.pumping = false;
  }
}

/** A fila única do processo: uma busca de persona por vez. */
export const processSearchQueue = new SearchQueue();
