/**
 * Dá ritmo ao bot (#132): segura a jogada já escolhida até passar `delayMs`
 * desde o pedido, para o jogador acompanhar cada ação. Com `skip` ligado a
 * jogada sai na hora; ligar o `skip` no meio de uma espera também a solta.
 * Só embrulha um `BotRunnerLike`: o controller não sabe do ritmo.
 */

import type { BotInput } from "@/lib/sim/ai";
import type { IntentInput } from "@/lib/sim/engine";
import { BotCancelledError } from "./bot-runner";
import type { BotRunnerLike } from "./match-controller";

/** Pausa entre as ações do bot, em ms: curta o bastante para a vez voltar logo. */
export const BOT_DELAY_MS = 350;

export interface PacedRunnerOptions {
  readonly delayMs?: number;
  /** Lido a cada pedido; `true` solta a jogada sem esperar. */
  readonly skip?: () => boolean;
  /** Relógio injetável nos testes. */
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly now?: () => number;
}

export interface PacedRunner extends BotRunnerLike {
  /** O teto de tempo do runner interno, para a contagem na UI. */
  readonly timeoutMs?: number;
  /** Solta já as jogadas que esperam (o jogador ligou "Skip animation"). */
  flush(): void;
  dispose(): void;
}

export function createPacedRunner(
  inner: BotRunnerLike & { dispose?: () => void; timeoutMs?: number },
  options: PacedRunnerOptions = {},
): PacedRunner {
  const delayMs = options.delayMs ?? BOT_DELAY_MS;
  const skip = options.skip ?? (() => false);
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const now = options.now ?? (() => performance.now());

  interface Waiting {
    readonly release: () => void;
    readonly abort: () => void;
  }
  const waiting = new Set<Waiting>();

  return {
    choose(input: BotInput) {
      const started = now();
      return inner.choose(input).then(
        (intent) =>
          new Promise<IntentInput>((resolve, reject) => {
            const remaining = delayMs - (now() - started);
            if (skip() || remaining <= 0) {
              resolve(intent);
              return;
            }
            const entry: Waiting = {
              release: () => {
                clearTimer(handle);
                waiting.delete(entry);
                resolve(intent);
              },
              abort: () => {
                clearTimer(handle);
                waiting.delete(entry);
                reject(new BotCancelledError());
              },
            };
            const handle = setTimer(entry.release, remaining);
            waiting.add(entry);
          }),
      );
    },
    cancel() {
      for (const entry of [...waiting]) entry.abort();
      inner.cancel();
    },
    flush() {
      for (const entry of [...waiting]) entry.release();
    },
    dispose() {
      this.cancel();
      inner.dispose?.();
    },
    ...(inner.timeoutMs === undefined ? {} : { timeoutMs: inner.timeoutMs }),
  };
}
