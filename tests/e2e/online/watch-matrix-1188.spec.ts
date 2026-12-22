/**
 * #1188: matriz do watch online (`/online/watch/<code>`) em 4 viewports ×
 * dark/light. Dois contextos reais criam/entram na sala, escolhem starters,
 * dão Ready e jogam o setup interativo; o terceiro contexto assiste à partida
 * ao vivo. Mede overflow horizontal zero e `spectator-table` dentro da largura
 * em 1440x900, 390x844, 360x740 e 844x390, nos dois temas.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";
import { ONLINE_OVERLAY_SHAPES, OVERLAY_THEMES, setOverlayTheme } from "../support/overlay-matrix";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function openContext(browser: Browser): Promise<BrowserContext> {
  const context = await newAuthedContext(browser);
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) => visible(page.getByTestId("match-header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

test("watch online: 4 viewports × dark/light sem overflow horizontal e spectator-table dentro da largura", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA = await openContext(browser);
  const contextB = await openContext(browser);
  const contextC = await openContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  try {
    await pageA.goto("/online?seed=7");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = ((await pageA.getByTestId("online-room-code").textContent()) ?? "").trim();
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    const seq = await pageA.getByTestId("match-table").getAttribute("data-seq");
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", seq!);

    for (const shape of ONLINE_OVERLAY_SHAPES) {
      for (const theme of OVERLAY_THEMES) {
        const at = `${shape.name} ${theme}`;
        await pageC.setViewportSize({ width: shape.width, height: shape.height });
        await setOverlayTheme(pageC, theme);
        await pageC.waitForTimeout(100);
        await expect(pageC.getByTestId("spectator-table"), `${at}: spectator board`).toBeVisible();
        const metrics = await pageC.evaluate(() => {
          const doc = document.documentElement;
          const body = document.body;
          const boxOf = (el: Element | null) => {
            if (el === null) return null;
            const r = el.getBoundingClientRect();
            return {
              x: Math.round(r.x * 10) / 10,
              y: Math.round(r.y * 10) / 10,
              width: Math.round(r.width * 10) / 10,
              height: Math.round(r.height * 10) / 10,
              right: Math.round(r.right * 10) / 10,
              bottom: Math.round(r.bottom * 10) / 10,
            };
          };
          return {
            viewport: { width: innerWidth, height: innerHeight },
            docScrollWidth: doc.scrollWidth,
            bodyScrollWidth: body.scrollWidth,
            docScrollHeight: doc.scrollHeight,
            spectator: boxOf(document.querySelector('[data-testid="spectator-table"]')),
            table: boxOf(
              document.querySelector('[data-testid="spectator-table"] [data-testid="table"]'),
            ),
            watch: boxOf(document.querySelector('[data-testid="online-watch"]')),
            code:
              document
                .querySelector('[data-testid="online-watch"]')
                ?.getAttribute("data-room-status") ?? null,
          };
        });
        await testInfo.attach(`watch-${shape.name}-${theme}.json`, {
          body: JSON.stringify(metrics, null, 2),
          contentType: "application/json",
        });
        expect(metrics.viewport.width, `${at}: viewport width`).toBe(shape.width);
        expect(metrics.docScrollWidth, `${at}: document horizontal overflow`).toBeLessThanOrEqual(
          shape.width,
        );
        expect(metrics.bodyScrollWidth, `${at}: body horizontal overflow`).toBeLessThanOrEqual(
          shape.width,
        );
        expect(metrics.spectator, `${at}: spectator-table`).not.toBeNull();
        expect(metrics.spectator!.x, `${at}: spectator left`).toBeGreaterThanOrEqual(-1);
        expect(metrics.spectator!.right, `${at}: spectator right`).toBeLessThanOrEqual(
          shape.width + 1,
        );
        expect(metrics.table, `${at}: table`).not.toBeNull();
        expect(metrics.table!.x, `${at}: table left`).toBeGreaterThanOrEqual(-1);
        expect(metrics.table!.right, `${at}: table right`).toBeLessThanOrEqual(shape.width + 1);
        await testInfo.attach(`watch-${shape.name}-${theme}`, {
          body: await pageC.screenshot(),
          contentType: "image/png",
        });
      }
    }
  } finally {
    for (const context of [contextA, contextB, contextC]) {
      await context.close().catch(() => undefined);
    }
  }
});
