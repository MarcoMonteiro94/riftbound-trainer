/**
 * Fixture do servidor online para os E2E de transporte (F7 I2, seção 14):
 * sobe `src/server/online/main.ts` como processo filho em 127.0.0.1:3001,
 * espera `/health` e encerra no `afterAll`. O Next build fica no webServer
 * normal do Playwright (porta 3100).
 */

import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import {
  AUTH_STATE_PATHS,
  E2E_BETA_ALLOWLIST,
  E2E_BETA_CUTOFF,
  E2E_ONLINE_ACCOUNT_OFFSET,
  MOCK_SUPABASE_ANON_KEY,
  MOCK_SUPABASE_URL,
  ONLINE_E2E_WORKERS,
} from "../support/auth-state";
import { createHmac } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

export const ONLINE_E2E_PORT = 3001;
const workerIndex = (): number => Math.max(0, Number(process.env.TEST_WORKER_INDEX ?? 0) || 0);
const fixturePort = (): number =>
  (Number(process.env.ONLINE_E2E_PORT ?? ONLINE_E2E_PORT) || ONLINE_E2E_PORT) + workerIndex();
export const ONLINE_E2E_HOST = "127.0.0.1";

/** URL WS do servidor desta worker (cada worker do projeto online tem porta própria, #1226). */
export function fixtureWsUrl(): string {
  return `ws://${ONLINE_E2E_HOST}:${fixturePort()}/ws`;
}

let nextAccountSlot = 1;

/** Um storageState de conta de teste distinto a cada contexto (dois assentos não podem ser a mesma conta). */
export function nextTestAuthState(): string {
  const extras = AUTH_STATE_PATHS.length > 1 ? AUTH_STATE_PATHS.slice(1) : AUTH_STATE_PATHS;
  const all =
    extras.length > E2E_ONLINE_ACCOUNT_OFFSET ? extras.slice(E2E_ONLINE_ACCOUNT_OFFSET) : extras;
  // Contas dedicadas (13–24) divididas entre workers, separadas das fixas dos outros specs.
  const worker = workerIndex() % ONLINE_E2E_WORKERS;
  const size = Math.max(1, Math.ceil(all.length / ONLINE_E2E_WORKERS));
  const pool = all.slice(worker * size, (worker + 1) * size);
  const statePath = pool[(nextAccountSlot - 1) % pool.length]!;
  nextAccountSlot += 1;
  return statePath;
}

async function pointContextToFixture(context: BrowserContext): Promise<void> {
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixtureWsUrl());
}

/** Instala o clique automático no "Enter match" para specs que não testam o modal (#1164). */
async function installAutoEnterMatch(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const button = () => {
      const enter = document.querySelector<HTMLButtonElement>('[data-testid="match-found-enter"]');
      if (enter !== null && !enter.disabled) enter.click();
    };
    window.setInterval(button, 25);
    button();
  });
}

export interface NewAuthedContextOptions extends BrowserContextOptions {
  /** `false` keeps the Match found modal on screen for specs that test it (#1164). */
  readonly autoEnterMatch?: boolean;
}

/** Novo contexto autenticado (sessão de teste do projeto `auth`), para specs com 2+ browsers. */
export async function newAuthedContext(
  browser: Browser,
  options: NewAuthedContextOptions = {},
): Promise<BrowserContext> {
  const { autoEnterMatch = true, ...contextOptions } = options;
  const storageState = contextOptions.storageState ?? nextTestAuthState();
  const context = await browser.newContext({ ...contextOptions, storageState });
  await pointContextToFixture(context);
  if (autoEnterMatch) await installAutoEnterMatch(context);
  return context;
}

/** Segredo HMAC local do servidor E2E (nunca em produção). */
export const E2E_WS_AUTH_SECRET = "e2e-online-ws-local-secret";

/** Token de conta de teste no formato do verifier HMAC local (`signTestAccountToken`). */
export function e2eAccountToken(accountId: string): string {
  const encoded = Buffer.from(accountId, "utf8").toString("base64url");
  const signature = createHmac("sha256", E2E_WS_AUTH_SECRET).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

export interface OnlineFixture {
  readonly port: number;
  readonly httpUrl: string;
  readonly wsUrl: string;
  /** Combined stdout/stderr of the online server process so far (for failure reports). */
  logs(): string;
  stop(): Promise<void>;
}

export interface OnlineFixtureOptions {
  readonly port?: number;
  readonly env?: Record<string, string>;
}

async function waitForHealth(url: string, child: ChildProcess, logs: () => string): Promise<void> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(`Online server exited early with code ${child.exitCode}\n${logs()}`);
    }
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      throw new Error(`Online server did not become healthy at ${url}\n${logs()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function startOnlineFixture(
  options: OnlineFixtureOptions = {},
): Promise<OnlineFixture> {
  const port = options.port ?? fixturePort();
  const host = ONLINE_E2E_HOST;
  const httpUrl = `http://${host}:${port}`;
  const wsUrl = `ws://${host}:${port}/ws`;
  const tsx = path.join(process.cwd(), "node_modules", ".bin", "tsx");
  let output = "";
  const child = spawn(tsx, ["src/server/online/main.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ONLINE_PORT: String(port),
      ONLINE_HOST: host,
      // O servidor WS valida o access token da sessão Supabase no GoTrue local.
      NEXT_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: MOCK_SUPABASE_ANON_KEY,
      BETA_ACCESS_CUTOFF: process.env.BETA_ACCESS_CUTOFF ?? E2E_BETA_CUTOFF,
      BETA_ALLOWLIST_EMAILS: process.env.BETA_ALLOWLIST_EMAILS ?? E2E_BETA_ALLOWLIST,
      // Postgres when DATABASE_URL is present (CI e2e-online job), memory otherwise.
      ONLINE_STORE: process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory"),
      ...options.env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });

  const stop = async (): Promise<void> => {
    if (child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
      }, 3_000);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      child.kill("SIGTERM");
    });
  };

  try {
    await waitForHealth(httpUrl, child, () => output);
  } catch (error) {
    await stop();
    throw error;
  }

  return { port, httpUrl, wsUrl, logs: () => output, stop };
}

/**
 * Opens the Private room view (create room + join with code). `/online` is the
 * Play table (#1302); the room-with-a-friend page is `/online?view=room`.
 */
export async function openPrivateRoom(page: Page): Promise<void> {
  if ((await page.getByTestId("open-private").count()) === 0) await page.goto("/online?view=room");
  await page.getByTestId("open-private").click();
  await expect(page.getByTestId("online-create-name")).toBeVisible();
}

/** Opens Room options (seed + Practice room) in the private create form. */
export async function openRoomOptions(page: Page): Promise<void> {
  await page.getByText("Room options", { exact: true }).click();
}

/** Picks a deck in the lobby's shared deck picker (`starter:annie`, `saved:<id>`...). */
export async function selectLobbyDeck(page: Page, key: string): Promise<void> {
  const slug = key.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  await page.getByTestId("deck-change").click();
  await page.getByTestId(`deck-option-${slug}`).click();
  await page.getByTestId("deck-use").click();
  await expect(page.getByTestId("deck-picker")).toHaveCount(0);
}
