/**
 * E2E #960: alvos tocacáveis >= 44x44px no celular (360x740, 390x844 e 844x390)
 * dentro da mesa online (`[data-testid="match-table"]`) e do tabuleiro do
 * espectador (`/online/watch`), no Turn 1 e com decisão aberta, sem scroll de
 * página. Dois contextos humanos jogam Annie x Annie (seed 9) pela UI real; o
 * terceiro assiste à mesma sala.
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
const PHONE = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
} as const;
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

/** Plays the whole interactive setup over the real table; p1 wins the toss and goes first. */
async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    const settled = (page: Page) =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="battlefield-pick"]') === null &&
          document.querySelector('[data-testid="turn-order-pick"]') === null &&
          document.querySelector('[data-testid="mulligan"]') === null &&
          document.querySelector('[data-testid="ready-to-start"]') === null,
      );
    if (
      (await inPlay(pageA)) &&
      (await inPlay(pageB)) &&
      (await settled(pageA)) &&
      (await settled(pageB))
    )
      return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().tap();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go first" }).tap();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).tap();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.tap();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

/** Joga uma carta da mão tocando na tela do celular. */
async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.tap();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.tap();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.tap();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.tap();
}

interface ControlBox {
  readonly label: string;
  readonly testid?: string;
  readonly w: number;
  readonly h: number;
}

/** Mede todo controle interativo visível dentro de `rootSelector` e o scroll da página. */
async function auditTouchTargets(page: Page, rootSelector: string, label: string): Promise<number> {
  const data = await page.evaluate((selector) => {
    const root = document.querySelector(selector);
    const controls: ControlBox[] = [];
    const interactive = 'button, a[href], input, select, [role="button"]';
    if (root !== null) {
      for (const element of root.querySelectorAll<HTMLElement>(interactive)) {
        // The log body (card-name buttons) is not used by touch; every other control counts.
        if (element.closest('[data-testid="turn-log"]') !== null) continue;
        if (element.closest('[aria-hidden="true"]') !== null) continue;
        if (!element.checkVisibility()) continue;
        const style = getComputedStyle(element);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.pointerEvents === "none"
        )
          continue;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        controls.push({
          label: (element.getAttribute("aria-label") ?? element.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 60),
          testid: element.getAttribute("data-testid") ?? undefined,
          w: Math.round(rect.width * 100) / 100,
          h: Math.round(rect.height * 100) / 100,
        });
      }
    }
    const doc = document.documentElement;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docW: doc.scrollWidth,
      docH: doc.scrollHeight,
      controls,
    };
  }, rootSelector);

  expect(data.docW, `${label}: document scrollWidth`).toBeLessThanOrEqual(data.vw);
  expect(data.docH, `${label}: document scrollHeight`).toBeLessThanOrEqual(data.vh);
  for (const control of data.controls) {
    const name = `${control.label}${control.testid ? ` [${control.testid}]` : ""}`;
    expect(control.w, `${label}: ${name} width ${control.w}px < 44px`).toBeGreaterThanOrEqual(44);
    expect(control.h, `${label}: ${name} height ${control.h}px < 44px`).toBeGreaterThanOrEqual(44);
  }
  return data.controls.length;
}

test("online mobile and spectator touch targets are at least 44x44 on turn 1 and with a decision open (#960)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    ...PHONE,
    deviceScaleFactor: 2,
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    ...PHONE,
    deviceScaleFactor: 2,
  });
  const contextC: BrowserContext = await newAuthedContext(browser, {
    ...PHONE,
    deviceScaleFactor: 2,
  });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").tap();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageA, "starter:annie");

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:annie");

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").tap();
    await pageB.getByTestId("online-ready").tap();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    // Seed 9: p1 went first, so Turn 1 is p1's turn.
    await expect(pageA.getByTestId("match-header")).toHaveAttribute("data-turn", "self");
    await expect(pageA.getByTestId("match-header")).toContainText("Turn 1");

    const auditAll = async (state: string) => {
      for (const viewport of VIEWPORTS) {
        for (const page of [pageA, pageB, pageC]) {
          await page.setViewportSize(viewport);
        }
        await pageA.waitForTimeout(150);
        const label = `${state} ${viewport.width}x${viewport.height}`;
        const online = await auditTouchTargets(pageA, '[data-testid="match-table"]', `${label} p1`);
        await auditTouchTargets(pageB, '[data-testid="match-table"]', `${label} p2`);
        const spectator = await auditTouchTargets(
          pageC,
          '[data-testid="online-watch"]',
          `${label} spectator`,
        );
        expect(online, `${label}: p1 controls`).toBeGreaterThan(0);
        expect(spectator, `${label}: spectator controls`).toBeGreaterThan(0);
        await testInfo.attach(`${state}-${viewport.width}x${viewport.height}-p1`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });
        await testInfo.attach(`${state}-${viewport.width}x${viewport.height}-spectator`, {
          body: await pageC.screenshot(),
          contentType: "image/png",
        });
      }
    };

    await auditAll("turn1");

    // p1 plays Traveling Merchant and ends the turn: Annie's trigger opens a decision for p1.
    await playCardFromHand(pageA, "Traveling Merchant");
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await pageA.getByTestId("chain-action").tap();
    const decisionA = pageA.getByTestId("decision");
    await expect(decisionA).toContainText("Annie - Dark Child: ready up to 2 runes");
    await auditAll("decision");
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});
