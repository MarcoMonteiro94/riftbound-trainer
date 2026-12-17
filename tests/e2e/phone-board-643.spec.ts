import { expect, test, type Locator, type Page } from "@playwright/test";

// Issue #643, the board at 390x844: the action pill keeps the runes in view, the
// opponent's plate shows the bot level whole, a facedown card is labelled, and the
// battlefield name and unit count sit clear of the score tracks.
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const boxes = async (locator: Locator) =>
  (await Promise.all((await locator.all()).map((el) => el.boundingBox()))).filter(
    (b): b is Box => b !== null,
  );

const open = async (page: Page, query: string) => {
  await page.goto(`/practice?${query}`);
  await expect(page.getByTestId("match-table")).toBeVisible();
};

/** The pill clears every rune card and the Rune Deck. */
const expectRunesClear = async (page: Page) => {
  const pill = page.getByTestId("play-action");
  await expect(pill).toBeVisible();
  // The pill settles a frame after it opens.
  await page.waitForTimeout(300);
  const box = await pill.boundingBox();
  expect(box).not.toBeNull();
  const runes = await boxes(
    page.locator('[data-area="you"] :is([data-rune-card], [data-pile="rune-deck"])'),
  );
  expect(runes.length).toBeGreaterThan(0);
  for (const rune of runes) expect(overlap(box!, rune)).toBe(0);
};

test.describe("phone board #643", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
  });

  test("the action pill keeps the runes in view", async ({ page }) => {
    await open(page, "scenario=hidden-card&vs=bot");
    await page
      .getByRole("button", { name: /^Select a-unit-2/ })
      .first()
      .click();
    await expect(page.getByRole("button", { name: "Hide card" })).toBeVisible();
    await expectRunesClear(page);

    await open(page, "scenario=incinerate&vs=bot");
    await page
      .getByRole("list", { name: "Cards in your hand" })
      .locator("button[data-playable=true]")
      .first()
      .click();
    await expectRunesClear(page);
  });

  test("Play here sits clear of the units at the battlefield", async ({ page }) => {
    await open(page, "scenario=incinerate&vs=bot");
    await page
      .getByRole("list", { name: "Cards in your hand" })
      .locator("button[data-playable=true]")
      .first()
      .click();
    const labels = page.locator('[data-area="battlefield"] button[aria-label^="Play here"] span');
    const units = await boxes(page.locator('[data-area="battlefield"] [data-card-id]'));
    for (const label of await boxes(labels))
      for (const unit of units) expect(overlap(label, unit)).toBe(0);
  });

  for (const [level, text] of [
    ["normal", "Bot · Normal"],
    ["mestre", "Bot · Master"],
  ] as const) {
    test(`the opponent plate reads ${text} whole`, async ({ page }) => {
      await open(page, `scenario=hidden-card&vs=bot&level=${level}`);
      const name = page.getByTestId("player-plate-opponent").getByText(text, { exact: true });
      await expect(name).toBeVisible();
      const fits = await name.evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(fits).toBe(true);
    });
  }

  test("a hidden card is labelled Facedown", async ({ page }) => {
    await open(page, "scenario=hidden-card&vs=bot");
    await page
      .getByRole("button", { name: /^Select a-unit-2/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Hide card" }).click();
    const zone = page.getByRole("region", { name: /^Facedown Zone at/ });
    await expect(zone.getByRole("img", { name: /a-unit-2.*facedown$/ })).toHaveCount(1);
    const label = zone.getByTestId("facedown-label");
    await expect(label).toBeVisible();
    await expect(label).toHaveText("Facedown");
    const fits = await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits).toBe(true);
  });

  test("battlefield names and counts sit clear of the score tracks", async ({ page }) => {
    await open(page, "scenario=hidden-card&vs=bot");
    const tracks = await boxes(page.locator('[data-testid^="score-track"]'));
    const labels = await boxes(
      page.locator('[data-area="battlefield"] :is(h3, [data-testid="battlefield-unit-count"])'),
    );
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) for (const track of tracks) expect(overlap(label, track)).toBe(0);
    const scrolls = await page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight + 1,
    );
    expect(scrolls).toBe(false);
  });
});
