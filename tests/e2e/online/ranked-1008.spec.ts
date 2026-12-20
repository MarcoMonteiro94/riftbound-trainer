/**
 * E2E online Casual/Ranked (#1008): dois contextos reais no navegador, sem
 * estado injetado. Cobre:
 * - casual guest: cancelar na espera, parear, setup interativo, conceder e
 *   resultado nos dois assentos, com frames WS sem leak de cartas ocultas;
 * - ranked guest: erro claro "Sign in to play Ranked" (account_required) no hub;
 * - ranked com contas de teste herméticas (tokens HMAC locais do servidor E2E,
 *   nunca credenciais reais): cancelar, parear, modo/posição/rating próprio no
 *   frame de fila, setup, reconexão do assento pelo token, conceder, rating
 *   atualizado em GET /ranked/me (vencedor sobe/derrotado desce, jogos+1) e
 *   frames sem token/accountId/rating alheio.
 */
import { createHmac, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import { startOnlineFixture, type OnlineFixture } from "./fixture";

const E2E_AUTH_SECRET = "e2e-ranked-local-secret";
let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({ env: { ONLINE_TEST_AUTH_SECRET: E2E_AUTH_SECRET } });
});

test.afterAll(async () => {
  await fixture?.stop();
});

async function initOnlineContext(context: BrowserContext, token?: string): Promise<void> {
  await context.addInitScript(
    ({ wsUrl, authToken }) => {
      const w = window as unknown as {
        __RIFTBOUND_ONLINE_WS_URL__?: string;
        __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string;
      };
      w.__RIFTBOUND_ONLINE_WS_URL__ = wsUrl;
      if (authToken !== undefined) w.__RIFTBOUND_ONLINE_AUTH_TOKEN__ = authToken;
    },
    { wsUrl: fixture.wsUrl, authToken: token },
  );
}

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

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

function parsedFrames(recorder: FrameRecorder): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const frame of recorder.frames) {
    try {
      const value = JSON.parse(frame) as unknown;
      if (typeof value === "object" && value !== null) out.push(value as Record<string, unknown>);
    } catch {
      // ignore non-JSON frames
    }
  }
  return out;
}

function expectNoHiddenLeak(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  const other = seat === "p1" ? "p2" : "p1";
  expect(recorder.frames.length, `${seat} received frames`).toBeGreaterThan(0);
  for (const message of parsedFrames(recorder)) {
    const snapshot = message.snapshot as
      | {
          view?: {
            cards?: Record<string, { defId?: string }>;
            players?: Record<string, { hand?: string[] }>;
          };
        }
      | undefined;
    const view =
      snapshot?.view ??
      (message.view as
        | {
            cards?: Record<string, { defId?: string }>;
            players?: Record<string, { hand?: string[] }>;
          }
        | undefined);
    if (view === undefined) continue;
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(cardId.startsWith("?"), `${seat} saw opponent card id ${cardId}`).toBe(true);
      expect(view.cards?.[cardId]?.defId, `${seat} saw opponent def`).toBe("__hidden__");
    }
    for (const [cardId, card] of Object.entries(view.cards ?? {})) {
      if (cardId.startsWith("?")) expect(card.defId).toBe("__hidden__");
    }
  }
}

function signE2eToken(accountId: string): string {
  const encoded = Buffer.from(accountId, "utf8").toString("base64url");
  const signature = createHmac("sha256", E2E_AUTH_SECRET).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function advanceSetup(page: Page): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  if (await visible(pick)) await pick.locator("[data-battlefield-index]").first().click();
  const toss = page.getByTestId("turn-order-pick");
  if (await visible(toss)) await toss.getByRole("button", { name: "Go first" }).click();
  const mulligan = page.getByTestId("mulligan");
  if (await visible(mulligan)) await mulligan.getByRole("button", { name: "Keep hand" }).click();
  const ready = page.getByTestId("ready-to-start");
  if (await visible(ready)) {
    const start = ready.getByRole("button", { name: "Start game" });
    if ((await visible(start)) && (await start.isEnabled().catch(() => false))) await start.click();
  }
}

async function passInteractiveSetup(pages: readonly Page[]): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const done = await Promise.all(
      pages.map((page) =>
        page
          .getByTestId("match-header")
          .getByText(/^Turn \d/)
          .isVisible()
          .catch(() => false),
      ),
    );
    if (done.every(Boolean)) return;
    for (const page of pages) await advanceSetup(page);
    await pages[0]!.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

async function fetchOwnProfile(token: string): Promise<{
  season: string;
  rating: number;
  peakRating: number;
  games: number;
  wins: number;
  losses: number;
}> {
  const response = await fetch(`${fixture.httpUrl}/ranked/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status, "GET /ranked/me status").toBe(200);
  return (await response.json()) as {
    season: string;
    rating: number;
    peakRating: number;
    games: number;
    wins: number;
    losses: number;
  };
}

async function screenshot(testInfo: TestInfo, name: string, page: Page): Promise<void> {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test("casual guest: cancel, pair, setup and concede without ranked rating", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await browser.newContext();
  const contextB: BrowserContext = await browser.newContext();
  await initOnlineContext(contextA);
  await initOnlineContext(contextB);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);

    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);

    // Cancelar na espera volta ao botão de Quick match sem erro.
    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageA.getByTestId("queue-cancel").click();
    await expect(pageA.getByTestId("quick-match")).toBeVisible();
    await expect(pageA.getByTestId("queue-error")).toHaveCount(0);

    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageB.getByTestId("quick-match").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    const code = pageA.url().split("/").at(-1)!;
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");

    await passInteractiveSetup([pageA, pageB]);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
    await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
    await screenshot(testInfo, "casual-turn-1", pageA);
    await testInfo.attach("casual-room-code", {
      body: Buffer.from(code),
      contentType: "text/plain",
    });

    await clickHeaderButton(pageA, "Concede");
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toContainText("You conceded.");
    await expect(pageB.getByTestId("game-result")).toContainText("Your opponent conceded.");
    await expect(pageA.getByTestId("game-result")).toHaveAttribute("data-outcome", "loss");
    await expect(pageB.getByTestId("game-result")).toHaveAttribute("data-outcome", "win");
    await screenshot(testInfo, "casual-result", pageA);

    const casualWaiting = parsedFrames(framesA).find(
      (message) => message.type === "queue" && message.state === "waiting",
    );
    expect(casualWaiting).toMatchObject({ type: "queue", state: "waiting", mode: "casual" });
    const startFramesA = parsedFrames(framesA).filter((message) => message.type === "matchStart");
    expect(startFramesA.at(-1)).toMatchObject({ snapshot: { mode: "casual" } });
    expectNoHiddenLeak(framesA, "p1");
    expectNoHiddenLeak(framesB, "p2");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("ranked guest sees the inline account gate instead of a queue button", async ({ browser }) => {
  const context: BrowserContext = await browser.newContext();
  await initOnlineContext(context);
  try {
    const page = await context.newPage();
    await page.goto("/online?mode=ranked");
    const locked = page.getByTestId("ranked-locked");
    await expect(locked).toBeVisible();
    await expect(locked).toContainText("Ranked needs an account");
    await expect(locked).toContainText("Sign in to play Ranked");
    await expect(page.getByTestId("signin-ranked")).toHaveAttribute("href", "/login");
    await expect(page.getByTestId("quick-match")).toHaveCount(0);
    await expect(page).toHaveURL(/\/online\?mode=ranked$/);
  } finally {
    await context.close();
  }
});

test("ranked accounts: cancel, pair, reconnect, concede and update own rating", async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const accountA = randomUUID();
  const accountB = randomUUID();
  const tokenA = signE2eToken(accountA);
  const tokenB = signE2eToken(accountB);
  const contextA: BrowserContext = await browser.newContext();
  const contextB: BrowserContext = await browser.newContext();
  await initOnlineContext(contextA, tokenA);
  await initOnlineContext(contextB, tokenB);
  try {
    const beforeA = await fetchOwnProfile(tokenA);
    const beforeB = await fetchOwnProfile(tokenB);
    expect(beforeA.season, "UTC month season").toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
    expect(beforeA).toMatchObject({ rating: 1200, peakRating: 1200, games: 0, wins: 0, losses: 0 });
    expect(beforeB).toMatchObject({ rating: 1200, peakRating: 1200, games: 0, wins: 0, losses: 0 });

    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);
    await Promise.all([pageA.goto("/online?mode=ranked"), pageB.goto("/online?mode=ranked")]);

    // Cancelar ranked durante a espera volta ao hub sem erro.
    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageA.getByTestId("queue-cancel").click();
    await expect(pageA.getByTestId("quick-match")).toBeVisible();
    await expect(pageA.getByTestId("queue-error")).toHaveCount(0);

    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await screenshot(testInfo, "ranked-waiting", pageA);
    await pageB.getByTestId("quick-match").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    const code = pageA.url().split("/").at(-1)!;
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();

    // Fila ranked: modo/posição/rating próprio; nunca token/conta no fio.
    const waitingA = parsedFrames(framesA).find(
      (message) => message.type === "queue" && message.state === "waiting",
    );
    expect(waitingA).toMatchObject({
      type: "queue",
      state: "waiting",
      mode: "ranked",
      position: 1,
      rating: {
        season: beforeA.season,
        rating: beforeA.rating,
        peakRating: beforeA.peakRating,
        games: beforeA.games,
        wins: beforeA.wins,
        losses: beforeA.losses,
      },
    });
    for (const frame of [...framesA.frames, ...framesB.frames]) {
      expect(frame).not.toContain(tokenA);
      expect(frame).not.toContain(tokenB);
      expect(frame).not.toContain(accountA);
      expect(frame).not.toContain(accountB);
    }
    const startA = parsedFrames(framesA)
      .filter((message) => message.type === "matchStart")
      .at(-1);
    const startB = parsedFrames(framesB)
      .filter((message) => message.type === "matchStart")
      .at(-1);
    expect(startA).toMatchObject({ snapshot: { mode: "ranked" } });
    expect(startB).toMatchObject({ snapshot: { mode: "ranked" } });
    const roomA = parsedFrames(framesA)
      .filter((message) => message.type === "room")
      .at(-1);
    expect(roomA).toMatchObject({ room: { mode: "ranked", code } });

    await passInteractiveSetup([pageA, pageB]);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
    await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
    const seqBeforeDrop = await pageA.getByTestId("match-table").getAttribute("data-seq");
    await screenshot(testInfo, "ranked-turn-1", pageA);

    // B fecha a página: A vê a presença; B reabre a sala e retoma pelo token.
    await pageB.close();
    await expect(pageA.getByTestId("presence-notice")).toBeVisible();
    await expect(pageA.getByTestId("presence-notice")).toContainText(/disconnected/i);
    const pageB2 = await contextB.newPage();
    const framesB2 = recordFrames(pageB2);
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute(
      "data-seq",
      seqBeforeDrop ?? "0",
    );
    await expect(pageA.getByTestId("presence-notice")).toHaveCount(0);
    await screenshot(testInfo, "ranked-resumed", pageB2);

    // A concede (perde); B vence. O resultado aparece nos dois e o rating atualiza.
    await clickHeaderButton(pageA, "Concede");
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toContainText("You conceded.");
    await expect(pageA.getByTestId("game-result")).toHaveAttribute("data-outcome", "loss");
    await expect(pageB2.getByTestId("game-result")).toContainText("Your opponent conceded.");
    await expect(pageB2.getByTestId("game-result")).toHaveAttribute("data-outcome", "win");
    await screenshot(testInfo, "ranked-result", pageA);

    const afterA = await fetchOwnProfile(tokenA);
    const afterB = await fetchOwnProfile(tokenB);
    expect(afterA.season).toBe(beforeA.season);
    expect(afterB.season).toBe(beforeB.season);
    expect(afterA.rating).toBeLessThan(beforeA.rating);
    expect(afterB.rating).toBeGreaterThan(beforeB.rating);
    expect(afterA).toMatchObject({
      games: beforeA.games + 1,
      losses: beforeA.losses + 1,
      wins: beforeA.wins,
    });
    expect(afterB).toMatchObject({
      games: beforeB.games + 1,
      wins: beforeB.wins + 1,
      losses: beforeB.losses,
    });
    expect(afterA.peakRating).toBeGreaterThanOrEqual(beforeA.peakRating);
    expect(afterB.peakRating).toBeGreaterThanOrEqual(afterB.rating);
    await testInfo.attach("ranked-me-after.json", {
      body: Buffer.from(
        JSON.stringify(
          { before: { a: beforeA, b: beforeB }, after: { a: afterA, b: afterB } },
          null,
          2,
        ),
      ),
      contentType: "application/json",
    });

    expectNoHiddenLeak(framesA, "p1");
    expectNoHiddenLeak(framesB, "p2");
    expectNoHiddenLeak(framesB2, "p2");
    for (const frame of [...framesA.frames, ...framesB2.frames]) {
      expect(frame).not.toContain(tokenA);
      expect(frame).not.toContain(tokenB);
      expect(frame).not.toContain(accountA);
      expect(frame).not.toContain(accountB);
    }
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
