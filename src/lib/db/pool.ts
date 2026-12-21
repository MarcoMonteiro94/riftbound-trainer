/**
 * Pool `pg` do servidor (#1135): um listener de `error` evita que um socket
 * ocioso derrubado pelo pooler derrube o processo, e `attachDatabasePool`
 * segura a instância serverless da Vercel até as conexões ociosas fecharem
 * (no-op fora da Vercel). O app e o servidor online compartilham as opções de
 * `connection.ts`, mas cada um cria/ fecha o seu pool.
 */
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { pgPoolOptions, type PgPoolOptions } from "./connection";

export interface CreatePgPoolOptions {
  readonly purpose?: "app" | "online";
  /** Test hook: overrides individual PoolConfig fields (e.g. a shorter query_timeout). */
  readonly overrides?: Partial<PgPoolOptions>;
}

export function createPgPool(raw: string, options: CreatePgPoolOptions = {}): Pool {
  const pool = new Pool({
    ...pgPoolOptions(raw, { purpose: options.purpose }),
    ...options.overrides,
  });
  pool.on("error", (error) => {
    console.error("[db] idle connection error:", error.message);
  });
  attachDatabasePool(pool);
  return pool;
}
