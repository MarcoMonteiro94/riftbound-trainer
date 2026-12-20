import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openMenu, openSetup, passSetup } from "./helpers";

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
  await expect(page.getByRole("heading", { name: "First match with tips" })).toBeVisible();
});

test("Play vs Bot opens /practice against the bot", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("seed")).toMatch(/^\d+$/);
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openSetup(page);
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
  await openSetup(page);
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
    await expect(page.getByRole("link", { name: `Play ${name}` })).toBeVisible();
  }
  await page.getByRole("link", { name: "Play Annie – Dark Child" }).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p1")).toBe("annie");
  expect(url.searchParams.get("p2")).toBe("garen");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openSetup(page);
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
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("garen");

  await page.getByLabel("Player 1 deck").selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await openMenu(page);
  await expect(page.getByTestId("setup-toggle")).toHaveAttribute("aria-expanded", "false");
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("annie");
  await page.goto("/play");
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=annie/);
});

test("the tutorial CTA opens an Easy bot match with tips cleared", async ({ page }) => {
  await page.goto("/play");
  await page.evaluate(() =>
    window.localStorage.setItem(
      "riftbound.seenTips",
      JSON.stringify(["mulligan", "ready", "firstMain", "firstChain", "firstScoring"]),
    ),
  );
  const block = page.getByTestId("tutorial-block");
  await expect(block).toBeVisible();
  await expect(block).toContainText("First match with tips");
  await page.getByRole("link", { name: "Start first match" }).click();
  await expect(page).toHaveURL(/\/practice\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("level")).toBe("facil");
  expect(url.searchParams.get("p1")).toBe("annie");
  expect(url.searchParams.get("p2")).toBe("garen");
  expect(await page.evaluate(() => localStorage.getItem("riftbound.seenTips"))).toBeNull();
  // #606: against the bot the match opens with the battlefield pick.
  await passSetup(page);
  // #535: the tip shows as a card or, with no room beside its zone, as a chip.
  await expect(page.locator('[data-testid="coach-mark"] [data-shown="true"]')).toBeVisible();
  await expect(page.getByTestId("onboarding-tip")).toContainText("Opening hand");
  await openSetup(page);
  await expect(
    page.getByRole("group", { name: "Bot difficulty" }).getByRole("button", { name: "Easy" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the tutorial block becomes Replay first match after a completed match", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
  await page.goto("/play");
  const block = page.getByTestId("tutorial-block");
  await expect(block).toContainText("Replay the first match");
  const replay = page.getByRole("link", { name: "Replay first match" });
  await expect(replay).toBeVisible();
  await expect(page.getByRole("link", { name: "Start first match" })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const url = new URL((await replay.getAttribute("href"))!, "http://x");
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("level")).toBe("facil");
});

test("/practice has a way back to /play", async ({ page }) => {
  await page.goto("/practice?seed=1&setup=auto");
  // On a phone the header's Play link yields to Leave in the board rail (#504).
  const back = page
    .getByRole("link", { name: /^(Play|Leave)$/ })
    .filter({ visible: true })
    .first();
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

test("the match setup panel carries opponent deck, level and First Player into the match", async ({
  page,
}) => {
  await page.goto("/play");
  const setup = page.getByTestId("prematch");
  await expect(setup).toBeVisible();
  await setup.getByLabel("Opponent deck").selectOption("surprise");
  await setup.getByRole("button", { name: "Master", exact: true }).click();
  await setup.getByRole("button", { name: "Bot", exact: true }).click();
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p2")).toBeTruthy(); // any playable deck (starter or saved)
  expect(url.searchParams.get("level")).toBe("mestre");
  expect(url.searchParams.get("first")).toBe("p2");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Online 1v1 card is available, opens /online and has no dead space", async ({ page }) => {
  await page.goto("/play");
  const online = page.getByTestId("mode-online");
  await expect(online).toBeVisible();
  await expect(online).not.toContainText("Coming soon");
  await expect(online).not.toContainText("Not available yet");
  const cta = online.getByRole("link", { name: "Play online" });
  await expect(cta).toHaveAttribute("href", "/online");
  const box = await cta.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  if (!isMobile(page)) {
    // Card height tracks its content: the CTA sits right under the text block.
    const gap = await online.evaluate((el) => {
      const main = el.querySelector("[class*=modeMain]")!.getBoundingClientRect();
      const cta = el.querySelector("[class*=modeCta]")!.getBoundingClientRect();
      return cta.top - main.bottom;
    });
    expect(gap).toBeLessThan(32);
  }
  await cta.click();
  await expect(page).toHaveURL(/\/online$/);
  await expect(page.getByTestId("quick-match")).toBeVisible();
  await expect(page.getByRole("button", { name: "Find Casual match" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
