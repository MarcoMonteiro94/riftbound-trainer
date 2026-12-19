/**
 * E2E online mobile (#928): no celular a mesa online não pode ficar sob o shell
 * do workspace. O mobile tab bar (64px, z-index 25) cobria a folha de decisão e
 * o botão Confirm; aqui um contexto de 390x844 joga a partir da mão (Annie ×
 * Garen, seed 7) e responde à decisão de fim de turno da Annie tocando Confirm.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { startOnlineFixture, type OnlineFixture } from "./fixture";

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

const SEED = 7;
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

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
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().tap();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).tap();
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

test("a phone in an online match answers a decision on the table, not on the tab bar", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await browser.newContext({ ...MOBILE, deviceScaleFactor: 2 });
  const contextB: BrowserContext = await browser.newContext({ ...MOBILE, deviceScaleFactor: 2 });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto(`/online?seed=${SEED}`);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").tap();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  // Fixed starters: Annie (p1) × Garen (p2), seed 7.
  await pageA.getByTestId("online-deck-select").selectOption("starter:annie");
  await pageB.getByTestId("online-deck-select").selectOption("starter:garen");
  await pageA.getByTestId("online-ready").tap();
  await pageB.getByTestId("online-ready").tap();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB);

  // The match table owns the viewport: the workspace chrome is out of the way.
  await expect(pageA.getByTestId("mobile-tab-bar")).toBeHidden();
  await expect(pageA.getByTestId("site-header")).toBeHidden();

  // p1 plays Traveling Merchant (cost 2) and ends the turn: Annie's trigger asks
  // p1 to ready up to 2 runes.
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
  );
  await pageA.getByTestId("chain-action").tap();

  const decisionA = pageA.getByTestId("decision");
  await expect(decisionA).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decisionA).toHaveAttribute("data-modal", "true");
  await testInfo.attach("decision-on-mobile", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // The bottom of the sheet (Confirm) must be hit by the player, not by the shell tab bar.
  const confirm = decisionA.getByRole("button", { name: "Confirm", exact: true });
  await expect(confirm).toBeVisible();
  const hit = await confirm.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { tag: at?.tagName ?? null, text: at?.textContent?.trim() ?? null };
  });
  expect(hit).toEqual({ tag: "BUTTON", text: "Confirm" });

  // Choose 1 rune from the list and confirm with a tap.
  await decisionA.getByRole("button", { name: "List", exact: true }).tap();
  await decisionA.getByRole("button", { name: "More: Fury Rune" }).tap();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await confirm.tap();

  // The trigger goes on the Chain with Priority for p1.
  await expect(pageA.getByTestId("online-priority-notice")).toHaveAttribute(
    "data-status",
    "priority",
  );
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");

  await contextA.close();
  await contextB.close();
});
