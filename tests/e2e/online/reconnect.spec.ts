/**
 * E2E de desconexão, graça e reconexão (F7 I6b): dois contextos com deck/seed
 * fixos, queda do assento p2 com banner de presença, resume por token dentro da
 * carência retomando o mesmo seq/estado e continuando a partida; carência curta
 * gera o resultado `concede` do ausente; frames WS de cada assento sem ids ou
 * defIds ocultos.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { newAuthedContext, startOnlineFixture, openPrivateRoom, selectLobbyDeck } from "./fixture";

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;

const VIEWPORTS: ReadonlyArray<{ readonly name: string; readonly options: BrowserContextOptions }> =
  [
    { name: "desktop", options: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ];

const OPPONENT_ONLY_NAMES: Readonly<Record<"p1" | "p2", readonly string[]>> = {
  p1: [
    "Daring Poro",
    "Crackshot Corsair",
    "First Mate",
    "Faithful Manufactor",
    "Noxian Drummer",
    "Vanguard Sergeant",
    "Dune Drake",
    "Petty Officer",
    "Vanguard Attendant",
    "Confront",
    "Back to Back",
    "Decisive Strike",
    "Recruit the Vanguard",
    "Garen - Rugged",
  ],
  p2: [
    "Pouty Poro",
    "Mystic Poro",
    "Traveling Merchant",
    "Sneaky Deckhand",
    "Maddened Marauder",
    "Sai Scout",
    "Tibbers",
    "Gust",
    "Incinerate",
    "Flash",
    "Morbid Return",
    "Disintegrate",
    "Firestorm",
    "Annie - Stubborn",
  ],
};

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

interface FrameView {
  readonly cards?: Record<string, { defId?: string }>;
  readonly players?: Record<string, { hand?: string[] }>;
}

function expectNoLeak(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  const forbidden = OPPONENT_ONLY_NAMES[seat];
  const other = seat === "p1" ? "p2" : "p1";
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
    const snapshot = record.snapshot as { view?: FrameView } | undefined;
    const view = snapshot?.view ?? (record.view as FrameView | undefined);
    if (view === undefined) continue;
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(cardId, `${seat} saw a hidden ${other} hand id`).not.toMatch(/^c\d+$/);
      expect(view.cards?.[cardId]?.defId, `${seat} saw a hidden ${other} defId`).toBe("__hidden__");
    }
  }
}

async function startSetupMatch(
  browser: Browser,
  seed = SEED,
  contextOptions: BrowserContextOptions = {},
): Promise<{
  contextA: BrowserContext;
  contextB: BrowserContext;
  pageA: Page;
  pageB: Page;
  framesA: FrameRecorder;
  framesB: FrameRecorder;
  code: string;
}> {
  const contextA = await newAuthedContext(browser, contextOptions);
  const contextB = await newAuthedContext(browser, contextOptions);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${seed}`);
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
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  return { contextA, contextB, pageA, pageB, framesA, framesB, code };
}

test("reconnect: a seat resumes by token inside the grace with the same seq/state and continues", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await startOnlineFixture({
    env: { ONLINE_DISCONNECT_GRACE_MS: "30000", ONLINE_ACTION_TIMEOUT_MS: "300000" },
  });
  let contextA: BrowserContext | null = null;
  let contextB: BrowserContext | null = null;
  try {
    const started = await startSetupMatch(browser);
    contextA = started.contextA;
    contextB = started.contextB;
    const { pageA, pageB, framesA, framesB, code } = started;

    // A picks a battlefield (seq 1); both tables see the same snapshot.
    await pageA.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

    const sessionKey = `riftbound.online.session.${code}`;
    const storedB = await pageB.evaluate((key) => window.localStorage.getItem(key), sessionKey);
    expect(storedB).not.toBeNull();
    const tokenB = (JSON.parse(storedB!) as { token: string }).token;

    // B closes its page: A sees the presence banner and the match is not conceded yet.
    await pageB.close();
    const banner = pageA.getByTestId("presence-notice");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/disconnected/i);
    await expect(banner).toContainText(/waiting/i);
    await expect(pageA.getByTestId("game-result")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
    await testInfo.attach("presence-banner", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    // B reopens the room in a fresh page and resumes by the stored token.
    const pageB2 = await contextB.newPage();
    const framesB2 = recordFrames(pageB2);
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
    await expect(pageB2.getByTestId("battlefield-pick")).toBeVisible();
    const resumedToken = await pageB2.evaluate(
      (key) => window.localStorage.getItem(key),
      sessionKey,
    );
    expect((JSON.parse(resumedToken!) as { token: string }).token).toBe(tokenB);
    // The banner goes away once the seat is back.
    await expect(pageA.getByTestId("presence-notice")).toHaveCount(0);

    // The resumed seat keeps playing: its battlefield pick advances both tables.
    await pageB2
      .getByTestId("battlefield-pick")
      .locator("[data-battlefield-index]")
      .first()
      .click();
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
    await testInfo.attach("resumed-table", {
      body: await pageB2.screenshot(),
      contentType: "image/png",
    });

    expectNoLeak(framesA, "p1");
    expectNoLeak(framesB, "p2");
    expectNoLeak(framesB2, "p2");
  } finally {
    await contextA?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
    await fixture.stop();
  }
});

test("reconnect: a short grace concedes the absent seat and shows the result", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await startOnlineFixture({
    env: { ONLINE_DISCONNECT_GRACE_MS: "800", ONLINE_ACTION_TIMEOUT_MS: "300000" },
  });
  let contextA: BrowserContext | null = null;
  let contextB: BrowserContext | null = null;
  try {
    const started = await startSetupMatch(browser);
    contextA = started.contextA;
    contextB = started.contextB;
    const { pageA, pageB, framesA, framesB } = started;

    await pageB.close();
    await expect(pageA.getByTestId("presence-notice")).toBeVisible();
    const result = pageA.getByTestId("game-result");
    await expect(result).toBeVisible({ timeout: 10_000 });
    await expect(result).toContainText("You win");
    await expect(result).toContainText("Your opponent conceded.");
    await expect(result).toHaveAttribute("data-outcome", "win");
    await testInfo.attach("grace-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    expectNoLeak(framesA, "p1");
    expectNoLeak(framesB, "p2");
  } finally {
    await contextA?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
    await fixture.stop();
  }
});

for (const { name, options } of VIEWPORTS) {
  test(`reconnect: closing the tab keeps the seat token and a new tab resumes the same seat (${name})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const fixture = await startOnlineFixture();
    let contextA: BrowserContext | null = null;
    let contextB: BrowserContext | null = null;
    try {
      const started = await startSetupMatch(browser, SEED, options);
      contextA = started.contextA;
      contextB = started.contextB;
      const { pageA, pageB, framesB, code } = started;
      const sessionKey = `riftbound.online.session.${code}`;

      const storedABefore = await pageA.evaluate(
        (key) => window.localStorage.getItem(key),
        sessionKey,
      );
      expect(storedABefore).not.toBeNull();
      const tokenA = (JSON.parse(storedABefore!) as { token: string }).token;
      expect(pageA.url()).not.toContain(tokenA);

      // A picks a battlefield (seq 1); both tables see setup.
      await pageA
        .getByTestId("battlefield-pick")
        .locator("[data-battlefield-index]")
        .first()
        .click();
      await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

      // A closes the tab: B sees the presence banner; the token stays in localStorage.
      await pageA.close();
      await expect(pageB.getByTestId("presence-notice")).toBeVisible();
      await expect(pageB.getByTestId("presence-notice")).toContainText(/disconnected/i);

      // A reopens the same link in a new tab of the same context without any injection.
      const pageA2 = await contextA.newPage();
      const framesA2 = recordFrames(pageA2);
      await pageA2.goto(`/online/room/${code}`);
      await expect(pageA2.getByTestId("match-table")).toBeVisible();
      await expect(pageA2.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
      await expect(pageA2.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
      expect(pageA2.url()).not.toContain(tokenA);
      expect(pageA2.url()).not.toContain(sessionKey);
      const storedAAfter = await pageA2.evaluate(
        (key) => window.localStorage.getItem(key),
        sessionKey,
      );
      expect(storedAAfter).toBe(storedABefore);
      await expect(pageB.getByTestId("presence-notice")).toHaveCount(0);
      await testInfo.attach(`resumed-p1-${name}`, {
        body: await pageA2.screenshot(),
        contentType: "image/png",
      });

      // The resumed seat continues the match: B's pick advances both tables to seq 2.
      await pageB
        .getByTestId("battlefield-pick")
        .locator("[data-battlefield-index]")
        .first()
        .click();
      await expect(pageA2.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "2");

      // Same for the guest seat: B closes and a new tab in its context resumes p2.
      const storedB = await pageB.evaluate((key) => window.localStorage.getItem(key), sessionKey);
      expect(storedB).not.toBeNull();
      const tokenB = (JSON.parse(storedB!) as { token: string }).token;
      expect(pageB.url()).not.toContain(tokenB);
      await pageB.close();
      await expect(pageA2.getByTestId("presence-notice")).toBeVisible();
      await expect(pageA2.getByTestId("presence-notice")).toContainText(/disconnected/i);

      const pageB2 = await contextB.newPage();
      const framesB2 = recordFrames(pageB2);
      await pageB2.goto(`/online/room/${code}`);
      await expect(pageB2.getByTestId("match-table")).toBeVisible();
      await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
      await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
      expect(pageB2.url()).not.toContain(tokenB);
      expect(await pageB2.evaluate((key) => window.localStorage.getItem(key), sessionKey)).toBe(
        storedB,
      );
      await expect(pageA2.getByTestId("presence-notice")).toHaveCount(0);
      await testInfo.attach(`resumed-p2-${name}`, {
        body: await pageB2.screenshot(),
        contentType: "image/png",
      });

      expectNoLeak(framesA2, "p1");
      expectNoLeak(framesB, "p2");
      expectNoLeak(framesB2, "p2");
    } finally {
      await contextA?.close().catch(() => undefined);
      await contextB?.close().catch(() => undefined);
      await fixture.stop();
    }
  });
}
