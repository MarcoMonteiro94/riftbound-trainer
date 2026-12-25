import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openMenu, openSetup, pinOneGame } from "./helpers";
import {
  chooseDeck,
  chooseMatchOptions,
  chooseMode,
  chooseOpponentDeck,
  deckTile,
  dismissFirstTimeNotice,
  goButton,
  goParams,
  modeTab,
  openDeckWindow,
  openPlay,
} from "./support/play";

test.beforeEach(({ page }) => pinOneGame(page));

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const playVsBot = (page: Page) => page.getByRole("link", { name: "Play vs Bot" });

test("/play is reachable from the shell and shows the four modes", async ({ page }) => {
  await page.goto("/");
  const scope = isMobile(page)
    ? page.getByTestId("mobile-tab-bar")
    : page.getByTestId("site-sidebar");
  await scope.getByRole("link", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole("heading", { level: 1, name: "Play" })).toBeAttached();
  for (const name of ["Online", "Friend", "Bot", "Same device"] as const) {
    await expect(modeTab(page, name)).toBeVisible();
  }
  await expect(modeTab(page, "Online")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("play-you")).toBeVisible();
  await expect(page.getByTestId("play-opponent")).toContainText("Another player");
});

test("Play vs Bot opens /practice against the bot", async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Bot");
  await playVsBot(page).click();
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

test("Same device opens /practice with both seats on screen", async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Same device");
  await page.getByRole("link", { name: "Start game" }).click();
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

test("starter decks use the real deck names and start a valid practice match", async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Bot");
  const deckWindow = await openDeckWindow(page);
  await deckWindow.getByRole("button", { name: "Starter", exact: true }).click();
  await expect(deckTile(page, "annie")).toContainText("Annie, Dark Child");
  await expect(deckTile(page, "garen")).toContainText("Garen, Might of Demacia");
  await deckTile(page, "annie").click();
  await chooseOpponentDeck(page, "garen");
  await playVsBot(page).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p1")).toBe("annie");
  expect(url.searchParams.get("p2")).toBe("garen");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("annie");
  await expect(page.getByLabel("Player 2 deck")).toHaveValue("garen");
});

test("the chosen deck and mode come back and are carried into /practice", async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Bot");
  await chooseDeck(page, "garen");
  await expect(playVsBot(page)).toHaveAttribute("href", /p1=garen/);
  await page.reload();
  await expect(modeTab(page, "Bot")).toHaveAttribute("aria-pressed", "true");
  await expect(playVsBot(page)).toHaveAttribute("href", /p1=garen/);
  await playVsBot(page).click();
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("garen");

  await page.getByLabel("Player 1 deck").selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await openMenu(page);
  await expect(page.getByTestId("setup-toggle")).toHaveAttribute("aria-expanded", "false");
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck")).toHaveValue("annie");
  await openPlay(page);
  await expect(playVsBot(page)).toHaveAttribute("href", /p1=annie/);
});

test("first visit: the tutorial holds the gold button and Play stays neutral", async ({ page }) => {
  await openPlay(page);
  const notice = page.getByTestId("guided-tutorial");
  await expect(notice).toContainText("First time");
  await expect(notice.getByRole("link", { name: "Start tutorial" })).toHaveAttribute(
    "href",
    "/tutorial",
  );
  await expect(notice.getByRole("link", { name: "Start tutorial" })).toHaveClass(/btn-primary/);
  await expect(goButton(page)).toHaveClass(/btn-secondary/);
  await expect(page.getByTestId("play-hub").locator(".btn-primary:visible")).toHaveCount(1);

  await dismissFirstTimeNotice(page);
  await expect(goButton(page)).toHaveClass(/btn-primary/);
  await page.reload();
  await expect(page.getByTestId("play-hub")).toBeVisible();
  await expect(page.getByTestId("guided-tutorial")).toHaveCount(0);
  await expect(page.getByTestId("guided-tutorial-cta")).toHaveText("Tutorial");
});

test("after a finished match the first-time notice is gone and Play is gold", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
  await openPlay(page);
  await expect(page.getByTestId("guided-tutorial")).toHaveCount(0);
  await expect(page.getByTestId("guided-tutorial-cta")).toHaveAttribute("href", "/tutorial");
  await expect(goButton(page)).toHaveClass(/btn-primary/);
  await expect(page.getByTestId("play-hub").locator(".btn-primary:visible")).toHaveCount(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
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
  await expect(page.getByTestId("play-hub")).toBeVisible();
});

test("no overflow and every control is at least 44px on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  await openPlay(page);
  for (const name of ["Online", "Friend", "Bot", "Same device"] as const) {
    await chooseMode(page, name);
    expect(await overflow(page), name).toBeLessThanOrEqual(0);
    const targets = page.locator(
      "main a, main button:not([disabled]), main input, main [role='button']",
    );
    const count = await targets.count();
    expect(count).toBeGreaterThan(4);
    for (let i = 0; i < count; i++) {
      const target = targets.nth(i);
      if (!(await target.isVisible())) continue;
      const box = (await target.boundingBox())!;
      expect(
        box.height,
        `${name}: ${(await target.getAttribute("aria-label")) ?? (await target.textContent()) ?? ""}`,
      ).toBeGreaterThanOrEqual(44);
    }
  }
});

test("bot level, who goes first and Surprise me carry into the match", async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Bot");
  await chooseOpponentDeck(page, "surprise");
  await expect(page.getByTestId("play-opponent")).toContainText("Bot with a surprise deck");
  await chooseMatchOptions(page, { level: "Master", first: "Bot" });
  const params = await goParams(page);
  expect(params.get("p2")).toBeTruthy(); // any playable deck (starter, tournament or saved)
  expect(params.get("level")).toBe("mestre");
  expect(params.get("first")).toBe("p2");
  await playVsBot(page).click();
  await expect(page).toHaveURL(/\/practice\?.*seed=\d+/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p2")).toBe(params.get("p2"));
  expect(url.searchParams.get("level")).toBe("mestre");
  expect(url.searchParams.get("first")).toBe("p2");
  await expect(page.getByTestId("match-table")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("Find Casual match searches on the table without leaving /play", async ({ page }) => {
  // O socket abre e ninguém responde: a mesa fica em "Connecting", sem servidor online.
  await page.routeWebSocket(/\/ws(\?|$)/, () => {});
  await openPlay(page);
  const go = page.getByRole("button", { name: "Find Casual match" });
  const box = (await go.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  await go.click();
  await expect(page.getByTestId("search-name")).toBeVisible();
  await expect(page).toHaveURL(/\/play$/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
