/**
 * E2E #1362: uma pessoa entra na fila Casual e joga contra uma persona; o admin
 * vê a mesa na lista ao vivo, assiste, e quando ela acaba volta para a lista,
 * que já a mostra em Recent matches. Sem estado injetado.
 */
import { expect, test } from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import { AUTH_STATE_PATH } from "../support/auth-state";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.skip(!process.env.DATABASE_URL, "the site reads the tables from Postgres");

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: {
      ONLINE_PERSONAS: "1",
      ONLINE_PERSONA_TABLES: "0",
      ONLINE_PERSONA_WAIT_MIN_MS: "150",
      ONLINE_PERSONA_WAIT_MAX_MS: "150",
      ONLINE_PERSONA_TURN_TIME_SCALE: "0.01",
    },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test("admin watches a live table and sees it move to Recent matches", async ({ browser }) => {
  test.setTimeout(120_000);
  const player = await (await newAuthedContext(browser)).newPage();
  const admin = await (
    await newAuthedContext(browser, { storageState: AUTH_STATE_PATH })
  ).newPage();

  await player.goto("/online");
  await player.getByTestId("quick-match").click();
  await expect(player).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, { timeout: 20_000 });
  await expect(player.getByTestId("match-table")).toBeVisible();
  const code = player.url().split("/").pop()!;

  await admin.goto("/admin/personas");
  const row = admin.locator(`[data-testid="live-table"][data-code="${code}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).toContainText("Casual");
  await expect(row).toContainText(/Setup|Turn \d+/, { timeout: 20_000 });
  await expect(row.getByText(/^Started /)).toBeVisible();

  await row.getByRole("link", { name: /^Watch / }).click();
  await expect(admin).toHaveURL(`/online/watch/${code}`);
  await expect(admin.getByTestId("spectator-table")).toBeVisible({ timeout: 20_000 });

  // A pessoa concede: a mesa acaba na frente do admin.
  await clickHeaderButton(player, "Concede");
  await player.getByRole("button", { name: "Concede game" }).click();
  await expect(admin.getByTestId("watch-result")).toBeVisible({ timeout: 20_000 });
  await admin.getByRole("link", { name: "Back to live matches" }).click();

  await expect(admin).toHaveURL("/admin/personas");
  await expect(row).toHaveCount(0, { timeout: 20_000 });
  const recent = admin.getByTestId("recent-match").first();
  await expect(recent).toContainText("Concede", { timeout: 20_000 });
});
