/**
 * E2E do espectador (F7 I9c, `#878`, `#929`): dois contextos jogam via UI com
 * deck/seed fixos (Annie × Garen, seed 7); o terceiro entra pela entrada
 * "Watch a room" do hub, vê "Match not started yet" no lobby e depois o board
 * real ao vivo, com as duas mãos abertas (decisão do Marco para a fase inicial),
 * battlefields com arte e dentro do viewport, sem botões de ação e com nomes
 * neutros "Player 1"/"Player 2"; a carta jogada por p1 aparece em tempo real;
 * tentar agir não muda `data-seq`; frames WS do espectador seguem sem `legal`/
 * segredos internos; fechar o espectador não afeta os jogadores e a queda de
 * um jogador continua concedendo o ausente na carência mesmo com espectador
 * presente.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  startOnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
  type OnlineFixture,
} from "./fixture";

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;
const PLAYED = "Traveling Merchant";

const HIDDEN_FROM_P1 = [
  "Petty Officer",
  "Noxian Drummer",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Daring Poro",
  "Crackshot Corsair",
];
const HIDDEN_FROM_P2 = ["Gust", "Sneaky Deckhand", "Tibbers", "Pouty Poro", "Mystic Poro"];
const FORBIDDEN_NAMES = [...HIDDEN_FROM_P1, ...HIDDEN_FROM_P2];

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
  readonly players?: Record<
    "p1" | "p2",
    { hand?: string[]; mainDeck?: string[]; runeDeck?: string[] }
  >;
}

let sawOpenHand = false;

function expectOpenView(view: FrameView): void {
  for (const seat of ["p1", "p2"] as const) {
    for (const zone of ["hand", "mainDeck", "runeDeck"] as const) {
      for (const cardId of view.players?.[seat]?.[zone] ?? []) {
        expect(cardId, `spectator open ${seat}.${zone} id ${cardId}`).toMatch(/^c\d+$/);
        const defId = view.cards?.[cardId]?.defId;
        expect(defId, `spectator open ${seat}.${zone} def missing`).toBeTruthy();
        expect(defId, `spectator open ${seat}.${zone} def`).not.toBe("__hidden__");
      }
    }
    if ((view.players?.[seat]?.hand ?? []).length > 0) sawOpenHand = true;
  }
}

function expectSpectatorFramesClean(recorder: FrameRecorder): void {
  expect(recorder.frames.length, "spectator received WS frames").toBeGreaterThan(0);
  expect(recorder.socketUrls.some((url) => url.includes("/ws"))).toBe(true);
  sawOpenHand = false;
  let sawOpenName = false;
  for (const frame of recorder.frames) {
    if (FORBIDDEN_NAMES.some((name) => frame.includes(name))) sawOpenName = true;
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
    const type = record.type;
    if (type === "welcome") {
      expect(record.role).toBe("spectator");
      expect(record).not.toHaveProperty("token");
      expect(record).not.toHaveProperty("seat");
    }
    if (type === "welcome" || type === "matchStart") {
      const snapshot = record.snapshot as
        | {
            readonly legal?: unknown;
            readonly view?: FrameView;
            readonly log?: readonly { readonly seen?: unknown }[];
          }
        | undefined;
      if (snapshot === undefined) continue;
      expect(snapshot.legal, "spectator snapshot legal").toEqual([]);
      if (snapshot.view !== undefined) expectOpenView(snapshot.view);
      for (const entry of snapshot.log ?? []) {
        expect(entry.seen, "spectator snapshot log seen").toEqual({});
      }
    } else if (type === "state") {
      expect(record.legal, "spectator state legal").toEqual([]);
      const view = record.view as FrameView | undefined;
      if (view !== undefined) expectOpenView(view);
      const entry = record.entry as { seen?: unknown } | undefined;
      expect(entry?.seen, "spectator state entry seen").toEqual({});
    }
  }
  expect(sawOpenHand, "spectator frames carried the open hands").toBe(true);
  expect(sawOpenName, "spectator frames carried open hand/deck card names").toBe(true);
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

/** #929: the game screen never scrolls the page and the board fits the viewport. */
async function expectGameScreenFits(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docW: doc.scrollWidth,
      docH: doc.scrollHeight,
      bodyW: body.scrollWidth,
      bodyH: body.scrollHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    };
  });
  expect(metrics.docW, `${label}: document scrollWidth`).toBeLessThanOrEqual(metrics.vw);
  expect(metrics.docH, `${label}: document scrollHeight`).toBeLessThanOrEqual(metrics.vh);
  expect(metrics.bodyW, `${label}: body scrollWidth`).toBeLessThanOrEqual(metrics.vw);
  expect(metrics.bodyH, `${label}: body scrollHeight`).toBeLessThanOrEqual(metrics.vh);
  expect(metrics.scrollX, `${label}: horizontal page scroll`).toBe(0);
  expect(metrics.scrollY, `${label}: vertical page scroll`).toBe(0);
  const table = page.getByTestId("spectator-table").locator('[data-testid="table"]');
  await expect(table, `${label}: real board table`).toBeVisible();
  const box = await table.boundingBox();
  expect(box, `${label}: table boundingBox`).not.toBeNull();
  expect(box!.width, `${label}: table width`).toBeGreaterThan(100);
  expect(box!.height, `${label}: table height`).toBeGreaterThan(100);
  expect(box!.x, `${label}: table left`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label}: table top`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label}: table right`).toBeLessThanOrEqual(metrics.vw + 1);
  expect(box!.y + box!.height, `${label}: table bottom`).toBeLessThanOrEqual(metrics.vh + 1);
  const inside = (rect: { x: number; y: number; width: number; height: number } | null) => {
    expect(rect, `${label}: boundingBox`).not.toBeNull();
    expect(rect!.x, `${label}: left`).toBeGreaterThanOrEqual(-1);
    expect(rect!.y, `${label}: top`).toBeGreaterThanOrEqual(-1);
    expect(rect!.x + rect!.width, `${label}: right`).toBeLessThanOrEqual(metrics.vw + 1);
    expect(rect!.y + rect!.height, `${label}: bottom`).toBeLessThanOrEqual(metrics.vh + 1);
  };
  const battlefields = page.getByTestId("spectator-table").locator('[data-area="battlefield"]');
  const count = await battlefields.count();
  expect(count, `${label}: battlefields`).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    inside(await battlefields.nth(index).boundingBox());
  }
  for (const hand of ["Cards in Player 1's hand", "Cards in Player 2's hand"]) {
    const list = page.getByRole("list", { name: hand });
    await expect(list, `${label}: ${hand}`).toBeVisible();
    const rect = await list.boundingBox();
    expect(rect, `${label}: ${hand} boundingBox`).not.toBeNull();
    expect(rect!.width, `${label}: ${hand} width`).toBeGreaterThan(20);
    inside(rect);
  }
}

/** Plays the whole interactive setup over the real table, both humans. */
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

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

/** Plays a card from the hand through the real UI (auto-pay or destination + confirm). */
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

interface Players {
  readonly contextA: BrowserContext;
  readonly contextB: BrowserContext;
  readonly pageA: Page;
  readonly pageB: Page;
  readonly framesA: FrameRecorder;
  readonly framesB: FrameRecorder;
  readonly code: string;
}

async function startMatch(
  browser: Browser,
  env: Record<string, string>,
): Promise<{ readonly players: Players; readonly stop: () => Promise<void> }> {
  const fixture = await startOnlineFixture({ env });
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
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
  await selectLobbyDeck(pageA, "starter:annie");

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageB, "starter:garen");

  return {
    players: { contextA, contextB, pageA, pageB, framesA, framesB, code },
    stop: async () => {
      await contextA.close().catch(() => undefined);
      await contextB.close().catch(() => undefined);
      await fixture.stop();
    },
  };
}

test("a spectator watches a live match with open hands, sees the played card, cannot act and gets read-only frames", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const started = await startMatch(browser, {
    ONLINE_ACTION_TIMEOUT_MS: "300000",
    ONLINE_DISCONNECT_GRACE_MS: "30000",
  });
  const { pageA, pageB, code } = started.players;
  const contextC = await newAuthedContext(browser);
  const pageC = await contextC.newPage();
  const framesC = recordFrames(pageC);
  try {
    // Lobby watch link points at /online/watch/<code>.
    await expect(pageA.getByTestId("watch-link-lobby")).toHaveAttribute(
      "href",
      `/online/watch/${code}`,
    );

    // Third context opens the hub entry "Watch a room" with the code.
    await pageC.goto("/online");
    await pageC.getByTestId("watch-room-code-input").fill(code);
    await pageC.getByTestId("watch-room").click();
    await expect(pageC).toHaveURL(new RegExp(`/online/watch/${code}$`));
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();
    await expect(pageC.getByTestId("watch-lobby-status")).toHaveText("Match not started yet");
    await expect(pageC.getByTestId("spectator-table")).toHaveCount(0);

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();

    // The board appears live without reloading the spectator page.
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("online-watch-lobby")).toHaveCount(0);
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", "0");
    await passInteractiveSetup(pageA, pageB);
    const seqInPlay = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    await expect
      .poll(async () => Number(await pageC.getByTestId("online-watch").getAttribute("data-seq")))
      .toBe(seqInPlay);

    // Neutral labels; no own hand, no action controls.
    const watch = pageC.getByTestId("online-watch");
    const watchText = (await watch.textContent()) ?? "";
    expect(watchText).toContain("Player 1");
    expect(watchText).toContain("Player 2");
    expect(watchText).not.toMatch(/\bYou\b/);
    expect(watchText).not.toMatch(/\bYour\b/);
    expect(watchText).not.toMatch(/\bOpponent\b/);
    const p1Hand = pageC.getByRole("list", { name: "Cards in Player 1's hand" });
    const p2Hand = pageC.getByRole("list", { name: "Cards in Player 2's hand" });
    await expect(p1Hand).toBeVisible();
    await expect(p2Hand).toBeVisible();
    await expect(p1Hand.locator("li").first()).toBeVisible();
    await expect(p2Hand.locator("li").first()).toBeVisible();
    const handLabels = await pageC
      .locator('[data-area="hand"] [role="img"], [data-area="opponent-hand"] [role="img"]')
      .evaluateAll((elements) => elements.map((el) => el.getAttribute("aria-label") ?? ""));
    expect(handLabels.length).toBeGreaterThan(0);
    for (const label of handLabels) expect(label).not.toContain("Hidden card");
    expect(handLabels.some((label) => FORBIDDEN_NAMES.some((name) => label.startsWith(name)))).toBe(
      true,
    );
    for (const testId of [
      "play-action",
      "setup-toggle",
      "undo-redo",
      "online-rematch",
      "match-header",
      "game-result",
    ]) {
      await expect(pageC.getByTestId(testId)).toHaveCount(0);
    }
    // The real match board (same Table as the bot match), read-only.
    const board = pageC.getByTestId("spectator-table");
    await expect(board.locator('[data-testid="table"]')).toBeVisible();
    await expect(board.locator('[data-area="battlefields"]')).toBeVisible();
    await expect(board.locator('[data-area="battlefield"]').first()).toBeVisible();
    expect(await board.locator('[data-area="battlefield"]').count()).toBeGreaterThan(0);
    await expect(board.locator('[data-area="you"]')).toBeVisible();
    await expect(board.locator('[data-area="opponent"]')).toBeVisible();
    await expect(pageC.getByLabel("Player 1: Runes")).toBeVisible();
    await expect(pageC.getByLabel("Player 2: Runes")).toBeVisible();
    // #929: battlefield art is rendered and loads, like the normal match table.
    const battlefieldArt = board.locator('[data-area="battlefield"] [data-bf-art] img');
    await expect(battlefieldArt.first()).toBeVisible();
    expect(await battlefieldArt.count()).toBeGreaterThan(0);
    await expect
      .poll(
        async () =>
          battlefieldArt.evaluateAll((images) =>
            (images as HTMLImageElement[]).every(
              (image) => image.complete && image.naturalWidth > 0,
            ),
          ),
        { message: "battlefield art loaded" },
      )
      .toBe(true);
    await expect(
      pageC.getByTestId("spectator-player-p1").locator('[data-pile="main-deck"]'),
    ).toBeVisible();
    const boardButtons = await board
      .locator("button")
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("aria-label") ?? ""),
      );
    for (const label of boardButtons) expect(label).toMatch(/^(View |Preview )/);
    await testInfo.attach("spectator-live", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

    // p1 plays Traveling Merchant from the hand: the spectator sees it live.
    const seqBeforePlay = Number(await watch.getAttribute("data-seq"));
    await playCardFromHand(pageA, PLAYED);
    await expect
      .poll(async () => Number(await watch.getAttribute("data-seq")))
      .toBeGreaterThan(seqBeforePlay);
    const seqAfterPlay = Number(await watch.getAttribute("data-seq"));
    await expect(
      pageC.getByTestId("spectator-player-p1").getByRole("img", { name: new RegExp(PLAYED) }),
    ).toBeVisible();
    await expect(pageC.getByTestId("turn-log")).toContainText(PLAYED);
    const logText = (await pageC.getByTestId("turn-log").textContent()) ?? "";
    expect(logText).toContain("Player 1");
    expect(logText).not.toMatch(/\bYou\b/);
    await testInfo.attach("spectator-card-played", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

    // #929: no page scroll and the board fits desktop, phone and landscape.
    for (const [width, height, label] of [
      [1440, 900, "desktop 1440x900"],
      [1600, 900, "desktop 1600x900"],
      [390, 844, "phone 390x844"],
      [844, 390, "landscape 844x390"],
    ] as const) {
      await pageC.setViewportSize({ width, height });
      await pageC.waitForTimeout(200);
      await expectGameScreenFits(pageC, label);
      if (width === 390) {
        await pageC.getByRole("button", { name: "Turn log" }).click();
        await expect(pageC.getByTestId("turn-log")).toBeVisible();
        await expectGameScreenFits(pageC, `${label} with log`);
        await pageC.getByRole("button", { name: "Close log" }).click();
      }
    }
    await pageC.setViewportSize({ width: 1440, height: 900 });
    await pageC.waitForTimeout(200);

    // Trying to act from the watch page (tapping cards/board) never changes seq.
    const card = pageC.getByTestId("spectator-player-p1").getByRole("img").first();
    await card.click({ force: true }).catch(() => undefined);
    await pageC.keyboard.press("Escape");
    await pageC.getByTestId("spectator-table").click({ position: { x: 5, y: 5 } });
    await pageC.waitForTimeout(400);
    await expect(watch).toHaveAttribute("data-seq", String(seqAfterPlay));

    // Closing the spectator does not disturb the players' match.
    await contextC.close();
    await expect(pageA.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageB.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      String(seqAfterPlay),
    );
    await expect(pageA.getByTestId("game-result")).toHaveCount(0);
    await expect(pageB.getByTestId("game-result")).toHaveCount(0);

    expectSpectatorFramesClean(framesC);
  } finally {
    await contextC.close().catch(() => undefined);
    await started.stop();
  }
});

test("a spectator does not affect a player's disconnect grace and sees the final result", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const started = await startMatch(browser, {
    ONLINE_ACTION_TIMEOUT_MS: "300000",
    ONLINE_DISCONNECT_GRACE_MS: "800",
  });
  const { contextA, contextB, pageA, pageB, code } = started.players;
  const contextC = await newAuthedContext(browser);
  const pageC = await contextC.newPage();
  const framesC = recordFrames(pageC);
  try {
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);
    const seqInPlay = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect
      .poll(async () => Number(await pageC.getByTestId("online-watch").getAttribute("data-seq")))
      .toBe(seqInPlay);

    // p2 drops: with the spectator still connected, the grace still concedes p2.
    await contextB.close();
    await expect(pageC.getByTestId("watch-result")).toBeVisible({ timeout: 10_000 });
    await expect(pageC.getByTestId("watch-result")).toContainText("Player 1 wins");
    await expect(pageC.getByTestId("watch-result")).toContainText("Player 2 conceded.");
    const resultText = (await pageC.getByTestId("watch-result").textContent()) ?? "";
    expect(resultText).not.toMatch(/\bYou\b/);
    await expect(pageA.getByTestId("game-result")).toContainText("You win");
    await expect(pageA.getByTestId("game-result")).toContainText("Your opponent conceded.");
    // Result screen keeps the watch link.
    await expect(pageA.getByTestId("watch-link-result")).toHaveAttribute(
      "href",
      `/online/watch/${code}`,
    );
    await testInfo.attach("spectator-result", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });
    expectSpectatorFramesClean(framesC);
  } finally {
    await contextB.close().catch(() => undefined);
    await contextC.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await started.stop();
  }
});

test("a spectator leaves the stale lobby and sees the error when the host closes the room (#1130)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const started = await startMatch(browser, {
    ONLINE_ACTION_TIMEOUT_MS: "300000",
    ONLINE_DISCONNECT_GRACE_MS: "30000",
  });
  const { pageA, code } = started.players;
  const contextC = await newAuthedContext(browser);
  const pageC = await contextC.newPage();
  try {
    // Two players sit in the lobby; the spectator enters through the hub's Watch form.
    await pageC.goto("/online");
    await pageC.getByTestId("watch-room-code-input").fill(code);
    await pageC.getByTestId("watch-room").click();
    await expect(pageC).toHaveURL(new RegExp(`/online/watch/${code}$`));
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();
    await expect(pageC.getByTestId("watch-lobby-status")).toHaveText("Match not started yet");

    // The host leaves the lobby: the room is closed and removed.
    await pageA.getByTestId("online-leave").click();
    await expect(pageA).toHaveURL(/\/online$/);

    // The spectator leaves the obsolete lobby and sees the closed/not-found error.
    await expect(pageC.getByTestId("online-watch-lobby")).toHaveCount(0, { timeout: 10_000 });
    const error = pageC.getByTestId("online-watch-error");
    await expect(error).toBeVisible();
    await expect(error).toContainText(/closed|not found/i);
    await expect(error.getByRole("alert")).toBeVisible();
    await expect(pageC.getByTestId("online-watch")).toHaveCount(0);
    await testInfo.attach("spectator-closed-lobby", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextC.close().catch(() => undefined);
    await started.stop();
  }
});

test("a spectator with a loaded snapshot shows the error after the room disappears (#1130)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const started = await startMatch(browser, {
    ONLINE_ACTION_TIMEOUT_MS: "300000",
    ONLINE_DISCONNECT_GRACE_MS: "30000",
  });
  const { pageA, pageB, code } = started.players;
  const contextC = await newAuthedContext(browser);
  const pageC = await contextC.newPage();
  let restarted: OnlineFixture | null = null;
  try {
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();

    // The spectator receives welcome + a live snapshot and renders the real board.
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();

    // End the match and let both seats leave.
    await clickHeaderButton(pageA, "Concede");
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toBeVisible();
    await expect(pageB.getByTestId("game-result")).toBeVisible();
    await expect(pageC.getByTestId("watch-result")).toBeVisible();
    await pageA.getByTestId("online-leave").click();
    await expect(pageA).toHaveURL(/\/online$/);
    await pageB.getByTestId("online-leave").click();
    await expect(pageB).toHaveURL(/\/online$/);

    // The room disappears (fresh server store, like an expired room): the
    // spectator reconnect gets room_not_found and must drop the stale board.
    await started.stop();
    restarted = await startOnlineFixture({ env: { ONLINE_STORE: "memory" } });

    await expect(pageC.getByTestId("spectator-table")).toHaveCount(0, { timeout: 15_000 });
    const error = pageC.getByTestId("online-watch-error");
    await expect(error).toBeVisible();
    await expect(error).toContainText(/closed|not found/i);
    await expect(error.getByRole("alert")).toBeVisible();
    await expect(pageC.getByTestId("online-watch")).toHaveCount(0);
    await testInfo.attach("spectator-room-gone-after-snapshot", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextC.close().catch(() => undefined);
    await restarted?.stop();
    await started.stop();
  }
});
