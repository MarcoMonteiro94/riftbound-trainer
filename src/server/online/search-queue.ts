/**
 * Fila das buscas das personas (#1318). O servidor tem uma CPU compartilhada
 * com as partidas entre pessoas, e uma decisão do planejador pode passar de
 * 1 s: ela nunca roda de uma vez. O gerador é consumido em fatias curtas, com o
 * event loop livre entre elas, e só uma busca por vez no processo.
 */

import { performance } from "node:perf_hooks";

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

export class SearchQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly sliceMs: number;
  private readonly now: () => number;
  private readonly yieldToLoop: () => Promise<void>;

  constructor(options: SearchQueueOptions = {}) {
    this.sliceMs = options.sliceMs ?? PERSONA_SEARCH_SLICE_MS;
    this.now = options.now ?? (() => performance.now());
    this.yieldToLoop = options.yieldToLoop ?? yieldWithImmediate;
  }

  /**
   * Roda o gerador de `start` depois das buscas na frente dele. `null` quando
   * `isCancelled` ficar verdadeiro (antes de começar ou entre fatias).
   */
  run<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean = () => false,
  ): Promise<SearchOutcome<T> | null> {
    const task = (): Promise<SearchOutcome<T> | null> => this.drive(start, isCancelled);
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async drive<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean,
  ): Promise<SearchOutcome<T> | null> {
    // Sempre depois de um giro do loop: quem pediu a busca ainda precisa
    // terminar de enviar o estado.
    await this.yieldToLoop();
    if (isCancelled()) return null;
    let generator: Generator<unknown, T, void> | null = null;
    let busyMs = 0;
    let slices = 0;
    let maxSliceMs = 0;
    for (;;) {
      const startedAt = this.now();
      let step: IteratorResult<unknown, T>;
      do {
        generator ??= start();
        step = generator.next();
      } while (step.done !== true && this.now() - startedAt < this.sliceMs);
      const spent = Math.max(0, this.now() - startedAt);
      busyMs += spent;
      maxSliceMs = Math.max(maxSliceMs, spent);
      slices += 1;
      if (step.done === true) return { value: step.value, busyMs, slices, maxSliceMs };
      await this.yieldToLoop();
      if (isCancelled()) return null;
    }
  }
}

/** A fila única do processo: uma busca de persona por vez. */
export const processSearchQueue = new SearchQueue();
