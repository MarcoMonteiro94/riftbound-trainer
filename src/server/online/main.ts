/**
 * Entrypoint do servidor online (F7 I2): `ONLINE_PORT` (default 3001),
 * `ONLINE_HOST` (default 127.0.0.1), `ONLINE_STORE` (default `memory` até a
 * I3) e shutdown gracioso em SIGINT/SIGTERM.
 */

import { MemoryOnlineStore, type OnlineStore } from "@/lib/sim/online";
import { startOnlineServer } from "./server";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function createStore(): OnlineStore {
  const kind = process.env.ONLINE_STORE ?? "memory";
  if (kind === "memory") return new MemoryOnlineStore();
  console.warn(`ONLINE_STORE=${kind} is not available yet; using the in-memory store`);
  return new MemoryOnlineStore();
}

async function main(): Promise<void> {
  const store = createStore();
  const server = await startOnlineServer({
    port: envInt("ONLINE_PORT", 3001),
    host: process.env.ONLINE_HOST ?? "127.0.0.1",
    store,
    handshakeTimeoutMs: envInt("ONLINE_HANDSHAKE_TIMEOUT_MS", 10_000),
    heartbeatIntervalMs: envInt("ONLINE_HEARTBEAT_INTERVAL_MS", 30_000),
    maxBufferedBytes: envInt("ONLINE_MAX_BUFFERED_BYTES", 1_000_000),
    rateLimit: {
      maxMessages: envInt("ONLINE_RATE_LIMIT_MAX", 60),
      windowMs: envInt("ONLINE_RATE_LIMIT_WINDOW_MS", 1000),
    },
  });

  console.log(`Online server listening on ${server.url} (WebSocket ${server.wsUrl})`);

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Online server received ${signal}, shutting down`);
    void server
      .close()
      .then(() => store.close?.())
      .catch((error: unknown) => {
        console.error("Online server shutdown failed:", error);
      })
      .finally(() => {
        process.exit(0);
      });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void main().catch((error: unknown) => {
  console.error("Online server failed to start:", error);
  process.exit(1);
});
