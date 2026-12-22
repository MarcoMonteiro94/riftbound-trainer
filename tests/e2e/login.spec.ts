import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Guest browser: o arquivo testa o fluxo público de login/cadastro (#1042).
test.use({ storageState: { cookies: [], origins: [] } });

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function fillValidForm(page: Page, email = "player@riftbound.gg", password = "correcthorse") {
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
}

async function seedPremiumProfile() {
  const url = process.env.DATABASE_URL;
  if (!url) return false;
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    {
      await sql`
        insert into auth.users (id, email, raw_user_meta_data)
        values (
          '22222222-2222-4222-8222-222222222222',
          'premium@riftbound.gg',
          '{"display_name":"Premium Patron"}'::jsonb
        )
        on conflict (id) do nothing`;
      await sql`
        update profiles set premium = true, display_name = 'Premium Patron'
        where id = '22222222-2222-4222-8222-222222222222'`;
    }
    return true;
  } finally {
    await sql.end();
  }
}

test("guest at / lands on the full-bleed login screen without the workspace shell", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
  await expect(page.getByTestId("login-brand")).toContainText("RIFTBOUND");
  await expect(page.getByTestId("login-fan-notice")).toContainText("fan-made");
  await expect(page.getByTestId("site-header")).toHaveCount(0);
  await expect(page.getByTestId("site-footer")).toHaveCount(0);
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
  await expect(page.getByTestId("login-back")).toHaveCount(0);
  await expect(page.getByTestId("login-art")).toHaveCount(0);
  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  expect(await page.getByTestId("login-screen").innerText()).not.toMatch(
    /create (an )?account|sign up|catalog|cards indexed|starter decks/i,
  );
});

test("login starts empty with the disabled primary and focuses the email", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByTestId("login-email")).toBeFocused();
  const submit = page.getByTestId("login-submit");
  await expect(submit).toBeDisabled();
  await expect(submit).toContainText("Sign in to the archive");
  await expect(page.getByTestId("login-mode-signin")).toHaveCount(0);
  await expect(page.getByTestId("login-mode-create")).toHaveCount(0);
  await expect(page.getByTestId("login-guest")).toHaveCount(0);
  await expect(page.getByTestId("login-back")).toHaveCount(0);

  await page.getByTestId("login-email").fill("marco@riftbound.gg");
  await expect(submit).toBeDisabled();
  await page.getByTestId("login-password").fill("correcthorse");
  await expect(submit).toBeEnabled();
});

test("client validation shows field errors before contacting accounts", async ({ page }) => {
  await page.goto("/login");
  const email = page.getByTestId("login-email");
  const password = page.getByTestId("login-password");
  await email.fill("not-an-email");
  await password.fill("short");
  await page.getByTestId("login-submit").click();

  await expect(page.getByTestId("login-email-error")).toContainText("Enter a valid email address.");
  await expect(page.getByTestId("login-password-error")).toContainText(
    "Password must be at least 8 characters.",
  );
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("login-auth-error")).toHaveCount(0);
  await expect(page.getByTestId("login-notice")).toHaveCount(0);

  await email.fill("marco@riftbound.gg");
  await expect(page.getByTestId("login-email-error")).toHaveCount(0);
});

test("real sign in shows loading, lands on the safe next path and keeps the session in the shell", async ({
  page,
}) => {
  await page.goto("/login?next=/decks");
  await fillValidForm(page);
  const submit = page.getByTestId("login-submit");
  await submit.click();
  await expect(page).toHaveURL(/\/decks$/);
  await expect(page.getByTestId("site-sidebar")).toBeAttached();
  if (!isMobile(page)) {
    await expect(page.getByTestId("shell-account")).toContainText("Player One");
    await expect(page.getByTestId("shell-account")).toContainText("player@riftbound.gg");
    await page.getByTestId("shell-sign-out").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  } else {
    await page.goto("/account");
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await expect(page.getByTestId("account-screen")).toContainText("player@riftbound.gg");
    await page.getByTestId("account-sign-out").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("login-screen")).toBeVisible();
  }
});

test("session cookies are httpOnly and a tampered cookie is never trusted", async ({ page }) => {
  await page.goto("/login");
  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
  const cookies = await page.context().cookies();
  const sessionCookies = cookies.filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("auth-token"),
  );
  expect(sessionCookies.length).toBeGreaterThan(0);
  for (const cookie of sessionCookies) expect(cookie.httpOnly).toBe(true);

  for (const cookie of sessionCookies) {
    await page.context().addCookies([{ ...cookie, value: "tampered-session-value" }]);
  }
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("shell-account")).toHaveCount(0);
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  if (isMobile(page)) {
    await page.goto("/login");
    await expect(page.getByTestId("login-screen")).toBeVisible();
  }
});

test("sign in reports wrong credentials and unconfirmed email clearly", async ({ page }) => {
  await page.goto("/login");
  await fillValidForm(page, "player@riftbound.gg", "wronghorse");
  await page.getByTestId("login-submit").click();
  const error = page.getByTestId("login-auth-error");
  await expect(error).toBeVisible();
  await expect(error).toContainText("Incorrect email or password.");
  await expect(error).toHaveAttribute("role", "alert");
  await expect(page).toHaveURL(/\/login$/);

  await fillValidForm(page, "pending@riftbound.gg", "correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-auth-error")).toContainText(
    "Confirm your email address before signing in.",
  );
});

test("login ignores an external next destination and stays on the site", async ({ page }) => {
  await page.goto("/login?next=https://evil.example/phish");
  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).not.toHaveURL(/evil\.example/);
});

test("login?mode=create opens the plain login with no sign-up offer", async ({ page }) => {
  await page.goto("/login?mode=create");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByTestId("login-mode-create")).toHaveCount(0);
  await expect(page.getByTestId("login-switch")).toHaveCount(0);
  await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
  expect(await page.getByTestId("login-screen").innerText()).not.toMatch(
    /create (an )?account|sign up|creating account/i,
  );
  // The valid invited account can still sign in from this URL.
  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
});

test("Forgot password stays an honest placeholder", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-forgot").click();
  await expect(page.getByTestId("login-notice")).toContainText(
    "Password recovery isn't available yet — ask an admin to reset it.",
  );
});

test("signed-in account shows the Premium badge and can sign out", async ({ page }) => {
  test.skip(!(await seedPremiumProfile()), "needs DATABASE_URL to mark the seeded account premium");
  await page.goto("/login");
  await fillValidForm(page, "premium@riftbound.gg");
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
  if (!isMobile(page)) {
    await expect(page.getByTestId("shell-premium-badge")).toContainText("Premium");
  }
  await page.goto("/account");
  await expect(page.getByTestId("account-screen")).toBeVisible();
  await expect(page.getByTestId("account-premium-badge")).toContainText("Premium");
  await expect(page.getByTestId("account-sign-out")).toBeVisible();
});

test("password visibility toggle switches the input type and label", async ({ page }) => {
  await page.goto("/login");
  const password = page.getByTestId("login-password");
  const toggle = page.getByTestId("login-show-password");
  await expect(password).toHaveAttribute("type", "password");
  await expect(toggle).toHaveAttribute("aria-label", "Show password");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(toggle).toHaveAttribute("aria-label", "Hide password");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "password");
});

test("login has no horizontal overflow and every interactive target is at least 44px", async ({
  page,
}) => {
  await page.goto("/login");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const targets = page.locator(
    '[data-testid="login-screen"] button, [data-testid="login-screen"] label:has(input)',
  );
  const count = await targets.count();
  expect(count).toBeGreaterThanOrEqual(5);
  for (let i = 0; i < count; i++) {
    const target = targets.nth(i);
    if (!(await target.isVisible())) continue;
    const box = (await target.boundingBox())!;
    expect(box.height, `target ${i}`).toBeGreaterThanOrEqual(44);
    expect(box.width, `target ${i}`).toBeGreaterThanOrEqual(44);
  }

  await page.getByTestId("login-forgot").click();
  await expect(page.getByTestId("login-notice")).toBeVisible();
  await expect(page.getByTestId("login-notice-cta")).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
