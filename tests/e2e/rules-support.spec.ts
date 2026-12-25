import { expect, test, type Page } from "@playwright/test";
import { openSetup, passSetup, pinOneGame } from "./helpers";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";

test.beforeEach(({ page }) => pinOneGame(page));

const annie = STARTER_DECKS[0]!;
const supported = "Unlicensed Armory";
const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const openFilters = async (page: Page) => {
  const toggle = page.getByRole("button", { name: /^Filters/ });
  if (!isMobile(page)) return;
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "true") return;
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};

const tiles = (page: Page) => page.getByTestId("card-tile");

test("library badges and the Playable in trainer filter persist across reload", async ({
  page,
}) => {
  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();
  await expect(page.getByTestId("result-count")).toHaveText("1113");

  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const incinerate = tiles(page).filter({ hasText: "Incinerate" });
  await expect(incinerate.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await expect(incinerate).toHaveAttribute("data-rules-support", "ready");

  await page.getByRole("searchbox", { name: "Search" }).fill("Abandon");
  const abandon = page.locator(`[data-testid="card-tile"][data-card-name="Abandon"]`);
  await expect(abandon.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await expect(abandon).toHaveAttribute("data-rules-support", "ready");

  await page.getByRole("searchbox", { name: "Search" }).fill(supported);
  const armory = page.locator(`[data-testid="card-tile"][data-card-name="${supported}"]`);
  await expect(armory.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await expect(armory).toHaveAttribute("data-rules-support", "ready");

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await openFilters(page);
  await page.getByRole("button", { name: "Trainer-ready", exact: true }).click();
  await expect(page).toHaveURL(/playable=1/);
  await expect(page.getByTestId("active-filters")).toContainText("Trainer-ready");
  await expect(page.getByTestId("result-count")).toHaveText("1113");
  await expect
    .poll(() =>
      tiles(page).evaluateAll(
        (els) =>
          els.length > 0 && els.every((el) => el.getAttribute("data-rules-support") === "ready"),
      ),
    )
    .toBe(true);

  await page.reload();
  await expect(page).toHaveURL(/playable=1/);
  await expect(page.getByTestId("result-count")).toHaveText("1113");
  await expect(page.getByTestId("active-filters")).toContainText("Trainer-ready");
});

test("deck builder adds Unlicensed Armory as Trainer-ready without a support warning", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const name = uniqueName("Support E2E");
  await page.goto("/decks/new");
  await page.getByLabel("Deck name").fill(name);
  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);

  await page.getByRole("searchbox", { name: "Search" }).fill(supported);
  const armory = page
    .getByTestId("catalog")
    .locator(`[data-testid="card-tile"][data-card-name="${supported}"]`);
  await expect(armory.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await armory.getByRole("button", { name: `Add ${supported}` }).click();
  await expect(page.getByTestId("deck-notice")).not.toContainText("no rules script");

  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const incinerate = page
    .getByTestId("catalog")
    .locator('[data-testid="card-tile"][data-card-name="Incinerate"]');
  await expect(incinerate.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await incinerate.getByRole("button", { name: "Add Incinerate" }).click();
  await expect(page.getByTestId("deck-notice")).not.toContainText("no rules script");

  if (isMobile(page)) await page.getByRole("tab", { name: "Deck", exact: true }).click();
  await expect(page.getByTestId("support-summary")).toHaveText("Trainer-ready");

  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a draft.");

  await page.goto("/decks");
  const row = page.getByTestId("deck-row").filter({ hasText: name });
  await expect(row.getByTestId("deck-status")).toHaveText("Draft");
  await expect(row.getByTestId("deck-support")).toHaveText("Trainer-ready");
});

test("import preview lists Unlicensed Armory as supported and still saves a draft", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const name = uniqueName("Import support");
  await page.goto("/decks/import");
  await page
    .getByTestId("import-text")
    .fill(
      `Legend:\n1 ${annie.legend}\n\nChampion:\n1 ${annie.champion}\n\nMain Deck:\n1 ${supported}\n`,
    );
  await expect(page.getByTestId("import-status")).toContainText("Draft");
  await expect(page.getByTestId("import-unsupported")).toHaveCount(0);
  await expect(page.getByTestId("import-unsupported-summary")).toHaveCount(0);

  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a draft.");
  await expect(page.getByTestId("support-summary")).toHaveText("Trainer-ready");
  await expect(page.getByTestId("legality-status")).toContainText("Draft");
});

test("practice deck selector shows no support warning for starters or saved full-support decks", async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Starters are 100% supported: no warning in the deck selector.
  await page.goto("/practice?seed=1&setup=auto");
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toBeVisible();
  await expect(page.getByTestId("deck-support-warning")).toHaveCount(0);

  const name = uniqueName("Practice support");
  await page.goto("/decks/import");
  const lines = formatDeckText(annie).split("\n");
  const at = lines.indexOf("Main Deck:") + 1;
  lines.splice(at, 0, `1 ${supported}`);
  await page.getByTestId("import-text").fill(lines.join("\n"));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("import-unsupported")).toHaveCount(0);
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);

  await page.goto("/decks");
  const row = page.getByTestId("deck-row").filter({ hasText: name });
  await expect(row.getByTestId("deck-support")).toHaveText("Trainer-ready");
  await row.click();
  await page.getByRole("link", { name: "Play in practice" }).click();
  await expect(page).toHaveURL(/\/practice\?.*p1=/);
  await passSetup(page);
  await openSetup(page);

  const warning = page.getByTestId("deck-support-warning");
  await expect(warning).toHaveCount(0);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).not.toHaveValue("annie");

  await page.getByLabel("Player 1 deck", { exact: true }).selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await openSetup(page);
  await expect(warning).toHaveCount(0);
});
