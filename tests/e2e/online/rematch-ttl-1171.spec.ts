/**
 * E2E #1171: a finished room keeps its active TTL while both seats stay
 * connected on the result screen. With a short injectable finished TTL and
 * sweep interval, both players wait past the old ~30 s window, vote Rematch
 * and land in the setup of a new match with a fresh seed. Covers the standard
 * room and a Practice room; WS frames must never carry `not_allowed`.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  openRoomOptions,
} from "./fixture";

let fixture: OnlineFixture;

const FINISHED_TTL_MS = 1_500;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: {
      ONLINE_FINISHED_ROOM_TTL_MS: String(FINISHED_TTL_MS),
      ONLINE_SWEEP_INTERVAL_MS: "200",
    },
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

async function pointToFixture(page: Page): Promise<void> {
  await page.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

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

interface MatchStartFrame {
  readonly type: "matchStart";
  readonly snapshot: {
    readonly matchId: string;
    readonly seq: number;
    readonly view: { readonly status: { readonly kind: string } };
  };
}

interface RoomFrame {
  readonly type: "room";
  readonly room: {
    readonly status: string;
    readonly seed?: number;
    readonly practice: boolean;
    readonly matchId: string | null;
  };
}

function parsedFrames(recorder: FrameRecorder): unknown[] {
  const parsed: unknown[] = [];
  for (const frame of recorder.frames) {
    try {
      const value: unknown = JSON.parse(frame);
      if (typeof value === "object" && value !== null) parsed.push(value);
    } catch {
      // ignore non-JSON frames
    }
  }
  return parsed;
}

const frameType = (frame: unknown): unknown =>
  typeof frame === "object" && frame !== null ? (frame as { type?: unknown }).type : undefined;

const matchStartsOf = (recorder: FrameRecorder): MatchStartFrame[] =>
  parsedFrames(recorder).filter(
    (frame): frame is MatchStartFrame => frameType(frame) === "matchStart",
  );

const roomsOf = (recorder: FrameRecorder): RoomFrame[] =>
  parsedFrames(recorder).filter((frame): frame is RoomFrame => frameType(frame) === "room");

const notAllowedErrorsOf = (recorder: FrameRecorder): unknown[] =>
  parsedFrames(recorder).filter(
    (frame) => frameType(frame) === "error" && (frame as { code?: unknown }).code === "not_allowed",
  );

async function seedShown(page: Page): Promise<number> {
  const text = (await page.getByTestId("match-source").textContent()) ?? "";
  const match = /Seed (\d+)/.exec(text);
  if (match === null) throw new Error(`match-source has no seed: ${text}`);
  return Number(match[1]);
}

interface TwoSeatFlow {
  readonly contextA: BrowserContext;
  readonly contextB: BrowserContext;
  readonly pageA: Page;
  readonly pageB: Page;
  readonly framesA: FrameRecorder;
  readonly framesB: FrameRecorder;
}

async function openRoom(
  browser: Parameters<typeof newAuthedContext>[0],
  options: { readonly practice: boolean },
): Promise<TwoSeatFlow> {
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pointToFixture(pageA);
  await pointToFixture(pageB);
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  if (options.practice) {
    await openRoomOptions(pageA);
    await pageA.getByTestId("online-practice").check();
  }
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect.poll(() => seedShown(pageA)).toBe(SEED);
  await expect.poll(() => seedShown(pageB)).toBe(SEED);

  // A concedes; both see the result at the same instant.
  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  await expect(pageA.getByTestId("game-result")).toBeVisible();
  await expect(pageB.getByTestId("game-result")).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  return { contextA, contextB, pageA, pageB, framesA, framesB };
}

test("both seats rematch after waiting past the finished TTL", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const flow = await openRoom(browser, { practice: false });
  const { contextA, contextB, pageA, pageB, framesA, framesB } = flow;
  const firstMatchId = matchStartsOf(framesA)[0]!.snapshot.matchId;

  // Stay idle on the result beyond the short finished TTL (and several sweeps).
  await pageA.waitForTimeout(FINISHED_TTL_MS + 1_500);
  await expect(pageA.getByTestId("game-result")).toBeVisible();
  await expect(pageB.getByTestId("game-result")).toBeVisible();
  await expect(pageA.getByTestId("watch-link-result")).toBeVisible();

  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  const rematchA = resultA.getByTestId("online-rematch");
  const rematchB = resultB.getByTestId("online-rematch");
  await expect(rematchA).toBeEnabled();
  await expect(rematchA).toHaveText("Rematch");
  await expect(rematchB).toBeEnabled();
  await expect(rematchB).toHaveText("Rematch");

  await testInfo.attach("after-ttl-result-a", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });
  await testInfo.attach("after-ttl-result-b", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  await rematchA.click();
  await expect(rematchA).toBeDisabled();
  await expect(rematchA).toHaveText("Waiting for Opponent…");
  await expect(resultB.getByTestId("online-rematch-hint")).toHaveText("Opponent wants a rematch.");
  await rematchB.click();

  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageA.getByTestId("game-result")).toHaveCount(0);
  await expect(pageB.getByTestId("game-result")).toHaveCount(0);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect.poll(() => matchStartsOf(framesA).length).toBe(2);
  await expect.poll(() => matchStartsOf(framesB).length).toBe(2);
  expect(matchStartsOf(framesA)[1]!.snapshot.matchId).not.toBe(firstMatchId);
  expect(matchStartsOf(framesB)[1]!.snapshot.matchId).toBe(
    matchStartsOf(framesA)[1]!.snapshot.matchId,
  );
  const newSeedA = await seedShown(pageA);
  const newSeedB = await seedShown(pageB);
  expect(newSeedA).toBe(newSeedB);
  expect(newSeedA).not.toBe(SEED);
  expect(notAllowedErrorsOf(framesA)).toEqual([]);
  expect(notAllowedErrorsOf(framesB)).toEqual([]);

  await testInfo.attach("after-rematch-setup-a", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });
  await testInfo.attach("after-rematch-setup-b", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  await contextA.close();
  await contextB.close();
});

test("both seats rematch a Practice room after waiting past the finished TTL", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const flow = await openRoom(browser, { practice: true });
  const { contextA, contextB, pageA, pageB, framesA, framesB } = flow;

  await pageA.waitForTimeout(FINISHED_TTL_MS + 1_500);
  await expect(pageA.getByTestId("game-result")).toBeVisible();
  await expect(pageB.getByTestId("game-result")).toBeVisible();
  const rematchA = pageA.getByTestId("game-result").getByTestId("online-rematch");
  const rematchB = pageB.getByTestId("game-result").getByTestId("online-rematch");
  await expect(rematchA).toBeEnabled();
  await expect(rematchB).toBeEnabled();
  await rematchA.click();
  await rematchB.click();

  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect.poll(() => matchStartsOf(framesA).length).toBe(2);
  expect(await seedShown(pageA)).not.toBe(SEED);
  const newRoom = roomsOf(framesA)
    .map((frame) => frame.room)
    .find((room) => room.matchId === matchStartsOf(framesA)[1]!.snapshot.matchId);
  expect(newRoom?.practice).toBe(true);
  expect(newRoom?.seed).not.toBe(SEED);
  expect(notAllowedErrorsOf(framesA)).toEqual([]);
  expect(notAllowedErrorsOf(framesB)).toEqual([]);

  await testInfo.attach("practice-after-rematch-setup-a", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  await contextA.close();
  await contextB.close();
});
