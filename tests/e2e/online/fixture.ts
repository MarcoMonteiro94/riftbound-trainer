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

/**
 * A room link opened without a seat or a chosen deck plays Garen: the Play table
 * brings the equipped deck (Annie by default) and the specs expect Annie vs Garen.
 */
async function installGuestDeck(context: BrowserContext): Promise<void> {
  await context.addInitScript((equippedKey) => {
    const code = /^\/online\/room\/([A-Z2-9]+)$/.exec(window.location.pathname)?.[1];
    if (code === undefined) return;
    if (window.localStorage.getItem(`riftbound.online.session.${code}`) !== null) return;
    if (window.localStorage.getItem(equippedKey) !== null) return;
    window.localStorage.setItem(equippedKey, "garen");
  }, "riftbound.play.equippedDeck");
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

/**
 * Auto resolve vem ligado (#1439) e a maioria dos specs passa cada Priority na mão:
 * eles começam em Off. Uma escolha já feita no aparelho não é sobrescrita.
 */
async function installAutoResolveOff(context: BrowserContext): Promise<void> {
  await context.addInitScript((key) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, "off");
  }, "riftbound.autoResolveTriggers");
}

/**
 * O Play oferece melhor de 3 (#1488) e a maioria dos specs joga uma partida só: eles
 * começam em "One game". Uma escolha já feita no aparelho não é sobrescrita.
 */
async function installSingleGame(context: BrowserContext): Promise<void> {
  await context.addInitScript((key) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, "bo1");
  }, "riftbound.play.format");
}

export interface NewAuthedContextOptions extends BrowserContextOptions {
  /** `true` mantém o padrão do app (On) em vez de Off (#1439). */
  readonly appAutoResolve?: boolean;
  /** `true` mantém o padrão do app (melhor de 3) em vez de "One game" (#1488). */
  readonly appFormat?: boolean;
  /** `false` keeps the Match found modal on screen for specs that test it (#1164). */
  readonly autoEnterMatch?: boolean;
}

/** Novo contexto autenticado (sessão de teste do projeto `auth`), para specs com 2+ browsers. */
export async function newAuthedContext(
  browser: Browser,
  options: NewAuthedContextOptions = {},
): Promise<BrowserContext> {
  const {
    autoEnterMatch = true,
    appAutoResolve = false,
    appFormat = false,
    ...contextOptions
  } = options;
  const storageState = contextOptions.storageState ?? nextTestAuthState();
  const context = await browser.newContext({ ...contextOptions, storageState });
  await pointContextToFixture(context);
  await installGuestDeck(context);
  if (!appAutoResolve) await installAutoResolveOff(context);
  if (!appFormat) await installSingleGame(context);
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

const EQUIPPED_DECK_KEY = "riftbound.play.equippedDeck";

/** A click or a change before hydration is lost: wait until React owns the table. */
export async function waitForTable(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const table = document.querySelector('[data-testid="prematch"]');
    return table !== null && Object.keys(table).some((key) => key.startsWith("__reactFiber"));
  });
}

/**
 * The Play table in Friend mode (#1303), where rooms are created and joined.
 * `/online?seed=N` is already there; anything else goes to `/online?view=room`.
 */
export async function openFriendTable(page: Page): Promise<void> {
  const url = new URL(page.url(), "http://unknown");
  const there =
    url.pathname === "/online" &&
    (url.searchParams.has("seed") || url.searchParams.get("view") === "room");
  if (!there) await page.goto("/online?view=room");
  await waitForTable(page);
}

/** Seat name for this page: the screen has no name field, the harness overrides the account's. */
export async function setSeatName(page: Page, name: string): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as { __RIFTBOUND_ONLINE_NAME__?: string }).__RIFTBOUND_ONLINE_NAME__ = value;
  }, name);
}

/** Sets "undo" before creating: a checkbox on desktop, a toggle on the phone. */
export async function setUndo(page: Page, allowed: boolean): Promise<void> {
  const box = page.getByTestId("online-practice");
  if (await box.isVisible()) {
    await box.setChecked(allowed);
    return;
  }
  const toggle = page.getByTestId("online-practice-toggle");
  if ((await toggle.getAttribute("aria-pressed")) !== String(allowed)) await toggle.click();
}

export interface CreateRoomOptions {
  readonly name?: string;
  /** Off by default, as the specs that predate the table expect. */
  readonly undo?: boolean;
}

/** Creates a room from the Play table and waits for its page. */
export async function createRoom(page: Page, options: CreateRoomOptions = {}): Promise<void> {
  await openFriendTable(page);
  if (options.name !== undefined) await setSeatName(page, options.name);
  await setUndo(page, options.undo === true);
  await page.getByTestId("play-go").click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
}

/** On the phone the code field lives in a window; opens it once. `true` on the phone. */
async function openCodeWindow(page: Page): Promise<boolean> {
  if ((await page.getByTestId("room-join-sheet").count()) > 0) return true;
  const phoneEntry = page.getByRole("button", { name: "I have a code" });
  if (!(await phoneEntry.isVisible())) return false;
  await phoneEntry.click();
  return true;
}

/** Types a code on the table (a window at the top on the phone) without waiting for the result. */
export async function enterRoomCode(page: Page, code: string): Promise<void> {
  const onPhone = await openCodeWindow(page);
  await page.getByTestId("room-code-input").filter({ visible: true }).fill(code);
  await page.getByTestId(onPhone ? "room-join-sheet" : "room-join").click();
}

/** Joins by code from the table. The guest plays Garen, the server's default for seat 2. */
export async function joinRoomByCode(
  page: Page,
  code: string,
  options: { readonly name?: string } = {},
): Promise<void> {
  await openFriendTable(page);
  if (options.name !== undefined) await setSeatName(page, options.name);
  await page.evaluate((key) => window.localStorage.setItem(key, "garen"), EQUIPPED_DECK_KEY);
  await enterRoomCode(page, code);
  await expect(page).toHaveURL(new RegExp(`/online/room/${code}$`));
}

/** Opens the watch page of a code typed on the table. */
export async function watchRoomByCode(page: Page, code: string): Promise<void> {
  await openFriendTable(page);
  const onPhone = await openCodeWindow(page);
  await page.getByTestId("room-code-input").filter({ visible: true }).fill(code);
  await page.getByTestId(onPhone ? "room-watch-sheet" : "room-watch").click();
  await expect(page).toHaveURL(new RegExp(`/online/watch/${code}$`));
}

/** Picks a deck in the room through the Play deck window (`starter:annie`, `saved:<id>`). */
export async function selectLobbyDeck(page: Page, key: string): Promise<void> {
  await page.getByTestId("deck-change").click();
  await page.getByTestId(`deck-tile-${key.replace(/^(starter|saved):/, "")}`).click();
  await expect(page.getByTestId("deck-window")).toHaveCount(0);
}
