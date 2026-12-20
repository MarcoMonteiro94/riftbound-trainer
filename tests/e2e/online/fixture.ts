/**
 * Fixture do servidor online para os E2E de transporte (F7 I2, seção 14):
 * sobe `src/server/online/main.ts` como processo filho em 127.0.0.1:3001,
 * espera `/health` e encerra no `afterAll`. O Next build fica no webServer
 * normal do Playwright (porta 3100).
 */

import { expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

export const ONLINE_E2E_PORT = 3001;
const fixturePort = (): number =>
  Number(process.env.ONLINE_E2E_PORT ?? ONLINE_E2E_PORT) || ONLINE_E2E_PORT;
export const ONLINE_E2E_HOST = "127.0.0.1";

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

/** Opens the hub's secondary Private room view (create room + join with code). */
export async function openPrivateRoom(page: Page): Promise<void> {
  await page.getByTestId("open-private").click();
  await expect(page.getByTestId("online-create-name")).toBeVisible();
}

/** Opens Room options (seed + Practice room) in the private create form. */
export async function openRoomOptions(page: Page): Promise<void> {
  await page.getByText("Room options", { exact: true }).click();
}

const STARTER_NAMES: Readonly<Record<string, string>> = {
  "starter:annie": "Annie – Dark Child",
  "starter:garen": "Garen – Might of Demacia",
};

/** Picks a deck in the lobby's shared deck picker (`starter:annie`, `saved:<id>`...). */
export async function selectLobbyDeck(page: Page, key: string): Promise<void> {
  const current = (await page.getByTestId("selected-deck-name").textContent())?.trim();
  if (STARTER_NAMES[key] === current) return;
  const slug = key.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  await page.getByTestId("deck-change").click();
  await page.getByTestId(`deck-option-${slug}`).click();
  await page.getByTestId("deck-use").click();
  await expect(page.getByTestId("deck-picker")).toHaveCount(0);
}
