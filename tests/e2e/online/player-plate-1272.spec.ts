/**
 * E2E online do #1272: em partida real a 390x844, 360x740, 844x390, 1280x720 e
 * 1440x900, dark e light, o nome, o status ("Your turn" / "Waiting") e o
 * relógio ficam legíveis ao mesmo tempo dentro das placas do jogador, do
 * oponente e do espectador, sem interseção entre as caixas de texto e relógio,
 * mesmo com nome longo e com o aviso de desconexão do oponente.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on", trace: "on", screenshot: "on" });

const SEED = 7;
const LONG_NAME_A = "Maria Fernanda Albuquerq";
const LONG_NAME_B = "Bartholomew Maximilian";
const VIEWPORTS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "360x740", width: 360, height: 740 },
  { name: "844x390", width: 844, height: 390 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;
const THEMES = ["dark", "light"] as const;

async function newContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { viewport });
  await context.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return context;
}

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
  }, theme);
  await page.waitForTimeout(40);
}

async function expectNoScroll(page: Page, label: string): Promise<void> {
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));
  expect(scroll.width, `${label}: horizontal scroll`).toBeLessThanOrEqual(scroll.innerWidth);
  expect(scroll.height, `${label}: vertical scroll`).toBeLessThanOrEqual(scroll.innerHeight);
}

interface BoxRead {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface PlateRead {
  readonly side: string;
  readonly plate: BoxRead;
  readonly name: BoxRead;
  readonly task: BoxRead;
  readonly clock: BoxRead | null;
  readonly nameText: string;
  readonly taskText: string;
  readonly clockText: string | null;
  readonly taskClipped: boolean;
  readonly nameOverflow: string;
  readonly nameClipped: boolean;
}

async function readPlates(page: Page): Promise<readonly PlateRead[]> {
  return page.evaluate(() => {
    const round = (value: number) => Math.round(value * 100) / 100;
    const box = (rect: DOMRect) => ({
      left: round(rect.left),
      top: round(rect.top),
      right: round(rect.right),
      bottom: round(rect.bottom),
    });
    const result = [] as PlateRead[];
    for (const plate of document.querySelectorAll<HTMLElement>('[data-testid^="player-plate-"]')) {
      const side = plate.dataset.testid!.replace("player-plate-", "");
      const name = plate.querySelector<HTMLElement>('[data-testid="player-name"]');
      const task = plate.querySelector<HTMLElement>('[data-testid="player-task"]');
      const clock = plate.querySelector<HTMLElement>('[data-testid="player-clock"]');
      if (name === null || task === null) {
        throw new Error(`plate ${side} is missing name or task`);
      }
      const nameStyle = getComputedStyle(name);
      result.push({
        side,
        plate: box(plate.getBoundingClientRect()),
        name: box(name.getBoundingClientRect()),
        task: box(task.getBoundingClientRect()),
        clock: clock === null ? null : box(clock.getBoundingClientRect()),
        nameText: name.textContent ?? "",
        taskText: task.dataset.label ?? "",
        clockText: clock === null ? null : (clock.textContent?.trim() ?? ""),
        taskClipped: task.scrollWidth > task.clientWidth + 1,
        nameOverflow: nameStyle.textOverflow,
        nameClipped: name.scrollWidth > name.clientWidth + 1,
      });
    }
    return result;
  });
}

type Box = BoxRead;

function overlaps(a: Box, b: Box): boolean {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0.5 && height > 0.5;
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.left >= outer.left - 1 &&
    inner.top >= outer.top - 1 &&
    inner.right <= outer.right + 1 &&
    inner.bottom <= outer.bottom + 1
  );
}

function expectPlatesHealthy(
  plates: readonly PlateRead[],
  label: string,
  requiredClockSide?: string,
): void {
  expect(plates.length, `${label}: plate count`).toBe(2);
  expect(
    plates.some((plate) => plate.clock !== null),
    `${label}: at least one plate shows the clock`,
  ).toBe(true);
  for (const plate of plates) {
    const at = `${label} ${plate.side}`;
    expect(plate.nameText.length, `${at}: name text`).toBeGreaterThan(0);
    expect(plate.taskText.length, `${at}: task text`).toBeGreaterThan(0);
    expect(plate.name.right - plate.name.left, `${at}: name box width`).toBeGreaterThan(0);
    expect(plate.name.bottom - plate.name.top, `${at}: name box height`).toBeGreaterThan(0);
    expect(plate.task.right - plate.task.left, `${at}: task box width`).toBeGreaterThan(0);
    expect(plate.task.bottom - plate.task.top, `${at}: task box height`).toBeGreaterThan(0);
    if (requiredClockSide === plate.side) {
      expect(plate.clock, `${at}: clock present`).not.toBeNull();
    }
    if (plate.clock !== null) {
      expect(plate.clockText, `${at}: clock text`).toMatch(/^\d+:\d{2}$/);
      expect(overlaps(plate.name, plate.clock), `${at}: name overlaps clock`).toBe(false);
      expect(overlaps(plate.task, plate.clock), `${at}: task overlaps clock`).toBe(false);
      expect(inside(plate.clock, plate.plate), `${at}: clock leaves plate`).toBe(true);
    }
    expect(overlaps(plate.name, plate.task), `${at}: name overlaps task`).toBe(false);
    expect(inside(plate.name, plate.plate), `${at}: name leaves plate`).toBe(true);
    expect(inside(plate.task, plate.plate), `${at}: task leaves plate`).toBe(true);
    expect(plate.taskClipped, `${at}: task is clipped`).toBe(false);
    expect(plate.nameOverflow, `${at}: name ellipsis`).toBe("ellipsis");
    expect(
      plate.nameClipped || plate.nameText.length <= 8,
      `${at}: long name should ellipsis, not shrink the plate`,
    ).toBe(true);
  }
}

async function expectViewports(
  pages: readonly { readonly page: Page; readonly label: string; readonly clockSide?: string }[],
  phase: "connected" | "disconnected",
): Promise<void> {
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      for (const { page } of pages) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await setTheme(page, theme);
      }
      await pages[0]!.page.waitForTimeout(80);
      for (const entry of pages) {
        const { page, label } = entry;
        const at = `${label} ${viewport.name} ${theme} ${phase}`;
        await expectNoScroll(page, at);
        const plates = await readPlates(page);
        expectPlatesHealthy(plates, at, entry.clockSide);
        if (phase === "disconnected") {
          const notice = page
            .locator('[data-testid="presence-notice"], [data-testid^="watch-presence-"]')
            .first();
          await expect(notice, `${at}: disconnect notice`).toBeVisible();
        }
        const root = page
          .locator('[data-testid="match-table"], [data-testid="online-watch"]')
          .first();
        const rootBox = await root.boundingBox();
        expect(rootBox, `${at}: board`).not.toBeNull();
      }
    }
  }
}

test("name, task and clock are readable without overlap in the online player plates (#1272)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  let contextA: BrowserContext | null = null;
  let contextB: BrowserContext | null = null;
  let contextC: BrowserContext | null = null;
  try {
    contextA = await newContext(browser, { width: 1440, height: 900 });
    contextB = await newContext(browser, { width: 1440, height: 900 });
    contextC = await newContext(browser, { width: 1440, height: 900 });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill(LONG_NAME_A);
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    const code = ((await pageA.getByTestId("online-room-code").textContent()) ?? "").trim();

    await pageB.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill(LONG_NAME_B);
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();

    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:garen");

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible({ timeout: 15_000 });
    await passSetup(
      [
        { page: pageA, toss: "first" },
        { page: pageB, toss: "second" },
      ],
      { steps: 120 },
    );
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Your turn");
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Waiting",
    );
    await expect(pageB.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Waiting");
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Taking the turn",
    );
    await expect(pageA.getByTestId("player-plate-you").getByTestId("player-clock")).toBeVisible();
    await expect(
      pageB.getByTestId("player-plate-opponent").getByTestId("player-clock"),
    ).toBeVisible();
    await expect(pageC.getByTestId("player-plate-you").getByTestId("player-clock")).toBeVisible();
    await expect(pageA.getByTestId("player-plate-you")).toHaveText(/^You/);
    await expect(pageA.getByTestId("player-plate-opponent")).toContainText(LONG_NAME_B);
    await expect(pageB.getByTestId("player-plate-opponent")).toContainText(LONG_NAME_A);

    await expectViewports(
      [
        { page: pageA, label: "player A", clockSide: "you" },
        { page: pageB, label: "player B", clockSide: "opponent" },
        { page: pageC, label: "spectator", clockSide: "you" },
      ],
      "connected",
    );

    // Opponent disconnects: the grace clock and the disconnect notice must keep
    // the three lines legible too.
    await contextB.close();
    contextB = null;
    await expect(pageA.getByTestId("presence-notice")).toBeVisible({ timeout: 10_000 });
    await expect(pageC.getByTestId("watch-presence-p2")).toBeVisible({ timeout: 10_000 });
    await expectViewports(
      [
        { page: pageA, label: "player A" },
        { page: pageC, label: "spectator" },
      ],
      "disconnected",
    );

    for (const [label, page] of [
      ["desktop-dark", pageA],
      ["spectator-dark", pageC],
    ] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await setTheme(page, "dark");
      await testInfo.attach(`plate-1272-${label}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
  } finally {
    await contextC?.close().catch(() => undefined);
    await contextA?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
  }
});
