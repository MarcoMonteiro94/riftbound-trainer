/**
 * E2E de concede e saída de sala (F7 I7a, `#874`): dois contextos com seed
 * fixa (7) e starters default (Annie × Garen) entram no setup; um clica
 * Concede → Concede game, ambos veem o resultado com o motivo em inglês e o
 * log redigido; Leave room volta a `/online` sem deixar token no URL/storage
 * e os frames WS de cada assento nunca carregam ids/defIds ocultos.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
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

function expectNoLeak(recorder: FrameRecorder, seat: "p1" | "p2", opponentToken: string): void {
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  const forbidden = OPPONENT_ONLY_NAMES[seat];
  for (const frame of recorder.frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
    expect(frame, `${seat} frame leaked the opponent token`).not.toContain(opponentToken);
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
    if (view === undefined) continue;
    const other = seat === "p1" ? "p2" : "p1";
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(view.cards?.[cardId]?.defId, `${seat} sees ${other} hand card def`).toBe("__hidden__");
    }
  }
}

test("one seat concedes, both see the redacted result, and Leave room returns to /online without the token", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  // A creates a room with a fixed seed; B joins by room code.
  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");

  const storedA = await pageA.evaluate(
    (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
    code,
  );
  const storedB = await pageB.evaluate(
    (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
    code,
  );
  const tokenA = (JSON.parse(storedA!) as { token: string }).token;
  const tokenB = (JSON.parse(storedB!) as { token: string }).token;
  expect(tokenA).toBeTruthy();
  expect(tokenB).toBeTruthy();
  expect(tokenA).not.toBe(tokenB);

  // Both ready with the default starters (Annie vs Garen) reach the interactive setup.
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();

  // A clicks Concede → Concede game.
  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();

  // Both see the result with the conceded wording.
  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();
  await expect(resultA).toContainText("You conceded.");
  await expect(resultA).toHaveAttribute("data-outcome", "loss");
  await expect(resultB).toContainText("Your opponent conceded.");
  await expect(resultB).toHaveAttribute("data-outcome", "win");
  // The conceded seat is at the same seq as the winner.
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  // The redacted turn log reads the concede on both seats.
  await expect(pageA.getByTestId("turn-log")).toContainText(/conceded/i);
  await expect(pageB.getByTestId("turn-log")).toContainText(/conceded/i);
  await expect(pageA.getByTestId("turn-log")).toContainText(/you conceded/i);
  await expect(pageB.getByTestId("turn-log")).toContainText(/opponent conceded/i);

  await testInfo.attach("concede-result", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });
  await testInfo.attach("concede-result-opponent", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  // Leave room returns A to /online and clears its token from the URL/storage.
  await pageA.getByTestId("online-leave").click();
  await expect(pageA).toHaveURL(/\/online$/);
  expect(pageA.url()).not.toContain(tokenA);
  expect(pageA.url()).not.toContain(code);
  const storedAfterLeave = await pageA.evaluate(
    (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
    code,
  );
  expect(storedAfterLeave).toBeNull();
  await expect(pageA.getByText(tokenA)).toHaveCount(0);

  // The opponent's result stays up while A left the room.
  await expect(pageB.getByTestId("game-result")).toContainText("Your opponent conceded.");

  // Neither seat's WS frames leaked hidden card ids/defIds, config, deck lists or tokens.
  expectNoLeak(framesA, "p1", tokenB);
  expectNoLeak(framesB, "p2", tokenA);

  await contextA.close();
  await contextB.close();
});
