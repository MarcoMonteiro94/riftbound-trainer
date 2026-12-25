/**
 * Entrypoint do servidor online (F7 I2/I3): lê a configuração de hardening de
 * `config.ts` (`ONLINE_PORT`, `ONLINE_HOST`, `ALLOWED_ORIGINS`,
 * `MAX_CONNECTIONS`, timeouts etc.), escolhe o store (`postgres` por padrão
 * quando há `DATABASE_URL`; `memory` força o fallback local), expõe `/health` e
 * `/readyz` (com `select 1` no Postgres) e faz shutdown gracioso em
 * SIGINT/SIGTERM: fecha sockets, drena as salas e persiste antes de sair.
 */

import { loadOnlineConfig, serverPersonaPlayer } from "./config";
import { SearchQueue } from "./search-queue";
import { createOnlineAccessTokenVerifier } from "./identity";
import { createStructuredLogger, errorSummary } from "./log";
import { startOnlineServer } from "./server";
import { createPostgresSavedDeckLookup, selectOnlineStore } from "./postgres-store";

const logger = createStructuredLogger();

async function main(): Promise<void> {
  const config = loadOnlineConfig(process.env);
  const selection = selectOnlineStore(process.env);
  const store = selection.store;
  logger.info("store_selected", { store: selection.kind, reason: selection.reason });
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const savedDecks =
    selection.kind === "postgres" && databaseUrl !== undefined && databaseUrl !== ""
      ? createPostgresSavedDeckLookup(databaseUrl)
      : undefined;
  const pingStore = store.ping?.bind(store);
  const readyCheck = pingStore === undefined ? undefined : () => pingStore();
  const verifyAccessToken = createOnlineAccessTokenVerifier();
  const server = await startOnlineServer({
    port: config.port,
    host: config.host,
    store,
    handshakeTimeoutMs: config.handshakeTimeoutMs,
    heartbeatIntervalMs: config.heartbeatIntervalMs,
    maxBufferedBytes: config.maxBufferedBytes,
    rateLimit: config.rateLimit,
    actionRateLimit: config.actionRateLimit,
    maxConnections: config.maxConnections,
    maxConnectionsPerIp: config.maxConnectionsPerIp,
    maxRoomsPerIp: config.maxRoomsPerIp,
    trustProxy: config.trustProxy,
    clientIpHeader: config.clientIpHeader,
    httpKeepAliveTimeoutMs: config.httpKeepAliveTimeoutMs,
    httpHeadersTimeoutMs: config.httpHeadersTimeoutMs,
    httpRequestTimeoutMs: config.httpRequestTimeoutMs,
    logger,
    ...(config.allowedOrigins === undefined ? {} : { allowedOrigins: config.allowedOrigins }),
    ...(readyCheck === undefined ? {} : { readyCheck }),
    ...(savedDecks === undefined ? {} : { getSavedDeck: savedDecks.getSavedDeck }),
    ...(verifyAccessToken === undefined ? {} : { verifyAccessToken }),
    actionTimeoutMs: config.actionTimeoutMs,
    disconnectGraceMs: config.disconnectGraceMs,
    seriesSideboardMs: config.seriesSideboardMs,
    rankedBestOf3: config.rankedBestOf3,
    finishedRoomTtlMs: config.finishedRoomTtlMs,
    abandonedRoomTtlMs: config.abandonedRoomTtlMs,
    sweepIntervalMs: config.sweepIntervalMs,
    persona: {
      enabled: config.personasEnabled,
      maxConcurrentMatches: config.personaMaxMatches,
      tables: config.personaTables,
      pauseTables: config.personaPauseTables,
      rankedMatches: config.personaRanked,
      waitMinMs: config.personaWaitMinMs,
      waitMaxMs: config.personaWaitMaxMs,
      turnTimeScale: config.personaTurnTimeScale,
      tableTimeScale: config.personaTableTimeScale,
      rematchRefuseRate: config.personaRematchRefuseRate,
    },
    personaPlayer: serverPersonaPlayer(config),
    personaSearch: new SearchQueue({ maxHeavy: config.personaMaxSearches }),
  });

  logger.info("online_server_started", {
    host: config.host,
    port: server.port,
    wsUrl: server.wsUrl,
    store: selection.kind,
    readyCheck: readyCheck !== undefined,
    accountsConfigured: verifyAccessToken !== undefined,
    allowedOrigins: config.allowedOrigins?.length ?? null,
    maxConnections: config.maxConnections,
    maxConnectionsPerIp: config.maxConnectionsPerIp,
    maxRoomsPerIp: config.maxRoomsPerIp,
    trustProxy: config.trustProxy,
    clientIpHeader: config.clientIpHeader,
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("shutdown_started", { signal });
    const forceTimer = setTimeout(() => {
      logger.error("shutdown_timeout", { timeoutMs: config.shutdownTimeoutMs });
      process.exit(1);
    }, config.shutdownTimeoutMs);
    forceTimer.unref?.();
    void (async () => {
      let failed = false;
      try {
        await server.close();
      } catch (error) {
        failed = true;
        logger.error("shutdown_failed", { phase: "server", error: errorSummary(error) });
      }
      try {
        await store.close?.();
      } catch (error) {
        failed = true;
        logger.error("shutdown_failed", { phase: "store", error: errorSummary(error) });
      }
      if (savedDecks !== undefined) {
        try {
          await savedDecks.close();
        } catch (error) {
          failed = true;
          logger.error("shutdown_failed", { phase: "decks", error: errorSummary(error) });
        }
      }
      clearTimeout(forceTimer);
      logger.info("shutdown_complete", { failed });
      process.exit(failed ? 1 : 0);
    })();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void main().catch((error: unknown) => {
  logger.error("online_server_failed", { error: errorSummary(error) });
  process.exit(1);
});
