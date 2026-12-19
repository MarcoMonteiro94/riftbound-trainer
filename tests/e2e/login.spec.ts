import { expect, test, type Page } from "@playwright/test";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function fillValidForm(page: Page) {
  await page.getByTestId("login-email").fill("marco@riftbound.gg");
  await page.getByTestId("login-password").fill("correcthorse");
}

test("shell links to the full-bleed login screen and back home", async ({ page }) => {
  await page.goto("/");
  const entry = page.locator("a:visible", { hasText: /^(Sign in|You)$/ }).first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("site-header")).toHaveCount(0);
  await expect(page.getByTestId("site-footer")).toHaveCount(0);
  await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);

  await page.getByTestId("login-back").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("site-header")).toBeVisible();
});

test("login starts empty with the disabled primary and focuses the email", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByTestId("login-email")).toBeFocused();
  const submit = page.getByTestId("login-submit");
  await expect(submit).toBeDisabled();
  await expect(submit).toContainText("Sign in to the archive");
  await expect(page.getByTestId("login-mode-signin")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("login-guest")).toHaveAttribute("href", "/play");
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

  await page.keyboard.press("Space");
  await expect(signin).toHaveAttribute("aria-selected", "true");
  await expect(signin).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(create).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("login-email")).toBeFocused();
});

test("client validation shows field errors before any honest state", async ({ page }) => {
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
  await expect(page.getByTestId("login-notice")).toHaveCount(0);

  await email.fill("marco@riftbound.gg");
  await expect(page.getByTestId("login-email-error")).toHaveCount(0);
});

test("valid submit shows loading then the honest notice with the guest CTA", async ({ page }) => {
  await page.goto("/login");
  await fillValidForm(page);
  const submit = page.getByTestId("login-submit");
  await submit.click();
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await expect(submit).toContainText("Signing in…");

  const notice = page.getByTestId("login-notice");
  await expect(notice).toContainText("Account sign-in isn't connected yet — continue as guest.");
  const cta = page.getByTestId("login-notice-cta");
  await expect(cta).toHaveAttribute("href", "/play");
  await expect(submit).toBeEnabled();
  await cta.click();
  await expect(page).toHaveURL(/\/play$/);
});

test("create account, Google and Forgot password are honest placeholders", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-mode-create").click();
  await expect(page.getByRole("heading", { level: 1, name: "Create account" })).toBeVisible();
  await expect(page.getByTestId("login-mode-create")).toHaveAttribute("aria-selected", "true");
  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-notice")).toContainText(
    "Account creation isn't connected yet — continue as guest.",
  );

  await page.getByTestId("login-google").click();
  await expect(page.getByTestId("login-notice")).toContainText(
    "Google sign-in isn't connected yet — continue as guest.",
  );

  await page.getByTestId("login-forgot").click();
  await expect(page.getByTestId("login-notice")).toContainText(
    "Password recovery isn't connected yet — continue as guest.",
  );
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
  await expect(page.getByText("Local play, no account")).toBeVisible();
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
