/**
 * E2E online do #1286: na janela de resposta, Space passa depois de 500ms,
 * não passa antes disso, e M minimiza (View board) e reabre pela pílula.
 */

import { expect, test, type Browser, type Page } from "@playwright/test";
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
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 4;
const DESKTOP = { viewport: { width: 1440, height: 900 } };

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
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
  if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
}

async function startRoom(browser: Browser) {
  const contextA = await newAuthedContext(browser, DESKTOP);
  const contextB = await newAuthedContext(browser, DESKTOP);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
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
  await selectLobbyDeck(pageB, "starter:garen");
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passSetup([{ page: pageA }, { page: pageB }], { steps: 80 });
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  return { contextA, contextB, pageA, pageB };
}

async function reachResponseWindow(pageA: Page, pageB: Page): Promise<void> {
  await pageA.getByRole("button", { name: /^End Turn/ }).click();
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();
  await expect(handCard(pageB, "Confront")).toBeVisible();
  await playCardFromHand(pageB, "Confront");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();
}

const elapsedSinceOpen = (page: Page) =>
  page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="response-dialog"]');
    if (dialog === null) return Number.POSITIVE_INFINITY;
    const openedAt = Number(dialog.getAttribute("data-opened-at"));
    return Number.isFinite(openedAt) ? Date.now() - openedAt : Number.POSITIVE_INFINITY;
  });

test("online: response window Space passes after 500ms, not before, and M minimizes and reopens", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const { contextA, contextB, pageA, pageB } = await startRoom(browser);
  try {
    await reachResponseWindow(pageA, pageB);
    const dialog = pageA.getByTestId("response-dialog");
    await pageA.waitForSelector('[data-testid="response-dialog"]', { state: "visible" });
    // A Space right after the window opens must not pass the response. If the
    // window is already old on a slow machine, fold and reopen it for a fresh 500ms.
    let seqBeforeEarly = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if ((await elapsedSinceOpen(pageA)) > 250) {
        await pageA.keyboard.press("m");
        await expect(dialog).toHaveCount(0);
        await pageA.keyboard.press("m");
        await expect(dialog).toBeVisible();
        continue;
      }
      seqBeforeEarly = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
      await pageA.keyboard.press("Space");
      break;
    }
    expect(seqBeforeEarly, "pressed Space inside the first 500ms").toBeGreaterThan(0);
    await pageA.waitForTimeout(120);
    await expect(dialog, "early Space does not pass").toBeVisible();
    await expect(pageA.getByTestId("response-pass")).toHaveText(/^Pass — let Confront resolve$/);
    expect(
      Number(await pageA.getByTestId("match-table").getAttribute("data-seq")),
      "early Space does not dispatch",
    ).toBe(seqBeforeEarly);

    const pass = pageA.getByTestId("response-pass");
    await expect(pass).toHaveAttribute("aria-keyshortcuts", "Space");
    const hint = pass.locator('kbd[data-shortcut-key="main"]');
    await expect(hint).toHaveAttribute("data-key", "Space");
    await expect(hint).toBeVisible();

    await expect.poll(() => elapsedSinceOpen(pageA)).toBeGreaterThan(550);
    const seqBeforeMinimize = Number(
      await pageA.getByTestId("match-table").getAttribute("data-seq"),
    );
    await pageA.keyboard.press("m");
    await expect(dialog, "M minimizes the response window").toHaveCount(0);
    const pill = pageA.getByTestId("response-pill");
    await expect(pill).toBeVisible();
    await expect(pill).toBeFocused();
    expect(Number(await pageA.getByTestId("match-table").getAttribute("data-seq"))).toBe(
      seqBeforeMinimize,
    );

    await pageA.keyboard.press("m");
    await expect(dialog, "M reopens the response window from the pill").toBeVisible();
    await expect.poll(() => elapsedSinceOpen(pageA)).toBeGreaterThan(550);
    const seqBeforePass = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    await pageA.keyboard.press("Space");
    await expect(dialog, "Space after 500ms passes").toHaveCount(0);
    await expect(pill).toHaveCount(0);
    await expect
      .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")))
      .not.toBe(seqBeforePass);
    expect(await pageB.getByTestId("response-dialog").count()).toBe(0);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
