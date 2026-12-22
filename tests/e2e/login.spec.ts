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

test("shell links to the full-bleed login screen and back home", async ({ page }) => {
  await page.goto("/");
  const entry = page.locator("a:visible", { hasText: /^(Sign in|You)$/ }).first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/login(\?.*)?$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("site-header")).toHaveCount(0);
  await expect(page.getByTestId("site-footer")).toHaveCount(0);
  await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);

  await page.getByTestId("login-back").click();
  await expect(page).toHaveURL(/\/$/);
  // #1043: guests are back on the public landing, without the workspace shell.
  await expect(page.getByTestId("public-landing")).toBeVisible();
  await expect(page.getByTestId("site-header")).toHaveCount(0);
});

test("login starts empty with the disabled primary and focuses the email", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByTestId("login-email")).toBeFocused();
  const submit = page.getByTestId("login-submit");
  await expect(submit).toBeDisabled();
  await expect(submit).toContainText("Sign in to the archive");
  await expect(page.getByTestId("login-mode-signin")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("login-guest")).toHaveCount(0);
  await expect(page.getByTestId("login-back")).toHaveAttribute("href", "/");

  await page.getByTestId("login-email").fill("marco@riftbound.gg");
  await expect(submit).toBeDisabled();
  await page.getByTestId("login-password").fill("correcthorse");
  await expect(submit).toBeEnabled();
});

test("account mode tablist follows arrow keys, Home/End and keeps only the active tab in Tab order", async ({
  page,
}) => {
  await page.goto("/login");
  // O efeito de mount foca o e-mail; esperar por ele garante que a hidratação
  // terminou antes de exercitar o teclado do tablist (evita flake sob carga, #1226).
  await expect(page.getByTestId("login-email")).toBeFocused();
  const signin = page.getByTestId("login-mode-signin");
  const create = page.getByTestId("login-mode-create");

  await signin.focus();
  await page.keyboard.press("ArrowRight");
  await expect(create).toBeFocused();
  await expect(create).toHaveAttribute("aria-selected", "true");
  await expect(signin).toHaveAttribute("aria-selected", "false");
  await expect(page.getByRole("heading", { level: 1, name: "Create account" })).toBeVisible();

  await page.keyboard.press("ArrowLeft");
  await expect(signin).toBeFocused();
  await expect(signin).toHaveAttribute("aria-selected", "true");
  await expect(create).toHaveAttribute("aria-selected", "false");

  await page.keyboard.press("ArrowLeft");
  await expect(create).toBeFocused();
  await expect(create).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Home");
  await expect(signin).toBeFocused();
  await expect(signin).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("End");
  await expect(create).toBeFocused();
  await expect(create).toHaveAttribute("aria-selected", "true");

  await signin.focus();
  await page.keyboard.press("Enter");
  await expect(signin).toHaveAttribute("aria-selected", "true");
  await expect(signin).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByTestId("login-email")).toBeFocused();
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
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("public-landing")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  } else {
    await page.goto("/account");
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await expect(page.getByTestId("account-screen")).toContainText("player@riftbound.gg");
    await page.getByTestId("account-sign-out").click();
    await expect(page).toHaveURL(/\/$/);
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
  if (!isMobile(page)) {
    await expect(page.getByTestId("shell-account")).toHaveCount(0);
    await expect(page.getByTestId("public-landing")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  } else {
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

test("create account confirms by email, rejects duplicates and signs up with a session", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByTestId("login-mode-create").click();
  await expect(page.getByRole("heading", { level: 1, name: "Create account" })).toBeVisible();
  await expect(page.getByTestId("login-mode-create")).toHaveAttribute("aria-selected", "true");

  await fillValidForm(page, `confirm-${Date.now()}-${Math.random()}@riftbound.gg`);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-notice")).toContainText(
    "Check your email to confirm your account",
  );
  await expect(page.getByTestId("login-notice-cta")).toHaveAttribute("href", "/");

  await fillValidForm(page, "player@riftbound.gg");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-auth-error")).toContainText(
    "An account with this email already exists. Sign in instead.",
  );

  const email = `new-${Date.now()}-${Math.random()}@riftbound.gg`;
  await fillValidForm(page, email);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
  if (!isMobile(page)) {
    await expect(page.getByTestId("shell-account")).toContainText(email);
  }
  await page.goto("/account");
  await expect(page.getByTestId("account-screen")).toContainText(email);
  await page.getByTestId("account-sign-out").click();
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

test("art panel stacks five real cards on desktop and becomes a compact band on phone", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page.getByText("1113")).toBeVisible();
  await expect(page.getByText("starter decks")).toBeVisible();
  await expect(page.getByText("One account for every mode")).toBeVisible();
  const art = page.getByTestId("login-art");
  if (isMobile(page)) {
    await expect(art).toBeHidden();
    await expect(page.getByTestId("login-screen").getByRole("complementary")).toBeVisible();
  } else {
    await expect(art).toBeVisible();
    const cards = art.locator('[data-testid="login-art-card"]');
    await expect(cards).toHaveCount(5);
    for await (const card of await cards.all()) {
      await expect(card).toBeVisible();
    }
  }
});

test("login has no horizontal overflow and every interactive target is at least 44px", async ({
  page,
}) => {
  await page.goto("/login");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const targets = page.locator(
    '[data-testid="login-screen"] a, [data-testid="login-screen"] button, [data-testid="login-screen"] label:has(input)',
  );
  const count = await targets.count();
  expect(count).toBeGreaterThan(8);
  for (let i = 0; i < count; i++) {
    const target = targets.nth(i);
    if (!(await target.isVisible())) continue;
    const box = (await target.boundingBox())!;
    expect(box.height, `target ${i}`).toBeGreaterThanOrEqual(44);
    expect(box.width, `target ${i}`).toBeGreaterThanOrEqual(44);
  }

  await page.getByTestId("login-forgot").click();
  await expect(page.getByTestId("login-notice")).toBeVisible();
  const cta = (await page.getByTestId("login-notice-cta").boundingBox())!;
  expect(cta.height).toBeGreaterThanOrEqual(44);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
