/**
 * E2E dos timers de ação online (F7 I6a, seção 9/14 de
 * docs/online-architecture.md): servidor fixture com `ONLINE_ACTION_TIMEOUT_MS`
 * curto, dois contextos com seed/decks fixos, um para de agir e o outro vê o
 * `data-seq` e o log avançarem sozinhos pelo timeout legal do servidor. Os
 * frames WS dos dois assentos são varridos para garantir que nenhum nome,
 * id ou defId de carta oculta vaza.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
} from "./fixture";

const ACTION_TIMEOUT_MS = 2_000;
let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: String(ACTION_TIMEOUT_MS) },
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

const SEED = 7;

// Fixed starters (p1 Annie, p2 Garen) at seed 7: these names only ever live in
// the opponent's hand/deck and must never reach the other seat's frames.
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
  readonly socketUrls: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [], socketUrls: [] };
  page.on("websocket", (socket) => {
    recorder.socketUrls.push(socket.url());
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
  const frames = recorder.frames.filter((frame) => {
    try {
      const parsed = JSON.parse(frame) as { type?: string };
      return (
        parsed.type === "welcome" ||
        parsed.type === "matchStart" ||
        parsed.type === "state" ||
        parsed.type === "room" ||
        parsed.type === "presence"
      );
    } catch {
      return false;
    }
  });
  expect(frames.length, `${seat} received online frames`).toBeGreaterThan(0);
  for (const frame of frames) {
    for (const name of OPPONENT_ONLY_NAMES[seat]) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
  }
  for (const frame of recorder.frames) {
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
    const message = record as { snapshot?: { view?: FrameView }; view?: FrameView };
    const view = message.snapshot?.view ?? message.view;
    if (!view) continue;
    const other = seat === "p1" ? "p2" : "p1";
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(view.cards?.[cardId]?.defId, `${seat} sees ${other} hand card def`).toBe("__hidden__");
    }
  }
}

test("one context stops acting and the other sees seq/log advance by the action timeout", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  expect(framesA.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);
  expect(framesB.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);

  // Both seats wait for the server clock (nobody clicks from here on): the
  // action deadline fires and the timeout intent advances the match on both.
  const seqBefore = Number(await pageB.getByTestId("match-table").getAttribute("data-seq"));
  const logBefore =
    (await pageB
      .getByTestId("turn-log")
      .textContent()
      .catch(() => "")) ?? "";
  await expect(pageB.getByTestId("player-clock").first()).toHaveText(/^\d+:\d{2}$/);
  await expect
    .poll(async () => Number(await pageB.getByTestId("match-table").getAttribute("data-seq")), {
      timeout: ACTION_TIMEOUT_MS * 6,
      intervals: [100, 200, 250],
    })
    .toBeGreaterThan(seqBefore);
  await expect(pageB.getByTestId("turn-log")).toBeVisible();
  await expect
    .poll(
      async () =>
        (await pageB
          .getByTestId("turn-log")
          .textContent()
          .catch(() => "")) ?? "",
      { timeout: ACTION_TIMEOUT_MS * 6, intervals: [100, 200, 250] },
    )
    .not.toBe(logBefore);
  await expect
    .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")), {
      timeout: ACTION_TIMEOUT_MS * 6,
      intervals: [100, 200, 250],
    })
    .toBeGreaterThan(seqBefore);

  await testInfo.attach("timeout-advanced", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  expectNoLeak(framesA, "p1");
  expectNoLeak(framesB, "p2");

  await contextA.close();
  await contextB.close();
});
