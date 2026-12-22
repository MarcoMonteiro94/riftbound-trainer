/**
 * E2E online do bug report (#1210): dois contextos reais (desktop 1440 como
 * admin/p1 e mobile 390 como p2), sala privada semeada com seed 7 e decks
 * fixos, carta jogada da mão. O botão "Report a bug" existe nos dois layouts;
 * o snapshot online inclui room code/seed/turno/fase/log redigido e nunca
 * vaza as cartas ocultas da mão do oponente; o admin vê tudo no detalhe.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { AUTH_STATE_PATH } from "../support/auth-state";
import { openMenu } from "../helpers";
import {
  newAuthedContext,
  openPrivateRoom,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

const DB_URL = process.env.DATABASE_URL;
test.skip(DB_URL === undefined, "online feedback E2E needs DATABASE_URL (local/CI Postgres).");

let fixture: OnlineFixture | null = null;
let sql: postgres.Sql | null = null;
const createdTitles: string[] = [];

test.beforeAll(async () => {
  if (DB_URL === undefined) return;
  fixture = await startOnlineFixture();
  sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
});

test.afterEach(async () => {
  if (sql !== null && createdTitles.length > 0) {
    await sql`delete from feedback where title = any(${createdTitles})`;
    createdTitles.length = 0;
  }
});

test.afterAll(async () => {
  await sql?.end();
  await fixture?.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;
const PLAYED = "Traveling Merchant";

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const inPlay = (page: Page) => visible(page.locator("header").getByText(/^Turn \d/));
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

async function handCardNames(page: Page): Promise<string[]> {
  const labels = await page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select / })
    .evaluateAll((elements) => elements.map((el) => el.getAttribute("aria-label") ?? ""));
  return labels
    .map(
      (label) =>
        label
          .replace(/^Select /, "")
          .split(",")[0]
          ?.trim() ?? "",
    )
    .filter((name) => name !== "");
}

test("online bug report includes the redacted snapshot/log on desktop and works on mobile", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  if (fixture === null || sql === null) throw new Error("fixture was not started");
  const title = `Online bug ${randomUUID().slice(0, 8)}`;
  createdTitles.push(title);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    storageState: AUTH_STATE_PATH,
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
  });
  for (const context of [contextA, contextB]) {
    await context.addInitScript((wsUrl: string) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
  }
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, "starter:annie");
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);
    await expect(
      pageA
        .locator("header")
        .getByText(/^Turn 1/)
        .first(),
    ).toBeVisible();

    const hiddenOpponentHand = await handCardNames(pageB);
    expect(hiddenOpponentHand.length).toBeGreaterThan(0);
    await playCardFromHand(pageA, PLAYED);
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(PLAYED);
    await expect(pageA.getByTestId("turn-log")).toContainText(PLAYED);

    // Desktop: the report button lives in the side panel and captures the moment.
    const desktopTrigger = pageA.getByRole("button", { name: "Report a bug" });
    await expect(desktopTrigger).toBeVisible();
    const desktopBox = (await desktopTrigger.boundingBox())!;
    expect(desktopBox.height).toBeGreaterThanOrEqual(44);
    await desktopTrigger.click();
    const dialogA = pageA.getByTestId("feedback-dialog");
    await expect(dialogA).toBeVisible();
    await expect(pageA.getByTestId("feedback-type-bug")).toHaveAttribute("aria-pressed", "true");
    const previewA = pageA.getByTestId("bug-context-preview");
    await expect(previewA).toContainText(`Room ${code}`);
    await expect(previewA).toContainText(`Seed ${SEED}`);
    await expect(previewA).toContainText("Turn 1 · Main phase");
    await pageA.getByTestId("feedback-title").fill(title);
    await pageA
      .getByTestId("feedback-description")
      .fill("The played unit did not trigger the expected message.");
    await pageA.getByTestId("feedback-submit").click();
    await expect(pageA.getByTestId("feedback-sent")).toBeVisible();
    await pageA.getByTestId("feedback-sent-close").click();
    await expect(dialogA).toHaveCount(0);

    const rows = await sql<{ id: string; context: Record<string, unknown> | null }[]>`
      select id, context from feedback where title = ${title}`;
    expect(rows).toHaveLength(1);
    const saved = rows[0]!;
    const raw = JSON.stringify(saved.context);
    expect(saved.context).toMatchObject({
      version: 1,
      screen: "online",
      roomCode: code,
      seed: SEED,
      turn: 1,
      phase: "Main",
      activePlayer: "you",
      mode: "Online Casual",
      score: { you: 0, opponent: 0, victoryScore: 8 },
    });
    expect(String(saved.context?.log)).toContain("Turn 1");
    expect(String(saved.context?.log)).toContain(PLAYED);
    for (const hidden of hiddenOpponentHand) {
      expect(raw, `online context leaked hidden opponent card ${hidden}`).not.toContain(hidden);
      expect(String(saved.context?.log)).not.toContain(hidden);
    }

    // Mobile 390: the same button lives in the header menu and opens the dialog.
    await openMenu(pageB);
    const mobileTrigger = pageB.getByRole("button", { name: "Report a bug" });
    await expect(mobileTrigger).toBeVisible();
    const mobileBox = (await mobileTrigger.boundingBox())!;
    expect(mobileBox.height).toBeGreaterThanOrEqual(44);
    expect(mobileBox.x).toBeGreaterThanOrEqual(0);
    expect(mobileBox.x + mobileBox.width).toBeLessThanOrEqual(391);
    await mobileTrigger.click();
    const dialogB = pageB.getByTestId("feedback-dialog");
    await expect(dialogB).toBeVisible();
    await expect(pageB.getByTestId("bug-context-preview")).toContainText(`Room ${code}`);
    const dialogBox = (await dialogB.boundingBox())!;
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(391);
    expect(
      await pageB.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await pageB.getByTestId("feedback-cancel").click();
    await expect(dialogB).toHaveCount(0);

    // The admin detail shows the redacted snapshot and log.
    await pageA.goto(`/feedback/${saved.id}`);
    await expect(pageA.getByTestId("feedback-detail-title")).toHaveText(title);
    await expect(pageA.getByTestId("feedback-context-room-code")).toHaveText(code);
    await expect(pageA.getByTestId("feedback-context-seed")).toHaveText(String(SEED));
    await expect(pageA.getByTestId("feedback-context-log")).toContainText(PLAYED);
    const detailText = await pageA.getByTestId("feedback-detail").innerText();
    for (const hidden of hiddenOpponentHand) {
      expect(detailText).not.toContain(hidden);
    }
    await testInfo.attach("online-bug-report-detail", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("desktop setup: visible Report a bug button is clickable and captures the setup snapshot (#1246)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  if (fixture === null || sql === null) throw new Error("fixture was not started");
  const title = `Setup bug ${randomUUID().slice(0, 8)}`;
  createdTitles.push(title);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    storageState: AUTH_STATE_PATH,
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  for (const context of [contextA, contextB]) {
    await context.addInitScript((wsUrl: string) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
  }
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, "starter:annie");
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();

    const hit = await pageA.evaluate(() => {
      const button = document.querySelector<HTMLElement>(
        '[data-testid="bug-report-panel-button"]',
      )!;
      const rect = button.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const top = document.elementFromPoint(cx, cy);
      const stack = document
        .elementsFromPoint(cx, cy)
        .slice(0, 6)
        .map((el) => {
          const h = el as HTMLElement;
          return `${h.tagName.toLowerCase()}${h.getAttribute("data-testid") ? `[${h.getAttribute("data-testid")}]` : ""}.${String(h.className).slice(0, 40)}`;
        });
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        inViewport:
          rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        centerHitsButton: top === button || button.contains(top),
        stack,
      };
    });
    expect(hit.width, "Report a bug width").toBeGreaterThanOrEqual(44);
    expect(hit.height, "Report a bug height").toBeGreaterThanOrEqual(44);
    expect(hit.inViewport, "Report a bug in viewport").toBe(true);
    expect(hit.centerHitsButton, `Report a bug center covered: ${hit.stack.join(" > ")}`).toBe(
      true,
    );

    await pageA.getByTestId("bug-report-panel-button").click();
    const dialog = pageA.getByTestId("feedback-dialog");
    await expect(dialog).toBeVisible();
    const preview = pageA.getByTestId("bug-context-preview");
    await expect(preview).toContainText(`Room ${code}`);
    await expect(preview).toContainText(`Seed ${SEED}`);
    await expect(preview).toContainText("Turn 0 · Battlefield phase");
    await expect(preview).toContainText("Online screen");
    await testInfo.attach("setup-bug-report-dialog", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    await pageA.getByTestId("feedback-title").fill(title);
    await pageA.getByTestId("feedback-description").fill("Reported during interactive setup.");
    await pageA.getByTestId("feedback-submit").click();
    await expect(pageA.getByTestId("feedback-sent")).toBeVisible();
    const rows = await sql<{ context: Record<string, unknown> | null }[]>`
      select context from feedback where title = ${title}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.context).toMatchObject({
      version: 1,
      screen: "online",
      roomCode: code,
      seed: SEED,
      turn: 0,
      phase: "Battlefield",
      activePlayer: "you",
      status: "setup",
      mode: "Online Casual",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
