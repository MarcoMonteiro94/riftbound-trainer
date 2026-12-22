/**
 * E2E de rematch com voto dos dois assentos (F7 I7b, `#875`): após o concede,
 * A vota e o botão fica "Waiting for Opponent…"; um voto só não inicia; B vê o
 * hint, vota e ambos caem no setup de uma partida nova com seed diferente e
 * mesmo assento/token. Os frames WS dos dois assentos são varridos para
 * garantir que nenhum id/defId/nome de carta oculta vaze.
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

async function pointToFixture(page: Page): Promise<void> {
  await page.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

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

interface MatchStartFrame {
  readonly type: "matchStart";
  readonly snapshot: {
    readonly matchId: string;
    readonly seq: number;
    readonly view: { readonly status: { readonly kind: string } };
    readonly rematch: { readonly status: string; readonly votes: readonly string[] };
  };
}

interface RoomFrame {
  readonly type: "room";
  readonly room: {
    readonly status: string;
    readonly seed?: number;
    readonly matchId: string | null;
    readonly rematch: { readonly status: string; readonly votes: readonly string[] };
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

async function seedShown(page: Page): Promise<number> {
  const text = (await page.getByTestId("match-source").textContent()) ?? "";
  const match = /Seed (\d+)/.exec(text);
  if (match === null) throw new Error(`match-source has no seed: ${text}`);
  return Number(match[1]);
}

test("two votes start a rematch with a fresh seed while one vote only waits", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pointToFixture(pageA);
  await pointToFixture(pageB);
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

  const sessionOf = async (page: Page) => {
    const stored = await page.evaluate(
      (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
      code,
    );
    return (JSON.parse(stored!) as { token: string; seat: string }).token;
  };
  const tokenA = await sessionOf(pageA);
  const tokenB = await sessionOf(pageB);
  expect(tokenA).toBeTruthy();
  expect(tokenB).toBeTruthy();

  // Both ready with the default starters (Annie vs Garen) reach the interactive setup.
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  // While the match is active the room panel must not offer a Rematch vote.
  await pageA.getByTestId("setup-toggle").click();
  const panelA = pageA.getByTestId("online-room-panel");
  await expect(panelA).toBeVisible();
  await expect(panelA.getByTestId("online-rematch")).toHaveCount(0);
  await pageA.getByRole("button", { name: "Close setup" }).click();
  await expect.poll(() => seedShown(pageA)).toBe(SEED);
  await expect.poll(() => seedShown(pageB)).toBe(SEED);
  await expect.poll(() => matchStartsOf(framesA).length).toBe(1);
  const firstMatchId = matchStartsOf(framesA)[0]!.snapshot.matchId;

  // A concedes; both see the result.
  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  // A votes and waits; one vote alone must not start a new match.
  const rematchA = resultA.getByTestId("online-rematch");
  await expect(rematchA).toBeEnabled();
  await expect(rematchA).toHaveText("Rematch");
  await rematchA.click();
  await expect(rematchA).toBeDisabled();
  await expect(rematchA).toHaveText("Waiting for Opponent…");

  await expect(resultB.getByTestId("online-rematch-hint")).toHaveText("Opponent wants a rematch.");
  const rematchB = resultB.getByTestId("online-rematch");
  await expect(rematchB).toBeEnabled();
  await expect(rematchB).toHaveText("Rematch");

  await pageA.waitForTimeout(500);
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect(pageB.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect.poll(() => matchStartsOf(framesA).length).toBe(1);
  await expect.poll(() => matchStartsOf(framesB).length).toBe(1);
  await expect.poll(() => seedShown(pageA)).toBe(SEED);
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  await testInfo.attach("rematch-waiting-voter", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });
  await testInfo.attach("rematch-opponent-hint", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  // B votes too: both land in the setup of a new match with a different seed.
  await rematchB.click();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageA.getByTestId("game-result")).toHaveCount(0);
  await expect(pageB.getByTestId("game-result")).toHaveCount(0);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect.poll(() => matchStartsOf(framesA).length).toBe(2);
  await expect.poll(() => matchStartsOf(framesB).length).toBe(2);

  const newSeedA = await seedShown(pageA);
  const newSeedB = await seedShown(pageB);
  expect(newSeedA).toBe(newSeedB);
  expect(newSeedA).not.toBe(SEED);

  const nextStartA = matchStartsOf(framesA)[1]!;
  const nextStartB = matchStartsOf(framesB)[1]!;
  expect(nextStartA.snapshot.matchId).toBe(nextStartB.snapshot.matchId);
  expect(nextStartA.snapshot.matchId).not.toBe(firstMatchId);
  expect(nextStartA.snapshot.seq).toBe(0);
  expect(nextStartB.snapshot.seq).toBe(0);
  expect(nextStartA.snapshot.view.status.kind).toBe("setup");
  expect(nextStartA.snapshot.rematch).toEqual({ status: "idle", votes: [] });
  expect(nextStartB.snapshot.rematch).toEqual({ status: "idle", votes: [] });

  const newRoom = roomsOf(framesA)
    .map((frame) => frame.room)
    .find((room) => room.matchId === nextStartA.snapshot.matchId);
  expect(newRoom).toBeDefined();
  expect(newRoom?.status).toBe("playing");
  expect(newRoom?.seed).toBe(newSeedA);
  expect(newRoom?.rematch).toEqual({ status: "idle", votes: [] });

  // Same seat tokens still own their seats after the rematch.
  expect(await sessionOf(pageA)).toBe(tokenA);
  expect(await sessionOf(pageB)).toBe(tokenB);

  await testInfo.attach("rematch-new-setup-a", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });
  await testInfo.attach("rematch-new-setup-b", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  // Neither seat's WS frames leaked hidden card ids/defIds, config, deck lists or tokens.
  expectNoLeak(framesA, "p1", tokenB);
  expectNoLeak(framesB, "p2", tokenA);

  await contextA.close();
  await contextB.close();
});

test("a rematch voter sees the opponent leave, the vote is cancelled and can leave to /online", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pointToFixture(pageA);
  await pointToFixture(pageB);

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

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();

  // A concedes; both see the result.
  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();

  // A votes for a rematch and waits; B leaves the room instead of voting.
  const rematchA = resultA.getByTestId("online-rematch");
  await rematchA.click();
  await expect(rematchA).toBeDisabled();
  await expect(rematchA).toHaveText("Waiting for Opponent…");
  await resultB.getByTestId("online-leave").click();
  await expect(pageB).toHaveURL(/\/online$/);

  // A sees that the opponent left and the vote was cancelled; Rematch stays gone
  // and the result never falls into Waiting for Opponent.
  const leftNotice = resultA.getByTestId("online-result-opponent-left");
  await expect(leftNotice).toBeVisible();
  await expect(leftNotice).toContainText("left the room");
  await expect(leftNotice).toContainText("rematch was cancelled");
  await expect(resultA.getByTestId("online-rematch")).toHaveCount(0);
  await expect(resultA.getByTestId("online-rematch-hint")).toHaveCount(0);
  await expect(resultA).not.toContainText("Waiting for Opponent…");
  await expect(resultA.getByTestId("online-lifecycle-result")).not.toContainText(
    "Rematch or leave",
  );
  await testInfo.attach("rematch-opponent-left", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // A leaves the room and reaches /online without a dead end.
  await resultA.getByTestId("online-leave").click();
  await expect(pageA).toHaveURL(/\/online$/);

  await contextA.close();
  await contextB.close();
});

test("Rematch stays unavailable after the opponent leaves a finished result", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pointToFixture(pageA);
  await pointToFixture(pageB);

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

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();

  // A concedes; B wins and both see the result.
  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();

  // A leaves from the result without ever voting.
  await resultA.getByTestId("online-leave").click();
  await expect(pageA).toHaveURL(/\/online$/);

  // B sees the opponent left notice and no Rematch vote or Waiting state at all.
  const leftNotice = resultB.getByTestId("online-result-opponent-left");
  await expect(leftNotice).toBeVisible();
  await expect(leftNotice).toContainText("left the room");
  await expect(leftNotice).toContainText("rematch was cancelled");
  await expect(resultB.getByTestId("online-rematch")).toHaveCount(0);
  await expect(resultB.getByTestId("online-rematch-hint")).toHaveCount(0);
  await expect(resultB).not.toContainText("Waiting for Opponent…");
  await expect(resultB.getByTestId("online-lifecycle-result")).not.toContainText(
    "Rematch or leave",
  );
  await testInfo.attach("rematch-opponent-left-no-vote", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  // B can still leave the room cleanly.
  await resultB.getByTestId("online-leave").click();
  await expect(pageB).toHaveURL(/\/online$/);

  await contextA.close();
  await contextB.close();
});
