/**
 * #990 online: the Display text size slider is reachable from the Setup drawer
 * on a desktop seat and a phone seat, changes the Might badge live, persists
 * across reload, leaves pile counters untouched, and the read-only spectator
 * applies its own stored size with no controls.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { openSetup } from "../helpers";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 9;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: page === pageA ? "Go first" : "Go second" }).click();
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

async function badgeMetrics(locator: Locator) {
  return locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const card = node.closest('[role="img"]')!.getBoundingClientRect();
    return {
      fontSize: parseFloat(getComputedStyle(node).fontSize),
      insideCard:
        box.left >= card.left - 1 &&
        box.right <= card.right + 1 &&
        box.top >= card.top - 1 &&
        box.bottom <= card.bottom + 1,
      noClip:
        node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1,
    };
  });
}

async function pileMetrics(page: Page) {
  return page.locator('[data-testid="pile-count"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      text: node.textContent?.trim() ?? "",
      fontSize: parseFloat(getComputedStyle(node).fontSize),
      width: Math.round(node.getBoundingClientRect().width * 10) / 10,
    })),
  );
}

async function expectNoScroll(page: Page, label: string) {
  const m = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(m.sh, `${label}: vertical scroll`).toBeLessThanOrEqual(m.ih);
  expect(m.sw, `${label}: horizontal scroll`).toBeLessThanOrEqual(m.iw);
}

async function setMax(page: Page, mobile: boolean) {
  if (mobile) {
    await openSetup(page);
  } else {
    await openSetup(page);
  }
  const slider = page.getByTestId("board-text-scale");
  await expect(slider).toBeVisible();
  await slider.focus();
  await page.keyboard.press("End");
  await expect(slider).toHaveValue("160");
  await expect(slider).toHaveAttribute("aria-valuetext", "160%");
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(page.getByTestId("practice-setup")).toHaveCount(0);
}

test("#990 online: slider scales the Might badge for each seat, persists on reload and the spectator uses its own size", async ({
  browser,
}, testInfo) => {
  test.setTimeout(200_000);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
  });
  const contextC: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  for (const page of [pageA, pageB, pageC]) {
    await page.addInitScript((wsUrl: string) => {
      (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
  }
  // The spectator has no controls: its own browser preference is read from storage.
  await contextC.addInitScript(() =>
    window.localStorage.setItem("riftbound.boardTextScale", "160"),
  );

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
    await expect(pageA.getByTestId("match-header").getByText(/^Turn 1/)).toBeVisible();

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("board-text-scale")).toHaveCount(0);
    await expect(pageC.getByTestId("setup-toggle")).toHaveCount(0);

    // p1 plays a unit from the hand into its Base; all three windows can read its Might badge.
    await playCardFromHand(pageA, "Traveling Merchant");
    const badgeA = pageA
      .getByRole("region", { name: "Your Base" })
      .locator("[data-might]:visible")
      .first();
    const badgeB = pageB
      .getByRole("region", { name: "Ana's Base" })
      .locator("[data-might]:visible")
      .first();
    const badgeC = pageC
      .getByRole("region", { name: "Player 1's Base" })
      .locator("[data-might]:visible")
      .first();
    await expect(badgeA).toBeVisible();
    await expect(badgeB).toBeVisible();
    await expect(badgeC).toBeVisible();

    const aBefore = await badgeMetrics(badgeA);
    const bBefore = await badgeMetrics(badgeB);
    const cBefore = await badgeMetrics(badgeC);
    const pilesA = await pileMetrics(pageA);
    expect(aBefore.fontSize).toBeCloseTo(13);
    expect(bBefore.fontSize).toBeCloseTo(13);
    expect(cBefore.fontSize).toBeCloseTo(16);
    expect(cBefore.insideCard).toBe(true);
    expect(cBefore.noClip).toBe(true);
    await testInfo.attach("online-seat-default-130", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    await setMax(pageA, false);
    expect(await pageA.evaluate(() => localStorage.getItem("riftbound.boardTextScale"))).toBe(
      "160",
    );
    await expect.poll(async () => (await badgeMetrics(badgeA)).fontSize).toBeCloseTo(16);
    const aAfter = await badgeMetrics(badgeA);
    expect(aAfter.insideCard).toBe(true);
    expect(aAfter.noClip).toBe(true);
    expect(await pileMetrics(pageA), "pile counters unchanged").toEqual(pilesA);
    // The other seat and the spectator keep their own browser preference.
    expect((await badgeMetrics(badgeB)).fontSize).toBeCloseTo(13);
    expect((await badgeMetrics(badgeC)).fontSize).toBeCloseTo(16);
    await expectNoScroll(pageA, "online desktop max");
    await testInfo.attach("online-seat-max-160", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    // Phone seat: the slider is reachable through Menu > Setup, works by keyboard
    // and scales the opponent's Might badge in its own viewport.
    await setMax(pageB, true);
    await expect.poll(async () => (await badgeMetrics(badgeB)).fontSize).toBeCloseTo(16);
    const bAfter = await badgeMetrics(badgeB);
    expect(bAfter.insideCard).toBe(true);
    expect(bAfter.noClip).toBe(true);
    await expectNoScroll(pageB, "online mobile max");
    await testInfo.attach("online-mobile-max-160", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    // Reload keeps the seat's choice through the online resume.
    await pageA.reload();
    await expect(pageA.getByTestId("match-table")).toBeVisible({ timeout: 15_000 });
    const reloadedBadge = pageA
      .getByRole("region", { name: "Your Base" })
      .locator("[data-might]:visible")
      .first();
    await expect(reloadedBadge).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => (await badgeMetrics(reloadedBadge)).fontSize, { timeout: 15_000 })
      .toBeCloseTo(16);
    expect(await pageA.evaluate(() => localStorage.getItem("riftbound.boardTextScale"))).toBe(
      "160",
    );

    // The spectator still reads its own stored 160% and remains read-only.
    expect((await badgeMetrics(badgeC)).fontSize).toBeCloseTo(16);
    await expect(pageC.getByTestId("board-text-scale")).toHaveCount(0);
    await expectNoScroll(pageC, "online spectator");
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
    await contextC.close().catch(() => undefined);
  }
});
