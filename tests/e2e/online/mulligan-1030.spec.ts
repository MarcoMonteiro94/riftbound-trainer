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
  newAuthedContext,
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
  prepare?: (pages: { readonly pageA: Page; readonly pageB: Page }) => Promise<void>,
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
  const contextA = await newAuthedContext(browser, options);
  const contextB = await newAuthedContext(browser, options);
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
  if (prepare !== undefined) await prepare({ pageA, pageB });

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
  const contextC = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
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
    // Same two prompts on a phone layout (390x844), without opening a second room.
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageB.setViewportSize({ width: 390, height: 844 });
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
    await pageA.setViewportSize({ width: 1440, height: 900 });
    await pageB.setViewportSize({ width: 1440, height: 900 });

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
  } finally {
    await contextC.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});

async function startGameFromReady(pageA: Page, pageB: Page): Promise<void> {
  const startA = pageA.getByRole("button", { name: "Start game", exact: true });
  if (await visible(startA)) {
    await startA.click();
  } else {
    await pageB.getByRole("button", { name: "Start game", exact: true }).click();
  }
  await expect(pageA.getByTestId("match-header")).toContainText(/Turn 1/);
  await expect(pageB.getByTestId("match-header")).toContainText(/Turn 1/);
}

test("p2 can keep first and p1 keeps after, then both enter the match", async ({ browser }) => {
  test.setTimeout(120_000);
  const { contextA, contextB, pageA, pageB } = await createAndJoin(browser, {
    width: 1440,
    height: 900,
  });
  try {
    await reachMulligan(pageA, pageB);
    await pageB.getByRole("button", { name: "Keep hand" }).click();
    await expect(pageB.getByTestId("remote-mulligan")).toContainText(
      /Your mulligan is locked in\. Waiting for .+ to choose their mulligan…/,
    );
    await expect(
      pageA.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await expect(pageA.getByRole("button", { name: "Keep hand" })).toBeEnabled();
    await pageA.getByRole("button", { name: "Keep hand" }).click();
    await expect(pageA.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageB.getByTestId("ready-to-start")).toBeVisible();
    await startGameFromReady(pageA, pageB);
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});

test("both Keep hand at once recover from a stale_seq rejection and enter the match", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  interface ParsedFrame {
    readonly type?: string;
    readonly intentId?: string;
    readonly expectedSeq?: number;
    readonly code?: string;
    readonly seq?: number;
    readonly intent?: {
      readonly type?: string;
      readonly seat?: string;
      readonly cardIds?: string[];
    };
  }
  const p2Sent: ParsedFrame[] = [];
  const p2Incoming: ParsedFrame[] = [];
  const held: string[] = [];
  let hold = false;
  const gate: { flush: (() => void) | null } = { flush: null };
  const parse = (text: string): ParsedFrame | null => {
    try {
      return JSON.parse(text) as ParsedFrame;
    } catch {
      return null;
    }
  };
  const { contextA, contextB, pageA, pageB } = await createAndJoin(
    browser,
    { width: 1440, height: 900 },
    false,
    async ({ pageB: gated }) => {
      await gated.routeWebSocket(
        (url) => url.pathname === "/ws",
        (ws) => {
          const server = ws.connectToServer();
          ws.onMessage((message) => {
            const parsed = parse(typeof message === "string" ? message : String(message));
            if (parsed !== null) p2Sent.push(parsed);
            server.send(message);
          });
          server.onMessage((message) => {
            const text = typeof message === "string" ? message : String(message);
            const parsed = parse(text);
            if (parsed !== null) p2Incoming.push(parsed);
            if (hold) {
              held.push(text);
              return;
            }
            ws.send(text);
          });
          gate.flush = () => {
            hold = false;
            for (const frame of held.splice(0)) ws.send(frame);
          };
        },
      );
    },
  );
  try {
    await reachMulligan(pageA, pageB);
    await expect(
      pageA.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();
    await expect(
      pageB.getByTestId("mulligan").getByRole("heading", { name: "Your mulligan" }),
    ).toBeVisible();

    // p1 locks in and the server advances to the next seq; keep p2's socket behind so
    // p2 clicks Keep hand against the old seq, exactly like two humans clicking at once.
    hold = true;
    await pageA.getByRole("button", { name: "Keep hand" }).click();
    await expect(pageA.getByTestId("remote-mulligan")).toBeVisible();
    await expect
      .poll(() =>
        held.some((text) => {
          const frame = parse(text);
          return frame?.type === "state" && typeof frame.seq === "number" && frame.seq >= 4;
        }),
      )
      .toBe(true);
    await expect(pageB.getByRole("button", { name: "Keep hand" })).toBeEnabled();
    await pageB.getByRole("button", { name: "Keep hand" }).click();
    await expect
      .poll(() =>
        held.some((text) => {
          const frame = parse(text);
          return frame?.type === "rejected" && frame.code === "stale_seq";
        }),
      )
      .toBe(true);
    if (gate.flush === null) throw new Error("p2 WebSocket route was never installed");
    gate.flush();

    await expect(pageA.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageB.getByTestId("ready-to-start")).toBeVisible();
    const mulligans = p2Sent.filter((frame) => frame.intent?.type === "mulligan");
    expect(mulligans).toHaveLength(2);
    const first = mulligans[0]!;
    const retry = mulligans[1]!;
    expect(first.intent).toEqual({ type: "mulligan", seat: "p2", cardIds: [] });
    expect(retry.intent).toEqual(first.intent);
    expect(retry.intentId).toBe(first.intentId);
    const rejection = p2Incoming.find(
      (frame) =>
        frame.type === "rejected" &&
        frame.code === "stale_seq" &&
        frame.intentId === first.intentId,
    );
    expect(rejection).toBeDefined();
    expect(retry.expectedSeq).toBe(rejection?.seq);
    expect(retry.expectedSeq).toBeGreaterThan(first.expectedSeq ?? -1);
    await testInfo.attach("mulligan-simultaneous-keep-ready", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });
    await startGameFromReady(pageA, pageB);
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});
