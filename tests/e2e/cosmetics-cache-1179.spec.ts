import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

const PREMIUM_ID = "22222222-2222-4222-8222-222222222222";

async function db(): Promise<postgres.Sql | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return postgres(url, { max: 1, onnotice: () => {} });
}

async function seedPremiumProfile(sql: postgres.Sql) {
  await sql`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${PREMIUM_ID}, 'premium@riftbound.gg', '{"display_name":"Premium Patron"}'::jsonb)
    on conflict (id) do nothing`;
  await sql`
    update profiles
    set premium = true, display_name = 'Premium Patron'
    where id = ${PREMIUM_ID}`;
}

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);
}

test.describe("/cosmetics cache (#1179)", () => {
  test("serves the authenticated page and RSC payloads private and no-store, assets immutable", async ({
    page,
  }) => {
    for (const path of [
      "/cosmetics/playmats/playmat-archive-gold.svg",
      "/cosmetics/cardbacks/cardback-archive-gold.svg",
    ]) {
      const response = await page.context().request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["cache-control"], path).toBe("public, max-age=31536000, immutable");
    }
    if (!COSMETICS_ENABLED) return;

    await signIn(page, "player@riftbound.gg");

    for (const [path, headers] of [
      ["/cosmetics", {}],
      ["/cosmetics?picker=playmat", {}],
      ["/cosmetics?picker=playmat&_rsc=1179", { RSC: "1" }],
    ] as const) {
      const response = await page.context().request.get(path, {
        headers,
        failOnStatusCode: false,
      });
      expect(response.status(), path).toBe(200);
      const cacheControl = response.headers()["cache-control"] ?? "";
      expect(cacheControl, path).toMatch(/private/i);
      expect(cacheControl, path).toMatch(/no-store/i);
      expect(cacheControl, path).not.toMatch(/public|immutable|max-age=31536000/i);
    }
  });

  test("after logout or an account switch /cosmetics never shows the previous account", async ({
    page,
  }) => {
    test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");
    const sql = await db();
    test.skip(sql === null, "needs DATABASE_URL for the premium profile");
    await seedPremiumProfile(sql!);
    try {
      await signIn(page, "premium@riftbound.gg");
      await page.goto("/cosmetics");
      await expect(page.getByTestId("cosmetics-account-chip")).toHaveAttribute(
        "data-account",
        "premium",
      );
      await expect(page.getByTestId("cosmetics-account-chip")).toContainText("Premium Patron");
      await expect(page.getByTestId("cosmetics-account-chip")).toContainText("Premium active");
      await page.reload();
      await expect(page.getByTestId("cosmetics-account-chip")).toContainText("Premium Patron");
      await expect(page.getByTestId("cosmetics-account-chip")).toContainText("Premium active");

      await page.goto("/account");
      await page.getByTestId("account-sign-out").click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByTestId("login-screen")).toBeVisible();
      await expect
        .poll(async () =>
          (await page.context().cookies()).some(
            (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
          ),
        )
        .toBe(false);

      await page.goto("/cosmetics");
      await expect(page).toHaveURL(/\/login\?next=%2Fcosmetics$/);
      await expect(page.getByTestId("login-screen")).toBeVisible();
      await expect(page.locator("body")).not.toContainText("premium@riftbound.gg");

      await signIn(page, "player@riftbound.gg");
      await page.goto("/cosmetics");
      await expect(page.getByTestId("cosmetics-screen")).toBeVisible();
      await expect(page.getByTestId("cosmetics-account-chip")).toHaveAttribute(
        "data-account",
        "free",
      );
      await expect(page.getByTestId("cosmetics-account-chip")).toContainText("Player One");
      await expect(page.locator("body")).not.toContainText("premium@riftbound.gg");
      await expect(page.locator("body")).not.toContainText("Premium Patron");
      await expect(page.locator("body")).not.toContainText("Premium active");
    } finally {
      await sql!.end();
    }
  });
});
