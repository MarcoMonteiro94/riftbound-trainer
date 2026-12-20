/**
 * E2E do modo Practice da sala online (#980): dois contextos (desktop/mobile)
 * + espectador criam uma sala Practice pelo hub, jogam uma carta da mão
 * (Traveling Merchant, seed 7, Annie × Garen), o assento oponente desfaz pelo
 * rail do celular e o outro refaz pelo desktop; os dois assentos e o
 * espectador voltam ao estado anterior (base/runas/log/seq) e refazem. Depois
 * de outro undo, o assento do celular reconecta pelo token e mantém o estado
 * atual com o Redo disponível. Frames WS não vazam cartas ocultas e a mesa não
 * rola nem quebra. Uma sala normal continua sem Undo/Redo.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
  openRoomOptions,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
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

const SEED = 7;
const PLAYED = "Traveling Merchant";

// Seed 7 opening hands derived from the fixed starters (Annie/Garen); the
// played card becomes public, the remaining hidden cards never might.
const HIDDEN_FROM_P1 = [
  "Petty Officer",
  "Noxian Drummer",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Daring Poro",
  "Crackshot Corsair",
];
const HIDDEN_FROM_P2 = ["Gust", "Sneaky Deckhand", "Tibbers", "Pouty Poro", "Mystic Poro"];

interface FrameRecorder {
  readonly frames: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [] };
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

function expectNoLeak(recorder: FrameRecorder, forbidden: readonly string[], seat: string): void {
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  for (const frame of recorder.frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    expect(record, `${seat} frame leaked config`).not.toHaveProperty("config");
    expect(record, `${seat} frame leaked deckLists`).not.toHaveProperty("deckLists");
    const snapshot = record.snapshot as Record<string, unknown> | undefined;
    if (snapshot !== undefined) {
      expect(snapshot).not.toHaveProperty("config");
      expect(snapshot).not.toHaveProperty("deckLists");
    }
  }
}

function expectSpectatorFramesClean(recorder: FrameRecorder): void {
  expect(recorder.frames.length, "spectator received WS frames").toBeGreaterThan(0);
  for (const frame of recorder.frames) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    expect(record).not.toHaveProperty("config");
    expect(record).not.toHaveProperty("deckLists");
    if (record.type === "state" || record.type === "stateSync") {
      if (record.type === "state") expect(record.legal).toEqual([]);
      const snapshot = record.snapshot as { readonly legal?: unknown } | undefined;
      if (snapshot !== undefined) expect(snapshot.legal).toEqual([]);
    }
  }
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
    scrollY: window.scrollY,
    scrollX: window.scrollX,
  }));
  expect(metrics.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
    metrics.innerWidth,
  );
  expect(metrics.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
    metrics.innerHeight,
  );
  expect(metrics.scrollX, `${label}: scrollX`).toBe(0);
  expect(metrics.scrollY, `${label}: scrollY`).toBe(0);
}

async function expectTableFits(page: Page, label: string): Promise<void> {
  await expectNoPageScroll(page, label);
  const box = await page.getByTestId("match-table").boundingBox();
  expect(box, `${label}: match-table box`).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.x, `${label}: table left`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label}: table top`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label}: table right`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height, `${label}: table bottom`).toBeLessThanOrEqual(viewport.height + 1);
}

/** Plays the whole interactive setup over the real table, both humans. */
async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) => visible(page.locator("header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        // Going second makes p1 the first player for seed 7.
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
  if (await visible(autoPay)) await autoPay.click();
}

async function dataSeq(page: Page, testId: "match-table" | "online-watch"): Promise<number> {
  return Number(await page.getByTestId(testId).getAttribute("data-seq"));
}

const shot = async (page: Page, name: string): Promise<void> => {
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
};

test("practice room enables Undo/Redo for both seats and the spectator, survives reconnect and keeps frames clean", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const desktop = { viewport: { width: 1440, height: 900 } };
  const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const contextA: BrowserContext = await newAuthedContext(browser, desktop);
  const contextB: BrowserContext = await newAuthedContext(browser, mobile);
  const contextC: BrowserContext = await newAuthedContext(browser, desktop);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);
    const framesC = recordFrames(pageC);
    let framesB2: FrameRecorder | null = null;

    // A creates a Practice room from the hub (checkbox on).
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await openRoomOptions(pageA);
    await expect(pageA.getByTestId("online-practice")).toBeVisible();
    await pageA.getByTestId("online-practice").check();
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby-mode")).toHaveAttribute("data-practice", "true");
    await expect(pageA.getByTestId("online-lobby-mode")).toContainText("Practice room");
    await expect(pageA.getByTestId("online-lobby-source")).toContainText(`Seed ${SEED}`);

    // B joins by code (mobile) and the spectator opens the watch page.
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageB.getByTestId("online-lobby-mode")).toContainText("Practice room");
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();
    await expect(pageC.getByTestId("watch-lobby-status")).toContainText("Match not started yet");

    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    // Undo/Redo controls exist for both seats in a practice room, disabled
    // until there is history after the reveal lock.
    const undoDesktop = pageA
      .getByTestId("match-header")
      .getByRole("button", { name: "Undo", exact: true });
    const redoDesktop = pageA
      .getByTestId("match-header")
      .getByRole("button", { name: "Redo", exact: true });
    const railB = pageB.getByTestId("board-rail");
    const undoMobile = railB.getByRole("button", { name: "Board undo" });
    const redoMobile = railB.getByRole("button", { name: "Board redo" });
    await expect(undoDesktop).toBeVisible();
    await expect(redoDesktop).toBeVisible();
    await expect(undoMobile).toBeVisible();
    await expect(redoMobile).toBeVisible();
    await expect(redoDesktop).toBeDisabled();
    await expect(redoMobile).toBeDisabled();

    const seqBefore = await dataSeq(pageA, "match-table");
    expect(await dataSeq(pageB, "match-table")).toBe(seqBefore);
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", String(seqBefore));
    const baseA = pageA.getByRole("region", { name: "Your Base" });
    const baseB = pageB.getByRole("region", { name: "Ana's Base" });
    const baseC = pageC.getByRole("region", { name: "Player 1's Base" });
    const runesA = pageA.getByLabel("You: Runes");
    const logA = pageA.getByTestId("turn-log");
    await expect(baseA).not.toContainText(PLAYED);
    await expect(baseB).not.toContainText(PLAYED);
    await expect(baseC).not.toContainText(PLAYED);
    const runesBefore = (await runesA.textContent()) ?? "";
    const logBefore = (await logA.textContent()) ?? "";
    await expectTableFits(pageA, "desktop before play");
    await expectTableFits(pageB, "mobile before play");
    await shot(pageA, "practice-before-play-desktop");

    // A plays Traveling Merchant: both seats and the spectator see it.
    await playCardFromHand(pageA, PLAYED);
    await expect(baseA).toContainText(PLAYED);
    await expect(baseB).toContainText(PLAYED);
    await expect(baseC).toContainText(PLAYED);
    const seqAfterPlay = await dataSeq(pageA, "match-table");
    expect(seqAfterPlay).toBeGreaterThan(seqBefore);
    await expect(pageB.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(logA).toContainText(PLAYED);
    await expect(pageB.getByTestId("turn-log")).toContainText(PLAYED);
    const runesAfter = (await runesA.textContent()) ?? "";
    const logAfter = (await logA.textContent()) ?? "";
    expect(runesAfter).not.toBe(runesBefore);
    expect(logAfter).not.toBe(logBefore);
    await expect(undoMobile).toBeEnabled();
    await expect(redoMobile).toBeDisabled();
    await expectTableFits(pageB, "mobile after play");
    await shot(pageB, "practice-after-play-mobile");

    // B (mobile rail) undoes A's play; both seats and the spectator go back.
    await undoMobile.click();
    await expect(baseA).not.toContainText(PLAYED);
    await expect(baseB).not.toContainText(PLAYED);
    await expect(baseC).not.toContainText(PLAYED);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqBefore));
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqBefore));
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", String(seqBefore));
    await expect(runesA).toHaveText(runesBefore.trim());
    await expect(logA).not.toContainText(PLAYED);
    await expect(pageB.getByTestId("turn-log")).not.toContainText(PLAYED);
    await expect(redoMobile).toBeEnabled();
    await expect(redoDesktop).toBeEnabled();
    await expectTableFits(pageA, "desktop after undo");
    await expectTableFits(pageB, "mobile after undo");
    await shot(pageA, "practice-after-undo-desktop");
    await shot(pageB, "practice-after-undo-mobile");
    await testInfo.attach("watch-after-undo", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

    // A (desktop) redoes the play; both seats and the spectator see it again.
    await redoDesktop.click();
    await expect(baseA).toContainText(PLAYED);
    await expect(baseB).toContainText(PLAYED);
    await expect(baseC).toContainText(PLAYED);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageB.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(runesA).toHaveText(runesAfter.trim());
    await expect(logA).toContainText(PLAYED);
    await expect(redoDesktop).toBeDisabled();
    await expect(undoDesktop).toBeEnabled();
    await expectTableFits(pageA, "desktop after redo");
    await expectTableFits(pageB, "mobile after redo");

    // Undo again, then reconnect the mobile seat in the middle: the resumed
    // seat keeps the undone state with Redo available and can redo it.
    await undoDesktop.click();
    await expect(baseA).not.toContainText(PLAYED);
    await expect(baseB).not.toContainText(PLAYED);
    await expect(baseC).not.toContainText(PLAYED);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqBefore));
    const sessionKey = `riftbound.online.session.${code}`;
    const storedB = await pageB.evaluate((key) => window.localStorage.getItem(key), sessionKey);
    expect(storedB).not.toBeNull();
    const tokenB = (JSON.parse(storedB!) as { token: string }).token;

    await pageB.close();
    await expect(pageA.getByTestId("presence-notice")).toBeVisible();
    const pageB2 = await contextB.newPage();
    framesB2 = recordFrames(pageB2);
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqBefore));
    await expect(pageB2.getByRole("region", { name: "Ana's Base" })).not.toContainText(PLAYED);
    const resumedToken = await pageB2.evaluate(
      (key) => window.localStorage.getItem(key),
      sessionKey,
    );
    expect((JSON.parse(resumedToken!) as { token: string }).token).toBe(tokenB);
    const redoB2 = pageB2.getByTestId("board-rail").getByRole("button", { name: "Board redo" });
    await expect(redoB2).toBeVisible();
    await expect(redoB2).toBeEnabled();
    await expect(redoB2).toBeInViewport();
    await expectTableFits(pageB2, "mobile after reconnect");

    await redoB2.click();
    await expect(baseA).toContainText(PLAYED);
    await expect(pageB2.getByRole("region", { name: "Ana's Base" })).toContainText(PLAYED);
    await expect(baseC).toContainText(PLAYED);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageA.getByTestId("turn-log")).toContainText(PLAYED);
    await expect(pageB2.getByTestId("turn-log")).toContainText(PLAYED);

    // Frames: each seat never sees the opponent's hidden cards; the spectator
    // projection carries no legal intents/config/deck lists.
    expectNoLeak(framesA, HIDDEN_FROM_P1, "p1");
    expectNoLeak(framesB, HIDDEN_FROM_P2, "p2");
    expectNoLeak(framesB2!, HIDDEN_FROM_P2, "p2-reconnected");
    expectSpectatorFramesClean(framesC);
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});

test("normal room shows no Undo/Redo controls on desktop or mobile", async ({ browser }) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await openRoomOptions(pageA);
    await expect(pageA.getByTestId("online-practice")).not.toBeChecked();
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby-mode")).toHaveAttribute("data-practice", "false");
    await expect(pageA.getByTestId("online-lobby-mode")).toContainText("Standard room");
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageA.getByTestId("undo-redo")).toHaveCount(0);
    await expect(pageA.getByRole("button", { name: "Board undo" })).toHaveCount(0);
    await expect(pageB.getByTestId("undo-redo")).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: "Board undo" })).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: "Board redo" })).toHaveCount(0);
    await expect(pageB.getByTestId("match-header")).not.toContainText("Undo");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
