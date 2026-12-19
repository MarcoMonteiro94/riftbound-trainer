/**
 * Entrypoint do servidor online (F7 I2/I3): `ONLINE_PORT` (default 3001),
 * `ONLINE_HOST` (default 127.0.0.1), `ONLINE_STORE` (`postgres` por padrão
 * quando há `DATABASE_URL`; `memory` força o fallback local, sempre logado)
 * e shutdown gracioso em SIGINT/SIGTERM.
 */

import { DEFAULT_TIMEOUT_POLICY } from "@/lib/sim/online";
import { DEFAULT_MAX_BUFFERED_BYTES, startOnlineServer } from "./server";
import { createPostgresSavedDeckLookup, selectOnlineStore } from "./postgres-store";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

async function main(): Promise<void> {
  const selection = selectOnlineStore(process.env);
  const store = selection.store;
  console.log(`Online store: ${selection.kind} (${selection.reason})`);
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const savedDecks =
    selection.kind === "postgres" && databaseUrl !== undefined && databaseUrl !== ""
      ? createPostgresSavedDeckLookup(databaseUrl)
      : undefined;
  const server = await startOnlineServer({
    port: envInt("ONLINE_PORT", 3001),
    host: process.env.ONLINE_HOST ?? "127.0.0.1",
    store,
    handshakeTimeoutMs: envInt("ONLINE_HANDSHAKE_TIMEOUT_MS", 10_000),
    heartbeatIntervalMs: envInt("ONLINE_HEARTBEAT_INTERVAL_MS", 30_000),
    maxBufferedBytes: envInt("ONLINE_MAX_BUFFERED_BYTES", DEFAULT_MAX_BUFFERED_BYTES),
    rateLimit: {
      maxMessages: envInt("ONLINE_RATE_LIMIT_MAX", 60),
      windowMs: envInt("ONLINE_RATE_LIMIT_WINDOW_MS", 1000),
    },
    ...(savedDecks === undefined ? {} : { getSavedDeck: savedDecks.getSavedDeck }),
    actionTimeoutMs: envInt("ONLINE_ACTION_TIMEOUT_MS", DEFAULT_TIMEOUT_POLICY.actionTimeoutMs),
    disconnectGraceMs: envInt(
      "ONLINE_DISCONNECT_GRACE_MS",
      DEFAULT_TIMEOUT_POLICY.disconnectGraceMs,
    ),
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
      .then(() => savedDecks?.close())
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
