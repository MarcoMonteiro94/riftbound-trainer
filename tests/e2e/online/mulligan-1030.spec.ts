/**
 * #1030: mulligan simultâneo online. Dois contextos reais (desktop e mobile)
 * entram na fase de mulligan e veem os DOIS prompts ao mesmo tempo; p1 escolhe
 * e trava sem esperar p2, p2 continua com o próprio prompt (a escolha de p1
 * não vaza por frame nem por UI) e só depois de p2 travar as trocas resolvem
 * juntas. O espectador mostra os dois pendentes sem revelar escolhas.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  openPrivateRoom,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({ env: { ONLINE_ACTION_TIMEOUT_MS: "300000" } });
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
const visible = (locator: Locator) => locator.isVisible().catch(() => false);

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

const openingCards = (page: Page) =>
  page
    .getByTestId("mulligan")
    .getByRole("list", { name: "Opening hand" })
    .locator("button[data-card-id]");

async function openingIds(page: Page): Promise<string[]> {
  return openingCards(page).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("data-card-id")!),
  );
}

async function reachMulligan(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const bothReady =
      (await visible(pageA.getByTestId("mulligan"))) &&
      (await visible(pageB.getByTestId("mulligan")));
    if (bothReady) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Setup did not reach the simultaneous mulligan");
}

async function createAndJoin(
  browser: Browser,
  viewport: { width: number; height: number },
  mobile = false,
): Promise<{
  readonly contextA: BrowserContext;
  readonly contextB: BrowserContext;
  readonly pageA: Page;
  readonly pageB: Page;
  readonly framesA: FrameRecorder;
  readonly framesB: FrameRecorder;
  readonly code: string;
}> {
  const options = mobile ? { viewport, isMobile: true, hasTouch: true } : { viewport };
  const contextA = await browser.newContext(options);
  const contextB = await browser.newContext(options);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pageA.addInitScript((url) => {
    (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ = url;
  }, fixture.wsUrl);
  await pageB.addInitScript((url) => {
    (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ = url;
  }, fixture.wsUrl);
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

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
  return { contextA, contextB, pageA, pageB, framesA, framesB, code };
}

function p2MulliganEntries(frames: FrameRecorder): Record<string, unknown>[] {
  return frames.frames.flatMap((frame) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      return [];
    }
    if (typeof parsed !== "object" || parsed === null) return [];
    const record = parsed as Record<string, unknown>;
    if (record.type !== "state") return [];
    const view = record.view as { turn?: { phase?: string; mulliganPending?: unknown } };
    if (view.turn?.phase !== "mulligan") return [];
    return [record];
  });
}

test("two desktop players see both prompts at once, lock in without waiting, and hide the choice until both are done", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { contextA, contextB, pageA, pageB, framesB, code } = await createAndJoin(browser, {
    width: 1440,
    height: 900,
  });
  const contextC = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageC = await contextC.newPage();
  await pageC.addInitScript((url) => {
    (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ = url;
  }, fixture.wsUrl);
  try {
    await reachMulligan(pageA, pageB);
    // Both prompts are on screen at the same time, before either player chose.
    await expect(
      pageA.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await expect(
      pageB.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await testInfo.attach("mulligan-desktop-p1-prompt", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("mulligan-desktop-p2-prompt", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    // A spectator opens the live table during the mulligan and sees both pending.
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("watch-status")).toHaveText(
      "Mulligan · Player 1 choosing · Player 2 choosing",
    );

    // p1 selects 2 cards and locks in immediately; p2 does not need to have chosen.
    const opening = await openingIds(pageA);
    expect(opening).toHaveLength(4);
    await openingCards(pageA).nth(0).click();
    await openingCards(pageA).nth(1).click();
    await pageA.getByRole("button", { name: "Confirm mulligan" }).click();
    await expect(pageA.getByTestId("remote-mulligan")).toContainText(
      /Your mulligan is locked in\. Waiting for .+ to choose their mulligan…/,
    );
    await expect(pageA.getByTestId("mulligan")).toHaveCount(0);
    await expect(
      pageB.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await expect(pageB.getByRole("button", { name: "Keep hand" })).toBeEnabled();
    await expect(pageC.getByTestId("watch-status")).toHaveText(
      "Mulligan · Player 1 locked in · Player 2 choosing",
    );
    // The hidden choice did not leak: p2's frames carry only the public pending flag.
    const p2LockedEntries = p2MulliganEntries(framesB).filter((record) => {
      const view = record.view as { turn: { mulliganPending: { p1: boolean; p2: boolean } } };
      return view.turn.mulliganPending.p1 === false;
    });
    expect(p2LockedEntries.length).toBeGreaterThan(0);
    for (const record of p2LockedEntries) {
      expect(JSON.stringify(record)).not.toContain("hiddenMulligan");
      const entry = record.entry as {
        intent: { type: string; seat: string };
        events: { kind: string }[];
      };
      expect(entry.intent).toMatchObject({ type: "mulligan", seat: "p1" });
      expect(entry.events.every((event) => event.kind === "mulliganChosen")).toBe(true);
    }
    await testInfo.attach("mulligan-desktop-p1-locked-waiting", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    // Only when p2 also chooses do both swaps resolve together.
    const p2Opening = await openingIds(pageB);
    await pageB.getByRole("button", { name: "Keep hand" }).click();
    await expect(pageA.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageB.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageC.getByTestId("watch-status")).toHaveText("Ready to start");
    const p1Kept = pageA
      .getByTestId("ready-to-start")
      .getByRole("list", { name: "Your hand", exact: true })
      .locator("[data-card-id]");
    await expect(p1Kept).toHaveCount(4);
    const readyIds = await p1Kept.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-card-id")!),
    );
    for (const id of opening.slice(2)) expect(readyIds).toContain(id);
    for (const id of opening.slice(0, 2)) expect(readyIds).not.toContain(id);
    const p2Ready = pageB
      .getByTestId("ready-to-start")
      .getByRole("list", { name: "Your hand", exact: true })
      .locator("[data-card-id]");
    await expect(p2Ready).toHaveCount(4);
    expect(
      await p2Ready.evaluateAll((items) => items.map((i) => i.getAttribute("data-card-id"))),
    ).toEqual(p2Opening);

    // The First Player starts turn 1 on both tables (unchanged by the mulligan).
    for (const page of [pageA, pageB]) {
      const start = page.getByRole("button", { name: "Start game" });
      if (await visible(start)) {
        await start.click();
        break;
      }
    }
    await expect(pageA.locator("header").getByText(/^Turn 1/)).toBeVisible();
    await expect(pageB.locator("header").getByText(/^Turn 1/)).toBeVisible();
  } finally {
    await contextC.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});

test("two mobile players see both mulligan prompts at 390x844 and both choices resolve", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { contextA, contextB, pageA, pageB } = await createAndJoin(
    browser,
    { width: 390, height: 844 },
    true,
  );
  try {
    await reachMulligan(pageA, pageB);
    await expect(
      pageA.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await expect(
      pageB.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    const overflow = (page: Page) =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow(pageA)).toBeLessThanOrEqual(0);
    expect(await overflow(pageB)).toBeLessThanOrEqual(0);
    await testInfo.attach("mulligan-mobile-p1-prompt", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("mulligan-mobile-p2-prompt", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    await pageB.getByRole("button", { name: "Keep hand" }).tap();
    await expect(pageB.getByTestId("remote-mulligan")).toContainText("Your mulligan is locked in.");
    await expect(
      pageA.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await pageA.getByRole("button", { name: "Keep hand" }).tap();
    await expect(pageA.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageB.getByTestId("ready-to-start")).toBeVisible();
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});
