/**
 * E2E do espectador (F7 I9c, `#878`): dois contextos jogam via UI com deck/seed
 * fixos (Annie × Garen, seed 7); o terceiro entra pela entrada "Watch a room"
 * do hub, vê "Match not started yet" no lobby e depois o tabuleiro ao vivo,
 * sem mão própria/mãos alheias nem botões de ação, nomes neutros "Player 1"/
 * "Player 2"; a carta jogada por p1 aparece em tempo real; tentar agir não
 * muda `data-seq`; frames WS do espectador não carregam cartas ocultas nem
 * `legal`; fechar o espectador não afeta os jogadores e a queda de um jogador
 * continua concedendo o ausente na carência mesmo com espectador presente.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { startOnlineFixture } from "./fixture";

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

function expectHiddenView(view: FrameView): void {
  for (const seat of ["p1", "p2"] as const) {
    for (const zone of ["hand", "mainDeck", "runeDeck"] as const) {
      for (const cardId of view.players?.[seat]?.[zone] ?? []) {
        expect(cardId, `spectator saw hidden ${seat}.${zone} id ${cardId}`).not.toMatch(/^c\d+$/);
        expect(view.cards?.[cardId]?.defId, `spectator saw hidden ${seat}.${zone} def`).toBe(
          "__hidden__",
        );
      }
    }
  }
}

function expectSpectatorFramesClean(recorder: FrameRecorder): void {
  expect(recorder.frames.length, "spectator received WS frames").toBeGreaterThan(0);
  expect(recorder.socketUrls.some((url) => url.includes("/ws"))).toBe(true);
  for (const frame of recorder.frames) {
    for (const name of FORBIDDEN_NAMES) {
      expect(frame, `spectator frame leaked hidden card ${name}`).not.toContain(name);
    }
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
      if (snapshot.view !== undefined) expectHiddenView(snapshot.view);
      for (const entry of snapshot.log ?? []) {
        expect(entry.seen, "spectator snapshot log seen").toEqual({});
      }
    } else if (type === "state") {
      expect(record.legal, "spectator state legal").toEqual([]);
      const view = record.view as FrameView | undefined;
      if (view !== undefined) expectHiddenView(view);
      const entry = record.entry as { seen?: unknown } | undefined;
      expect(entry?.seen, "spectator state entry seen").toEqual({});
    }
  }
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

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
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${SEED}`);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageA.getByTestId("online-deck-select").selectOption("starter:annie");

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await pageB.getByTestId("online-deck-select").selectOption("starter:garen");

  return {
    players: { contextA, contextB, pageA, pageB, framesA, framesB, code },
    stop: async () => {
      await contextA.close().catch(() => undefined);
      await contextB.close().catch(() => undefined);
      await fixture.stop();
    },
  };
}

test("a spectator watches a live match, sees the played card, cannot act and gets redacted frames", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const started = await startMatch(browser, {
    ONLINE_ACTION_TIMEOUT_MS: "300000",
    ONLINE_DISCONNECT_GRACE_MS: "30000",
  });
  const { pageA, pageB, code } = started.players;
  const contextC = await browser.newContext();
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
    await expect(pageC.locator('[data-area="hand"]')).toHaveCount(0);
    await expect(pageC.locator('[data-area="opponent-hand"]')).toHaveCount(0);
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
    const boardText = (await pageC.getByTestId("spectator-table").textContent()) ?? "";
    for (const name of FORBIDDEN_NAMES) expect(boardText).not.toContain(name);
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
    const boardAfterPlay = (await pageC.getByTestId("spectator-table").textContent()) ?? "";
    for (const name of FORBIDDEN_NAMES) expect(boardAfterPlay).not.toContain(name);
    await testInfo.attach("spectator-card-played", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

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
  const contextC = await browser.newContext();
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
