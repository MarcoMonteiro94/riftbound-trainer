/**
 * E2E #1172: o card de resultado online cabe na viewport em 844x390.
 *
 * Dois contextos reais (mobile/touch em paisagem e desktop), sala casual e
 * sala practice criadas pelo hub com seed 7, ambos Ready, A concede pelo header.
 * Sem estado injetado: mede o card e as ações no DOM (inside viewport, hit-test,
 * 44px, sem scroll) e clica em Leave room até /online. Cobre também 360x740 e
 * 390x844 para não regredir o layout aprovado.
 */
import { expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import {
  OVERLAY_THEMES,
  OVERLAY_VIEWPORTS,
  assertOverlay,
  setOverlayTheme,
} from "../support/overlay-matrix";
import { AUTH_STATE_PATHS } from "../support/auth-state";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  openPrivateRoom,
  openRoomOptions,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

// Serializa os testes do arquivo: o beforeAll semeia o mesmo deck/estado no Postgres (#1226).
test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const SEED = 7;

function localDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1" ? raw : null;
  } catch {
    return null;
  }
}

const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
const historyAvailable = localDatabaseUrl() !== null && storeKind === "postgres";

async function pointToFixture(context: BrowserContext): Promise<void> {
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

async function landscapePlayer(
  browser: Parameters<typeof newAuthedContext>[0],
  storageState: string,
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    storageState,
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  await pointToFixture(context);
  return context;
}

async function startRoom(pages: readonly [Page, Page], practice: boolean): Promise<void> {
  const [pageA, pageB] = pages;
  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  if (practice) {
    await openRoomOptions(pageA);
    await expect(pageA.getByTestId("online-practice")).toBeVisible();
    await pageA.getByTestId("online-practice").check();
  }
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
}

async function concedeAndOpenResult(page: Page): Promise<void> {
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
}

interface ResultAction {
  present: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
  inViewport: boolean;
  hit: boolean;
}

interface ResultMetrics {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly card: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly bottom: number;
    readonly right: number;
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly overflowY: string;
  };
  readonly actions: Readonly<Record<string, ResultAction>>;
  readonly doc: {
    readonly scrollHeight: number;
    readonly scrollWidth: number;
    readonly innerHeight: number;
    readonly innerWidth: number;
    readonly scrollY: number;
  };
}

const ACTION_TEST_IDS = [
  "online-rematch",
  "online-view-history",
  "online-leave",
  "watch-link-result",
] as const;

async function measureResult(page: Page): Promise<ResultMetrics> {
  return page.evaluate(
    (ids) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const root = document.querySelector<HTMLElement>('[data-testid="game-result"]');
      if (root === null) throw new Error("game-result missing");
      const r = root.getBoundingClientRect();
      const style = getComputedStyle(root);
      const actions: Record<string, ResultAction> = {};
      for (const id of ids) {
        const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (el === null) {
          actions[id] = {
            present: false,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            bottom: 0,
            right: 0,
            inViewport: false,
            hit: false,
          };
          continue;
        }
        const b = el.getBoundingClientRect();
        const cx = Math.max(0, Math.min(viewport.width - 1, b.x + b.width / 2));
        const cy = Math.max(0, Math.min(viewport.height - 1, b.y + b.height / 2));
        const hit = document.elementFromPoint(cx, cy);
        actions[id] = {
          present: true,
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
          bottom: b.bottom,
          right: b.right,
          inViewport:
            b.x >= -1 &&
            b.y >= -1 &&
            b.right <= viewport.width + 1 &&
            b.bottom <= viewport.height + 1,
          hit: hit !== null && (hit === el || el.contains(hit)),
        };
      }
      return {
        viewport,
        card: {
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          bottom: r.bottom,
          right: r.right,
          scrollHeight: root.scrollHeight,
          clientHeight: root.clientHeight,
          overflowY: style.overflowY,
        },
        actions,
        doc: {
          scrollHeight: document.documentElement.scrollHeight,
          scrollWidth: document.documentElement.scrollWidth,
          innerHeight: window.innerHeight,
          innerWidth: window.innerWidth,
          scrollY: window.scrollY,
        },
      };
    },
    ACTION_TEST_IDS as unknown as string[],
  );
}

function expectResultFits(metrics: ResultMetrics, label: string): void {
  expect(metrics.card.y, `${label}: card top`).toBeGreaterThanOrEqual(-1);
  expect(metrics.card.x, `${label}: card left`).toBeGreaterThanOrEqual(-1);
  expect(metrics.card.bottom, `${label}: card bottom inside viewport`).toBeLessThanOrEqual(
    metrics.viewport.height + 1,
  );
  expect(metrics.card.right, `${label}: card right inside viewport`).toBeLessThanOrEqual(
    metrics.viewport.width + 1,
  );
  expect(metrics.card.scrollHeight, `${label}: card content not clipped`).toBeLessThanOrEqual(
    metrics.card.clientHeight + 1,
  );
  expect(metrics.doc.scrollHeight, `${label}: no vertical page scroll`).toBeLessThanOrEqual(
    metrics.doc.innerHeight + 1,
  );
  expect(metrics.doc.scrollWidth, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(
    metrics.doc.innerWidth + 1,
  );
  expect(metrics.doc.scrollY, `${label}: page scrollY`).toBe(0);
  for (const [id, action] of Object.entries(metrics.actions)) {
    if (!action.present) continue;
    expect(action.inViewport, `${label}: ${id} inside viewport`).toBe(true);
    expect(action.hit, `${label}: ${id} hit-testable`).toBe(true);
    expect(action.width, `${label}: ${id} width >= 44`).toBeGreaterThanOrEqual(43.5);
    expect(action.height, `${label}: ${id} height >= 44`).toBeGreaterThanOrEqual(43.5);
  }
}

async function attachShot(testInfo: TestInfo, name: string, page: Page) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test("casual result fits 844x390 with Rematch, View in history and Leave room and leaves to /online", async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const contextA = await landscapePlayer(browser, AUTH_STATE_PATHS[1]!);
  const contextB = await newAuthedContext(browser, {
    storageState: AUTH_STATE_PATHS[2]!,
    viewport: { width: 1440, height: 900 },
  });
  await pointToFixture(contextB);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startRoom([pageA, pageB], false);
    await concedeAndOpenResult(pageA);

    const historyLink = pageA.getByTestId("online-view-history");
    if (historyAvailable) {
      await expect(historyLink).toBeVisible({ timeout: 10_000 });
    } else {
      testInfo.annotations.push({
        type: "note",
        description:
          "View in history needs local Postgres (ONLINE_STORE=postgres + DATABASE_URL), as in CI.",
      });
    }

    const initial = await measureResult(pageA);
    expectResultFits(initial, "casual 844x390 dark");
    expect(initial.actions["online-rematch"]!.present, "Rematch present").toBe(true);
    expect(initial.actions["online-leave"]!.present, "Leave room present").toBe(true);
    if (historyAvailable) {
      expect(initial.actions["online-view-history"]!.present, "View in history present").toBe(true);
    }
    await attachShot(testInfo, "casual-844x390-dark", pageA);

    // Matriz de overlays: 1440/390/360/844 em dark e light sem regressão.
    for (const viewport of OVERLAY_VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        const result = pageA.getByTestId("game-result");
        await expect(result).toBeVisible();
        await assertOverlay(pageA, {
          name: `Casual result ${viewport.name} ${theme}`,
          root: '[data-testid="game-result"]',
          panel: '[data-testid="game-result"]',
          actions: ["View board", "Rematch", "Leave room"],
          modal: true,
          requireDialogRole: true,
          allowPageScroll: false,
        });
        const metrics = await measureResult(pageA);
        expectResultFits(metrics, `casual ${viewport.name} ${theme}`);
        if (viewport.name === "844x390") {
          await attachShot(testInfo, `casual-844x390-${theme}`, pageA);
        }
      }
    }

    // Volta à paisagem e toca em Leave room: chega a /online.
    await pageA.setViewportSize({ width: 844, height: 390 });
    await setOverlayTheme(pageA, "dark");
    const before = await measureResult(pageA);
    expectResultFits(before, "casual 844x390 final");
    await pageA.getByTestId("online-leave").click();
    await expect(pageA).toHaveURL(/\/online$/);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("practice room result fits 844x390 without View in history and leaves to /online", async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const contextA = await landscapePlayer(browser, AUTH_STATE_PATHS[3]!);
  const contextB = await newAuthedContext(browser, {
    storageState: AUTH_STATE_PATHS[4]!,
    viewport: { width: 1440, height: 900 },
  });
  await pointToFixture(contextB);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startRoom([pageA, pageB], true);
    await concedeAndOpenResult(pageA);

    await expect(pageA.getByTestId("online-view-history")).toHaveCount(0);
    const metrics = await measureResult(pageA);
    expectResultFits(metrics, "practice 844x390 dark");
    expect(metrics.actions["online-rematch"]!.present, "Rematch present").toBe(true);
    expect(metrics.actions["online-leave"]!.present, "Leave room present").toBe(true);
    await attachShot(testInfo, "practice-844x390-dark", pageA);

    await setOverlayTheme(pageA, "dark");
    await assertOverlay(pageA, {
      name: "Practice result 844x390 dark",
      root: '[data-testid="game-result"]',
      panel: '[data-testid="game-result"]',
      actions: ["View board", "Rematch", "Leave room"],
      modal: true,
      requireDialogRole: true,
      allowPageScroll: false,
    });

    await pageA.getByTestId("online-leave").click();
    await expect(pageA).toHaveURL(/\/online$/);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
