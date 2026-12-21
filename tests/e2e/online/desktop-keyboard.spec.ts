/**
 * E2E online desktop (1440x900) de teclado (#961): depois de Enter em End Turn
 * a decisão da Annie abre com foco (não no body), Confirm fica a poucos Tabs e,
 * ao confirmar, o foco volta para a ação primária na mesa, nunca para o body.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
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
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 9;
const DESKTOP = { viewport: { width: 1440, height: 900 } };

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

test("#961: Enter on End Turn focuses the decision, Tab reaches Confirm and Enter returns focus to the table", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA: BrowserContext = await newAuthedContext(browser, { ...DESKTOP });
  const contextB: BrowserContext = await newAuthedContext(browser, { ...DESKTOP });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  for (const page of [pageA, pageB]) {
    await page.addInitScript((wsUrl: string) => {
      (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
  }

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:annie");
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB);
  await expect(pageA.getByTestId("match-header").getByText(/^Turn 1/)).toBeVisible();

  // #1036: online desktop chrome keeps Help, Setup and Concede at 44x44.
  const headerA = pageA.getByTestId("match-header");
  for (const name of ["Help", "Setup", "Concede"] as const) {
    const box = await headerA.getByRole("button", { name, exact: true }).boundingBox();
    expect(box, `${name} bbox`).not.toBeNull();
    expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44);
  }

  // Turn 1: p1 plays Traveling Merchant so Annie's trigger asks which runes to ready.
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
  );

  const action = pageA.getByTestId("chain-action");
  await expect(action).toHaveText("End Turn");
  await action.focus();
  await expect(action).toBeFocused();
  await pageA.keyboard.press("Enter");

  const decision = pageA.getByTestId("decision");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decision).toBeVisible();

  // #1036: the other seat reads the waiting state with the player name, no article.
  await expect(pageB.getByTestId("decision")).toHaveCount(0);
  await expect(pageB.getByTestId("spotlight-chip")).toContainText("Waiting for Ana");
  await expect(pageB.getByTestId("online-priority-notice")).toContainText("Waiting for Ana");
  await expect(pageB.getByTestId("match-table")).not.toContainText("the Ana");

  const opened = await pageA.evaluate(() => {
    const sheet = document.querySelector('[data-testid="decision"]');
    const active = document.activeElement;
    return {
      inside:
        sheet !== null && active !== null && active !== document.body && sheet.contains(active),
      tag: active?.tagName ?? null,
      text: active?.textContent?.trim().slice(0, 60) ?? null,
      isBody: active === document.body,
    };
  });
  expect(opened.isBody, "focus left on body after Enter on End Turn").toBe(false);
  expect(opened.inside, `focus is ${opened.tag} "${opened.text}", not in the decision`).toBe(true);
  await testInfo.attach("decision-focused", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // From the decision focus, Confirm is reached in at most 4 Tabs (Minimize first,
  // then choosing a rune with Enter when the Tab lands on its More button).
  const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
  let stops = 0;
  let reached = false;
  for (let step = 0; step < 4; step += 1) {
    await pageA.keyboard.press("Tab");
    stops += 1;
    const focused = await pageA.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return {
        aria: active?.getAttribute("aria-label") ?? "",
        testId: active?.getAttribute("data-testid") ?? null,
        text: active?.textContent?.trim() ?? "",
      };
    });
    if ((await confirm.evaluate((element) => element === document.activeElement)) === true) {
      reached = true;
      break;
    }
    if (/^More: .* Rune$/.test(focused.aria)) {
      await pageA.keyboard.press("Enter");
    }
  }
  expect(reached, `Tab reached Confirm after ${stops} stops`).toBe(true);
  expect(stops, "Tab stops to Confirm").toBeLessThanOrEqual(4);
  await expect(confirm).toBeEnabled();
  await testInfo.attach("confirm-focused", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  await pageA.keyboard.press("Enter");
  // #1031: online decisions are a modal for the deciding seat; answering closes it.
  await expect(decision).toHaveCount(0);
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await expect(pageA.getByTestId("chain-action")).toBeFocused();

  const after = await pageA.evaluate(() => {
    const table = document.querySelector('[data-testid="match-table"]');
    const active = document.activeElement as HTMLElement | null;
    return {
      inside: table !== null && active !== null && table.contains(active),
      isBody: active === document.body,
      tag: active?.tagName ?? null,
      testId: active?.getAttribute("data-testid") ?? null,
    };
  });
  expect(after.isBody, "focus fell back to body after confirming").toBe(false);
  expect(after.inside, `focus is ${after.tag} (${after.testId}), not inside match-table`).toBe(
    true,
  );
  expect(after.testId, "focus returns to the primary action").toBe("chain-action");

  await contextA.close();
  await contextB.close();
});
