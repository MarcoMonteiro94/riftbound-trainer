/**
 * E2E #1302: a busca acontece na mesa do Play. Nada salta entre pronto, buscando
 * e partida encontrada; a queda de conexão pausa e retoma sozinha; depois de 60s
 * sem ninguém a mesa oferece o bot. O servidor online é o real.
 */

import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "390x844", width: 390, height: 844 },
  { name: "844x390", width: 844, height: 390 },
] as const;

/** As caixas que não podem se mexer quando a busca começa e quando a partida aparece. */
async function frame(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const box = async (name: string, selector: string) => {
    const rect = await page.locator(selector).first().boundingBox();
    expect(rect, name).not.toBeNull();
    return [name, Math.round(rect!.x), Math.round(rect!.y), Math.round(rect!.width)].join(" ");
  };
  return [
    await box("tabs", '[aria-label="Play against"]'),
    await box("table", '[data-testid="prematch"]'),
    await box("you", '[data-testid="play-you"]'),
    await box(
      "button",
      '[data-testid="prematch"] :is([data-testid="play-go"], [data-testid="queue-cancel"].btn-secondary, [data-testid="match-found-enter"])',
    ),
  ];
}

for (const viewport of VIEWPORTS) {
  test(`nothing jumps between ready, searching and found at ${viewport.name}`, async ({
    browser,
  }, testInfo) => {
    const size = { width: viewport.width, height: viewport.height };
    const contextA = await newAuthedContext(browser, { viewport: size, autoEnterMatch: false });
    const contextB = await newAuthedContext(browser, { viewport: size });
    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();
      await pageA.goto("/play");
      const ready = await frame(pageA);

      await pageA.getByTestId("play-go").click();
      await expect(pageA.getByTestId("queue-status")).toBeVisible();
      await expect(pageA.getByTestId("queue-cancel")).toHaveText("Cancel search");
      expect(await frame(pageA), "searching").toEqual(ready);
      await testInfo.attach(`searching-${viewport.name}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });

      await pageB.goto("/play");
      await pageB.getByTestId("play-go").click();
      await expect(pageA.getByTestId("match-found-enter")).toBeVisible();
      expect(await frame(pageA), "found").toEqual(ready);
      await testInfo.attach(`found-${viewport.name}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
      await expect(pageA).toHaveURL(/\/online\/room\//, { timeout: 20_000 });
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}

test("a dropped connection pauses the search and it resumes alone", async ({ browser }) => {
  const context = await newAuthedContext(browser);
  try {
    const page = await context.newPage();
    const sockets: WebSocketRoute[] = [];
    let down = false;
    await page.routeWebSocket(fixture.wsUrl, (socket) => {
      if (down) {
        void socket.close();
        return;
      }
      socket.connectToServer();
      sockets.push(socket);
    });
    await page.goto("/online");
    await page.getByTestId("play-go").click();
    await expect(page.getByTestId("queue-cancel")).toHaveText("Cancel search");

    down = true;
    await sockets.at(-1)!.close();
    await expect(page.getByTestId("search-name")).toHaveText("Connection lost");
    await expect(page.getByTestId("search-note")).toHaveText(
      "Reconnecting. Your search is paused.",
    );
    await expect(page.getByTestId("queue-timer")).toHaveAttribute("aria-label", /, paused$/);

    down = false;
    await expect(page.getByTestId("search-name")).toHaveText("Looking for someone", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("queue-timer")).toHaveAttribute(
      "aria-label",
      /^Elapsed \d+:\d\d$/,
    );
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("play-go")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("after 60s with nobody the table offers the bot", async ({ browser }) => {
  const context = await newAuthedContext(browser);
  try {
    const page = await context.newPage();
    await page.clock.install();
    await page.goto("/online?mode=ranked");
    await page.getByTestId("play-go").click();
    await expect(page.getByTestId("queue-cancel")).toHaveText("Cancel search");
    await expect(page.getByTestId("play-bot-instead")).toHaveCount(0);

    await page.clock.fastForward("01:01");
    await expect(page.getByTestId("search-name")).toHaveText("Quiet right now");
    await expect(page.getByTestId("search-note")).toHaveText("You keep your place while you wait.");
    await page.getByTestId("play-bot-instead").click();
    await expect(page.getByTestId("online-hub")).toHaveAttribute("data-mode", "bot");
    await expect(page.getByTestId("play-go")).toContainText("Play vs Bot");
  } finally {
    await context.close();
  }
});
