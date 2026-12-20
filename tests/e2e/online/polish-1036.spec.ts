import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 9;
const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) await pick.locator("[data-battlefield-index]").first().click();
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) await toss.getByRole("button", { name: "Go first" }).click();
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan))
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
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

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();
  await expect(card).toBeEnabled();
  await card.click();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.click();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

test("online desktop header targets are 44px and the decision wait copy names the player (#1036)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA: BrowserContext = await browser.newContext({ ...DESKTOP });
  const contextB: BrowserContext = await browser.newContext({ ...DESKTOP });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  for (const page of [pageA, pageB]) {
    await page.addInitScript((wsUrl: string) => {
      (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
  }
  try {
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, "starter:annie");

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:annie");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    const headerA = pageA.getByTestId("match-header");
    for (const name of ["Help", "Setup", "Concede"] as const) {
      const button = headerA.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box, `${name} bbox`).not.toBeNull();
      expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44);
    }

    await playCardFromHand(pageA, "Traveling Merchant");
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await expect(pageA.getByTestId("chain-action")).toHaveText("End Turn");
    await pageA.getByTestId("chain-action").click();
    await expect(pageA.getByTestId("decision")).toContainText(
      "Annie - Dark Child: ready up to 2 runes",
    );

    // #1031 moved the online decision to a modal for the deciding seat; the
    // opponent reads the waiting state from the spotlight/priority notice.
    await expect(pageB.getByTestId("decision")).toHaveCount(0);
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Waiting for Ana");
    await expect(pageB.getByTestId("online-priority-notice")).toContainText("Waiting for Ana");
    await expect(pageB.getByTestId("match-table")).not.toContainText("the Ana");
    const overflow = await pageB.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await testInfo.attach("online-desktop-1440x900", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
