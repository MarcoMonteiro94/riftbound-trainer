/**
 * Limite de tentativas por convite e por IP (#1320). Janela deslizante em
 * memória, com relógio injetado (testável e sem `Date.now` escondido).
 */

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Registra uma tentativa se ainda houver cota; `false` quando estourou. */
  allow(key: string, nowMs: number): boolean {
    if (this.limit <= 0) return false;
    const cutoff = nowMs - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    return true;
  }

  reset(): void {
    this.hits.clear();
  }
}

export const INVITE_ATTEMPTS_PER_INVITE = 10;
export const INVITE_ATTEMPTS_PER_IP = 30;
export const INVITE_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

export interface InviteLimiters {
  readonly perInvite: SlidingWindowRateLimiter;
  readonly perIp: SlidingWindowRateLimiter;
}

export function createInviteLimiters(): InviteLimiters {
  return {
    perInvite: new SlidingWindowRateLimiter(INVITE_ATTEMPTS_PER_INVITE, INVITE_ATTEMPT_WINDOW_MS),
    perIp: new SlidingWindowRateLimiter(INVITE_ATTEMPTS_PER_IP, INVITE_ATTEMPT_WINDOW_MS),
  };
}

/** Limite do processo do servidor; testes criam instâncias próprias. */
export const serverInviteLimiters = createInviteLimiters();
