/**
 * Peças puras de hardening do transporte online (#995): rate limiter por
 * chave (IP/conexão) e resolução do IP do cliente, respeitando
 * `X-Forwarded-For` apenas quando há um proxy confiável na frente (Caddy).
 */

import { isIP } from "node:net";

/** Sliding-window limiter: `max` accepted events per key inside `windowMs`. */
export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(max: number, windowMs: number) {
    if (!Number.isFinite(max) || max < 1) throw new Error("limiter max must be >= 1");
    if (!Number.isFinite(windowMs) || windowMs < 1)
      throw new Error("limiter windowMs must be >= 1");
    this.max = Math.trunc(max);
    this.windowMs = Math.trunc(windowMs);
  }

  get size(): number {
    return this.buckets.size;
  }

  /** Records and allows the event, or rejects it without recording it. */
  allow(key: string, now: number): boolean {
    let times = this.buckets.get(key);
    if (times === undefined) {
      times = [];
      this.buckets.set(key, times);
    }
    const cutoff = now - this.windowMs;
    while (times.length > 0 && times[0]! <= cutoff) times.shift();
    if (times.length >= this.max) return false;
    times.push(now);
    return true;
  }

  /** Drops stale timestamps and idle keys (keeps memory bounded on long uptime). */
  prune(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [key, times] of this.buckets) {
      while (times.length > 0 && times[0]! <= cutoff) times.shift();
      if (times.length === 0) this.buckets.delete(key);
    }
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.buckets.clear();
      return;
    }
    this.buckets.delete(key);
  }
}

export function normalizeIp(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "") return "unknown";
  if (/^::ffff:/i.test(trimmed) && isIP(trimmed.slice(7)) === 4) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export type ClientIpHeader = "x-forwarded-for" | "fly-client-ip";

export interface ClientAddressRequest {
  readonly socket: { readonly remoteAddress?: string | undefined };
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

function forwardedHeader(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  const first = Array.isArray(value) ? value[0] : value;
  if (first === undefined) return undefined;
  return first.split(",")[0]?.trim();
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  const first = Array.isArray(value) ? value[0] : value;
  const trimmed = first?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

/**
 * Resolves the client IP for limits. With `trustProxy`, reads the configured
 * proxy header: `x-forwarded-for` behind Caddy (which overwrites it with
 * `{remote_host}`) or `fly-client-ip` behind Fly.io (which overwrites
 * `Fly-Client-IP` and ignores the client-supplied X-Forwarded-For chain).
 * Otherwise the socket address.
 */
export function resolveClientIp(
  req: ClientAddressRequest,
  trustProxy: boolean,
  clientIpHeader: ClientIpHeader = "x-forwarded-for",
): string {
  if (trustProxy) {
    const candidate =
      clientIpHeader === "fly-client-ip"
        ? singleHeader(req.headers["fly-client-ip"])
        : forwardedHeader(req.headers["x-forwarded-for"]);
    if (candidate !== undefined && isIP(candidate) !== 0) return normalizeIp(candidate);
  }
  return normalizeIp(req.socket.remoteAddress);
}
