/**
 * E2E online #1209: durante a divulgação, a conta nova (não-beta) não vê
 * Ranked no hub, tem a fila Ranked recusada pelo servidor WS e continua com
 * Casual e sala privada; a conta beta mantém Ranked e o próprio rating.
 */
import { expect, test, type BrowserContext } from "@playwright/test";
import { WebSocket } from "ws";
import {
  AUTH_STATE_PATH,
  E2E_NON_BETA_EMAIL,
  E2E_PLAYER_EMAIL,
  E2E_PLAYER_PASSWORD,
  MOCK_SUPABASE_URL,
  NON_BETA_AUTH_STATE_PATH,
} from "../support/auth-state";
import {
  newAuthedContext,
  openPrivateRoom,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

async function initOnlineContext(context: BrowserContext): Promise<void> {
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

async function accessTokenFor(email: string): Promise<string> {
  const response = await fetch(`${MOCK_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: E2E_PLAYER_PASSWORD }),
  });
  expect(response.status, `mock GoTrue login for ${email}`).toBe(200);
  const body = (await response.json()) as { access_token?: string };
  expect(body.access_token, "access token").toBeTruthy();
  return body.access_token!;
}

interface QueueFrame {
  readonly type?: string;
  readonly state?: string;
  readonly mode?: string;
  readonly code?: string;
  readonly message?: string;
  readonly rating?: unknown;
}

async function sendWsMessage(message: Record<string, unknown>): Promise<QueueFrame[]> {
  const frames: QueueFrame[] = [];
  const ws = new WebSocket(fixture.wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  ws.on("message", (data) => {
    try {
      frames.push(JSON.parse(String(data)) as QueueFrame);
    } catch {
      // ignore non-JSON frames
    }
  });
  ws.send(JSON.stringify(message));
  const deadline = Date.now() + 8_000;
  while (
    Date.now() < deadline &&
    !frames.some(
      (frame) =>
        frame.type === "error" ||
        (frame.type === "queue" && (frame.state === "waiting" || frame.state === "matched")),
    )
  ) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  ws.close();
  return frames;
}

test("non-beta hub hides Ranked, keeps Casual queue and private rooms working", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, {
    storageState: NON_BETA_AUTH_STATE_PATH,
    viewport: { width: 1440, height: 900 },
  });
  await initOnlineContext(context);
  try {
    const page = await context.newPage();
    await page.goto("/online?mode=ranked");
    await expect(page.getByTestId("online-hub")).toBeVisible();
    await expect(page.getByTestId("mode-ranked")).toHaveCount(0);
    await expect(page.getByTestId("mode-casual")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quick-match")).toContainText("Find Casual match");

    await page.getByTestId("quick-match").click();
    await expect(page.getByTestId("queue-status")).toContainText("Casual");
    await expect(page.getByTestId("queue-panel")).toHaveAttribute("data-queue-kind", "casual");
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("quick-match")).toBeVisible();

    await openPrivateRoom(page);
    await page.getByTestId("online-create-name").fill("New Player");
    await page.getByTestId("online-create").click();
    await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(page.getByTestId("online-lobby")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("server rejects ranked queue for non-beta and keeps casual; beta keeps ranked", async () => {
  const newToken = await accessTokenFor(E2E_NON_BETA_EMAIL);
  const betaToken = await accessTokenFor(E2E_PLAYER_EMAIL);

  const rankedBlocked = await sendWsMessage({
    type: "queue",
    v: 1,
    action: "join",
    mode: "ranked",
    name: "New Player",
    authToken: newToken,
  });
  expect(
    rankedBlocked.find((frame) => frame.type === "error"),
    "non-beta ranked rejection",
  ).toMatchObject({
    type: "error",
    code: "not_allowed",
    message: "Ranked isn't available yet.",
  });
  expect(rankedBlocked.some((frame) => frame.type === "queue")).toBe(false);

  const casualAllowed = await sendWsMessage({
    type: "queue",
    v: 1,
    action: "join",
    mode: "casual",
    name: "New Player",
    authToken: newToken,
  });
  const casualWaiting = casualAllowed.find(
    (frame) => frame.type === "queue" && frame.state === "waiting",
  );
  expect(casualWaiting, "non-beta casual waiting").toMatchObject({ mode: "casual" });
  expect(casualWaiting).not.toHaveProperty("rating");

  const rankedBeta = await sendWsMessage({
    type: "queue",
    v: 1,
    action: "join",
    mode: "ranked",
    name: "Player One",
    authToken: betaToken,
  });
  const betaWaiting = rankedBeta.find(
    (frame) => frame.type === "queue" && frame.state === "waiting",
  );
  expect(betaWaiting, "beta ranked waiting").toMatchObject({ mode: "ranked" });
  expect(betaWaiting).toMatchObject({ rating: { rating: 1500 } });

  const blockedProfile = await fetch(`${fixture.httpUrl}/ranked/me`, {
    headers: { Authorization: `Bearer ${newToken}` },
  });
  expect(blockedProfile.status).toBe(403);
  expect(await blockedProfile.json()).toEqual({
    error: "beta_required",
    message: "This feature is coming soon.",
  });
  const betaProfile = await fetch(`${fixture.httpUrl}/ranked/me`, {
    headers: { Authorization: `Bearer ${betaToken}` },
  });
  expect(betaProfile.status).toBe(200);
  expect(await betaProfile.json()).toMatchObject({ rating: 1500 });

  const casualBeta = await sendWsMessage({
    type: "queue",
    v: 1,
    action: "join",
    mode: "casual",
    name: "Player One",
    authToken: betaToken,
  });
  const betaCasualWaiting = casualBeta.find(
    (frame) => frame.type === "queue" && frame.state === "waiting",
  );
  expect(betaCasualWaiting, "beta casual waiting").toMatchObject({ mode: "casual" });
  expect(betaCasualWaiting, "beta casual waiting leaked ranked rating").not.toHaveProperty(
    "rating",
  );
});

test("beta account still sees Ranked in the hub and enters the ranked queue", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, {
    storageState: AUTH_STATE_PATH,
    viewport: { width: 1440, height: 900 },
  });
  await initOnlineContext(context);
  try {
    const page = await context.newPage();
    await page.goto("/online?mode=ranked");
    await expect(page.getByTestId("mode-ranked")).toBeVisible();
    await expect(page.getByTestId("mode-ranked")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quick-match")).toContainText("Find Ranked match");
    await page.getByTestId("quick-match").click();
    await expect(page.getByTestId("queue-status")).toContainText("Ranked");
    await expect(page.getByTestId("queue-panel")).toHaveAttribute("data-queue-kind", "ranked");
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("quick-match")).toBeVisible();
  } finally {
    await context.close();
  }
});
