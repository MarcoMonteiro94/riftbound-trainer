import { expect, test, type Page } from "@playwright/test";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("/play is reachable from the shell and shows the mode cards", async ({ page }) => {
  await page.goto("/");
  const scope = isMobile(page)
    ? page.getByTestId("mobile-tab-bar")
    : page.getByTestId("site-sidebar");
  await scope.getByRole("link", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole("heading", { level: 1, name: "Choose your mode" })).toBeVisible();
  for (const name of ["Play vs Bot", "Practice · Hot-seat", "Starter decks", "Online 1v1"]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "New to Riftbound?" })).toBeVisible();
});

test("Play vs Bot opens /practice against the bot", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("seed")).toMatch(/^\d+$/);
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByRole("button", { name: "Bot", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("bot-status")).toBeVisible();
});

test("Practice hot-seat opens /practice with both seats on screen", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("link", { name: "Start hot-seat practice" }).click();
  await expect(page).toHaveURL(/\/practice\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("vs")).toBe("hotseat");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hot-seat", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("starter shortcuts use the real deck names and start a valid practice match", async ({
  page,
}) => {
  await page.goto("/play");
  for (const name of ["Annie – Dark Child", "Garen – Might of Demacia"]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  await page.getByRole("link", { name: "Play Annie – Dark Child" }).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p1")).toBe("annie");
  expect(url.searchParams.get("p2")).toBe("garen");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("annie");
  await expect(page.getByLabel("Player 2 deck")).toHaveValue("garen");
});

test("equipping a deck is remembered and carried into /practice", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("button", { name: "Equip Garen – Might of Demacia" }).click();
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=garen/);
  await page.reload();
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=garen/);
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("garen");

  await page.getByLabel("Player 1 deck").selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("annie");
  await page.goto("/play");
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=annie/);
});

test("/practice has a way back to /play", async ({ page }) => {
  await page.goto("/practice?seed=1");
  const back = page.getByTestId("match-header").getByRole("link", { name: "Play" });
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute("href", "/play");
  await back.click();
  await page.getByRole("button", { name: "Leave match" }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole("heading", { level: 1, name: "Choose your mode" })).toBeVisible();
});

test("no overflow and every CTA/deck control is at least 44px on a phone", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  await page.goto("/play");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const targets = page.locator(
    "main a, main button:not([disabled]), main select, main [role='button']",
  );
  const count = await targets.count();
  expect(count).toBeGreaterThan(4);
  for (let i = 0; i < count; i++) {
    const target = targets.nth(i);
    if (!(await target.isVisible())) continue;
    const box = (await target.boundingBox())!;
    expect(
      box.height,
      (await target.getAttribute("aria-label")) ?? (await target.textContent()) ?? "",
    ).toBeGreaterThanOrEqual(44);
  }
});
