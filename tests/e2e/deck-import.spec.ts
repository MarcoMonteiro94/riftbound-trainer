import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { formatDeckText, formatPiltoverArchiveText, STARTER_DECKS } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function paste(page: Page, text: string) {
  await page.getByTestId("import-text").fill(text);
}

async function saveAs(page: Page, name: string) {
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
}

/** The cards of the open editor by name → count (Main Deck includes the Chosen Champion row). */
async function editorCards(page: Page): Promise<[string, number][]> {
  await expect(page.getByTestId("deck-entry").first()).toBeVisible();
  const rows = await page
    .getByTestId("deck-entry")
    .evaluateAll((els) =>
      els.map(
        (el) =>
          [
            el.getAttribute("data-card-name")!,
            Number(el.querySelector('[data-testid="entry-count"]')!.textContent),
          ] as [string, number],
      ),
    );
  return rows.sort(([a], [b]) => a.localeCompare(b));
}

test("pasting a starter list imports a legal deck with the same cards", async ({ page }) => {
  await page.goto("/decks");
  // With no saved decks yet the empty state repeats the same link (#882 parallel runs).
  await page.getByRole("link", { name: "Import list" }).first().click();
  await expect(page).toHaveURL(/\/decks\/import$/);
  await expect(page.getByTestId("import-empty")).toBeVisible();

  await paste(page, formatDeckText(annie));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("import-legend")).toHaveText(annie.legend);
  await expect(page.getByTestId("import-champion")).toHaveText(annie.champion);
  await expect(page.getByTestId("import-counter-runes")).toHaveText("12/12");
  await expect(page.getByTestId("import-counter-battlefields")).toHaveText("3/3");
  await expect(page.getByTestId("import-warnings")).toHaveCount(0);

  const name = uniqueName("Imported Annie");
  await saveAs(page, name);
  await expect(page.getByTestId("legality")).toHaveAttribute("data-legal", "true");
  await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  await expect(page.getByTestId("save-status")).toHaveAttribute("role", "status");
  await expect(page.getByTestId("save-status")).toBeVisible();
  // #668: nothing left to save, so Save changes is disabled until the next edit.
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await page.getByLabel("Deck name").fill(`${name} b`);
  await expect(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
  await page.getByLabel("Deck name").fill(name);

  // The Chosen Champion's own row is not a deck entry; its copy in the Main Deck is.
  const expected: [string, number][] = [
    ...annie.mainDeck.map(({ name, count }): [string, number] => [name, count]),
    ...annie.runes.map(({ name, count }): [string, number] => [name, count]),
    ...annie.battlefields.map((bf): [string, number] => [bf, 1]),
  ];
  expect(await editorCards(page)).toEqual(expected.sort(([a], [b]) => a.localeCompare(b)));

  await page.goto("/decks");
  const row = page.getByTestId("deck-row").filter({ hasText: name });
  await expect(row.getByTestId("deck-status")).toHaveText("Legal");
  await expect(row.getByTestId("deck-support")).toHaveText("Trainer-ready");
});

test("a misspelled card is a warning with its line number and the rest still imports", async ({
  page,
}) => {
  const lines = formatDeckText(annie).split("\n");
  const at = lines.indexOf("Main Deck:") + 1;
  lines.splice(at, 0, "2 Incinerat0r");
  await page.goto("/decks/import");
  await paste(page, lines.join("\n"));

  const warnings = page.getByTestId("import-warnings");
  await expect(warnings).toBeVisible();
  await expect(warnings.locator("li")).toHaveCount(1);
  await expect(warnings.locator("li")).toContainText(`Line ${at + 1}:`);
  await expect(warnings.locator("li")).toContainText('Did you mean "Incinerate"?');
  await expect(warnings.locator("li")).toHaveAttribute("data-line", String(at + 1));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");

  await saveAs(page, uniqueName("Imported with a typo"));
  await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("deck-entry").filter({ hasText: "Incinerat0r" })).toHaveCount(0);
});

test("a Piltover Archive list imports and opens in the deck builder with the same cards", async ({
  page,
}) => {
  const comma = (name: string) => name.replace(" - ", ", ");
  const piltover = formatPiltoverArchiveText(annie)
    .replace(`Legend:\n1 ${annie.legend}`, `LEGEND:\n1 ${comma(annie.legend)}`)
    .replace(`Champion:\n1 ${annie.champion}`, `CHAMPION:\n1 ${comma(annie.champion)}`)
    .replace("MainDeck:", "MainDeck:  ")
    .replace(`\n1 ${annie.battlefields[0]}`, `\n  1   ${annie.battlefields[0]}  `);
  expect(piltover).toContain(comma(annie.legend));

  await page.goto("/decks/import");
  await paste(page, piltover);
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("import-legend")).toHaveText(annie.legend);
  await expect(page.getByTestId("import-champion")).toHaveText(annie.champion);
  await expect(page.getByTestId("import-counter-main")).toHaveText("41 (min 40)");
  await expect(page.getByTestId("import-counter-runes")).toHaveText("12/12");
  await expect(page.getByTestId("import-counter-battlefields")).toHaveText("3/3");
  await expect(page.getByTestId("import-warnings")).toHaveCount(0);

  const name = uniqueName("Piltover Annie");
  await saveAs(page, name);
  await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
  const expected: [string, number][] = [
    ...annie.mainDeck.map(({ name, count }): [string, number] => [name, count]),
    ...annie.runes.map(({ name, count }): [string, number] => [name, count]),
    ...annie.battlefields.map((bf): [string, number] => [bf, 1]),
  ];
  expect(await editorCards(page)).toEqual(expected.sort(([a], [b]) => a.localeCompare(b)));
});

test("an incomplete list lists its legality issues and saves as a draft", async ({ page }) => {
  await page.goto("/decks/import");
  await paste(page, `Legend:\n1 ${annie.legend}\n\nChampion:\n1 ${annie.champion}\n`);
  await expect(page.getByTestId("import-status")).toContainText("Draft");
  await expect(page.getByTestId("import-issues")).toContainText("minimum is 40");

  const name = uniqueName("Imported draft");
  await saveAs(page, name);
  await expect(page.getByTestId("legality-status")).toContainText("Draft");
  await page.goto("/decks");
  await expect(
    page.getByTestId("deck-row").filter({ hasText: name }).getByTestId("deck-status"),
  ).toHaveText("Draft");
});

test("a list without a Legend cannot be saved", async ({ page }) => {
  await page.goto("/decks/import");
  await paste(page, "3 Incinerate\n");
  await expect(page.getByTestId("import-status")).toContainText("needs a Legend");
  await page.getByLabel("Deck name").fill("No legend");
  await expect(page.getByRole("button", { name: "Save deck" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("export copies the list, downloads a .txt, and re-importing gives the same cards", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await page.goto("/decks/import");
  await paste(page, formatDeckText(annie));
  const name = uniqueName("Export me");
  await saveAs(page, name);
  const original = await editorCards(page);

  await page.getByRole("button", { name: "Copy list" }).click();
  await expect(page.getByTestId("export-status")).toHaveText("List copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`1 ${annie.legend}`);

  await page.getByRole("button", { name: "Copy for Piltover Archive" }).click();
  await expect(page.getByTestId("export-status")).toHaveText("Piltover Archive list copied.");
  const piltover = await page.evaluate(() => navigator.clipboard.readText());
  expect(piltover).toContain("MainDeck:");
  expect(piltover).toContain(`Legend:\n1 ${annie.legend}`);
  expect(piltover).toContain(`Champion:\n1 ${annie.champion}`);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download .txt" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^export-me-\d+-\d+\.txt$/);
  await expect(page.getByTestId("export-status")).toHaveText("List downloaded.");

  await page.goto("/decks/import");
  await paste(page, copied);
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await expect(page.getByTestId("import-warnings")).toHaveCount(0);
  await saveAs(page, uniqueName("Reimported"));
  expect(await editorCards(page)).toEqual(original);
  await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
});

test("the skipped-lines count matches the lines listed; list-wide notes are separate", async ({
  page,
}) => {
  await page.goto("/decks/import");
  await paste(page, "hello world\n3 Nonexistent Card\n2 Incinerate\nLegend: Foo");
  await expect(page.getByTestId("import-skipped-title")).toHaveText("3 lines skipped");
  const skipped = page.getByTestId("import-warnings").locator("li");
  await expect(skipped).toHaveCount(3);
  await expect(skipped.nth(0)).toContainText("Line 1:");
  await expect(skipped.nth(1)).toContainText("Line 2:");
  await expect(skipped.nth(2)).toContainText("Line 4:");
  await expect(page.getByTestId("import-notes").locator("li")).toHaveCount(2);
});

test("rune codes with a letter prefix import without warnings and are legal (#886)", async ({
  page,
}) => {
  const list = formatDeckText(annie)
    .replace(/Runes:\n[\s\S]*?\n\nBattlefields:/, "Runes:\n6 rad-r01\n6 sfd-r05\n\nBattlefields:")
    .replace(
      /Battlefields:\n[\s\S]*$/,
      "Battlefields:\n1 ogn-276-298\n1 Void Gate\n1 Windswept Hillock\n",
    );
  await page.goto("/decks/import");
  await paste(page, list);
  await expect(page.getByTestId("import-warnings")).toHaveCount(0);
  await expect(page.getByTestId("import-counter-runes")).toHaveText("12/12");
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  const runes = page.getByTestId("import-cards").locator('[data-section="runes"]');
  for (const name of ["Fury Rune", "Chaos Rune"]) {
    await expect(runes.locator(`[data-card-name="${name}"]`)).toContainText("×6");
  }
});

test("a list with Rune Pool and Sideboard imports its runes with no skipped lines", async ({
  page,
}) => {
  const list = readFileSync(
    "tests/unit/cards/fixtures/deck-text/vex-gloomist-rune-pool.txt",
    "utf8",
  );
  await page.goto("/decks/import");
  await paste(page, list);
  await expect(page.getByTestId("import-counter-runes")).toHaveText("12/12");
  await expect(page.getByTestId("import-counter-battlefields")).toHaveText("3/3");
  await expect(page.getByTestId("import-warnings")).toHaveCount(0);
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");

  const sideboard = page.getByTestId("import-cards").locator('[data-section="sideboard"]');
  await expect(sideboard).toBeVisible();
  await expect(sideboard).toContainText("Sideboard");
  await expect(sideboard.locator('[data-card-name="Decree of Focus"]')).toContainText("×2");
  await expect(sideboard.locator('[data-card-name="An Offer You Can\'t Refuse"]')).toContainText(
    "×2",
  );
  for (const name of ["Rebuke", "Abandon", "Baron Nashor", "Vilemaw", "Akali - Silent", "Hush"]) {
    await expect(sideboard.locator(`[data-card-name="${name}"]`)).toContainText("×1");
  }
  await expect(sideboard.locator("li")).toHaveCount(8);
});

test("the preview lists each recognized card with count and art, and flags unknown lines (#734)", async ({
  page,
}) => {
  const lines = formatDeckText(annie).split("\n");
  const at = lines.indexOf("Main Deck:") + 1;
  lines.splice(at, 0, "2 Incinerat0r");
  await page.goto("/decks/import");
  await paste(page, lines.join("\n"));

  const cards = page.getByTestId("import-cards");
  await expect(cards).toBeVisible();
  const top = annie.mainDeck[0]!;
  const row = cards.locator(`[data-section="mainDeck"] [data-card-name="${top.name}"]`);
  await expect(row).toContainText(`×${top.count}`);
  await expect(row.getByTestId("card-art-frame")).toBeVisible();
  await expect(cards.locator(`[data-section="legend"]`)).toContainText(annie.legend);
  await expect(cards.locator(`[data-section="battlefields"] li`)).toHaveCount(3);

  const bad = page.getByTestId("import-unrecognized").locator("li");
  await expect(bad).toHaveCount(1);
  await expect(bad).toContainText("2 Incinerat0r");
  await expect(bad).toContainText("Not in the catalog");
  await expect(bad).toHaveAttribute("data-state", "unknown");
});
