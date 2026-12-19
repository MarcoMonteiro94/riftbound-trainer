/**
 * E2E de desconexão, graça e reconexão (F7 I6b): dois contextos com deck/seed
 * fixos, queda do assento p2 com banner de presença, resume por token dentro da
 * carência retomando o mesmo seq/estado e continuando a partida; carência curta
 * gera o resultado `concede` do ausente; frames WS de cada assento sem ids ou
 * defIds ocultos.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { startOnlineFixture } from "./fixture";

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;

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
): Promise<{
  contextA: BrowserContext;
  contextB: BrowserContext;
  pageA: Page;
  pageB: Page;
  framesA: FrameRecorder;
  framesB: FrameRecorder;
  code: string;
}> {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${seed}`);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageA.getByTestId("online-deck-select").selectOption("starter:annie");

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await pageB.getByTestId("online-deck-select").selectOption("starter:garen");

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
    const storedB = await pageB.evaluate((key) => window.sessionStorage.getItem(key), sessionKey);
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
    await pageB2.addInitScript(
      ({ key, value }) => {
        window.sessionStorage.setItem(key, value);
      },
      { key: sessionKey, value: storedB! },
    );
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
    await expect(pageB2.getByTestId("battlefield-pick")).toBeVisible();
    const resumedToken = await pageB2.evaluate(
      (key) => window.sessionStorage.getItem(key),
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
