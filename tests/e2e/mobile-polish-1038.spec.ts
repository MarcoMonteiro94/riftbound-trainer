import { expect, test, type Locator, type Page } from "@playwright/test";
import { formatDeckText, STARTER_DECKS, type DeckList } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const VIEWPORTS: Record<
  string,
  { readonly name: string; readonly width: number; readonly height: number }[]
> = {
  mobile: [
    { name: "390x844", width: 390, height: 844 },
    { name: "360x740", width: 360, height: 740 },
  ],
  desktop: [{ name: "1440x900", width: 1440, height: 900 }],
};
const viewportsForProject = () =>
  VIEWPORTS[test.info().project.name] ?? [{ name: "390x844", width: 390, height: 844 }];

async function box(locator: Locator) {
  const result = await locator.boundingBox();
  expect(result, "bounding box").not.toBeNull();
  return result!;
}

async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectLabelNotClipped(locator: Locator) {
  const metrics = await locator.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(metrics.scrollWidth, "label clipped horizontally").toBeLessThanOrEqual(
    metrics.clientWidth + 1,
  );
  expect(metrics.scrollHeight, "label clipped vertically").toBeLessThanOrEqual(
    metrics.clientHeight + 1,
  );
}

async function expectEqualActionRow(
  page: Page,
  primary: Locator,
  secondary: Locator,
  actions: Locator,
) {
  const first = await box(primary);
  const second = await box(secondary);
  const row = await box(actions);
  expect(Math.abs(first.width - second.width), "equal widths").toBeLessThanOrEqual(1);
  expect(Math.abs(first.height - second.height), "equal heights").toBeLessThanOrEqual(1);
  expect(first.height).toBeGreaterThanOrEqual(44);
  expect(second.height).toBeGreaterThanOrEqual(44);
  const gap = await actions.evaluate((el) =>
    parseFloat(getComputedStyle(el).columnGap || getComputedStyle(el).gap || "0"),
  );
  expect(
    Math.abs(first.width + second.width + gap - row.width),
    "fills the row",
  ).toBeLessThanOrEqual(1);
  const body = await box(actions.locator("xpath=.."));
  expect(Math.abs(row.width - body.width), "row spans the card body").toBeLessThanOrEqual(1);
  expect(Math.abs(row.x - body.x), "row starts at the card body").toBeLessThanOrEqual(1);
  expect(Math.abs(row.x + row.width - (body.x + body.width))).toBeLessThanOrEqual(1);

  const primaryBg = await primary.evaluate((el) => getComputedStyle(el).backgroundColor);
  const secondaryBg = await secondary.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(primaryBg, "primary vs secondary hierarchy").not.toBe(secondaryBg);

  await expectLabelNotClipped(primary);
  await expectLabelNotClipped(secondary);
  for (const locator of [primary, secondary]) {
    const item = await box(locator);
    expect(item.x).toBeGreaterThanOrEqual(row.x - 1);
    expect(item.x + item.width).toBeLessThanOrEqual(row.x + row.width + 1);
  }
  await expectNoPageOverflow(page);
}

async function expectFullWidthButton(page: Page, button: Locator, actions: Locator) {
  const full = await box(button);
  const row = await box(actions);
  expect(full.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(full.width - row.width), "full width matches the row").toBeLessThanOrEqual(1);
  expect(Math.abs(full.x - row.x), "aligned to the row start").toBeLessThanOrEqual(1);
  expect(Math.abs(full.x + full.width - (row.x + row.width))).toBeLessThanOrEqual(1);
  await expectLabelNotClipped(button);
  await expectNoPageOverflow(page);
}

async function expectCompactPlay(page: Page, wrap: Locator, row: Locator, play: Locator) {
  const card = await box(wrap);
  const content = await box(row);
  const action = await box(play);
  const mobile = (page.viewportSize()?.width ?? 1440) < 720;

  expect(action.height, "normal button height").toBeGreaterThanOrEqual(44);
  expect(action.height, "normal button height").toBeLessThanOrEqual(48);
  expect(action.width, "touch target width").toBeGreaterThanOrEqual(44);
  expect(action.width, "not a vertical block").toBeGreaterThan(action.height * 1.2);
  expect(action.height, "never stretched with a tall card").toBeLessThanOrEqual(
    content.height + 0.5,
  );
  expect(action.x).toBeGreaterThanOrEqual(card.x - 1);
  expect(action.x + action.width).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(action.y).toBeGreaterThanOrEqual(card.y - 1);
  expect(action.y + action.height).toBeLessThanOrEqual(card.y + card.height + 1);
  expect(content.x).toBeGreaterThanOrEqual(card.x - 1);
  expect(content.x + content.width).toBeLessThanOrEqual(card.x + card.width + 1);

  if (mobile) {
    expect(Math.abs(action.width - content.width), "full-width footer bar").toBeLessThanOrEqual(1);
    expect(Math.abs(action.x - content.x), "aligned to the card").toBeLessThanOrEqual(1);
    expect(action.y, "sits below the deck content").toBeGreaterThanOrEqual(
      content.y + content.height - 2,
    );
  } else {
    expect(action.height, "compact beside a taller row").toBeLessThan(content.height);
    expect(
      Math.abs(action.y + action.height / 2 - (content.y + content.height / 2)),
      "vertically centered beside the row",
    ).toBeLessThanOrEqual(2);
    expect(action.width).toBeLessThan(content.width / 2);
  }
  await expectLabelNotClipped(play);
  await expectNoPageOverflow(page);
}

test.describe("cosmetics notice actions on mobile and desktop (#1038)", () => {
  test("guest Sign in + Back to profile are two equal buttons filling the card", async ({
    page,
  }) => {
    for (const viewport of viewportsForProject()) {
      await page.setViewportSize(viewport);
      await page.goto("/cosmetics");
      const notice = page.getByTestId("cosmetics-notice");
      await expect(notice).toBeVisible();
      const actions = page.getByTestId("cosmetics-notice-actions");
      const primary = actions.getByTestId("cosmetics-sign-in");
      const secondary = actions.getByTestId("cosmetics-back-to-profile");
      await expect(secondary).toHaveText("Back to profile");
      await expect(secondary).toHaveAttribute("href", "/login");
      await expectEqualActionRow(page, primary, secondary, actions);
    }
  });

  test("free Get Premium + Back to profile match the full-width Try again row", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByTestId("login-email").fill("player@riftbound.gg");
    await page.getByTestId("login-password").fill("correcthorse");
    await page.getByTestId("login-submit").click();
    await expect(page).not.toHaveURL(/\/login$/, { timeout: 15_000 });

    for (const viewport of viewportsForProject()) {
      await page.setViewportSize(viewport);
      await page.goto("/cosmetics");
      await expect(page.getByText("Premium isn't active on this account")).toBeVisible();
      const actions = page.getByTestId("cosmetics-notice-actions");
      const primary = actions.getByTestId("cosmetics-get-premium");
      const secondary = actions.getByTestId("cosmetics-back-to-profile");
      await expect(primary).toHaveAttribute("aria-describedby", "premium-note");
      await expect(secondary).toHaveText("Back to profile");
      await expectEqualActionRow(page, primary, secondary, actions);

      await primary.click();
      await expect(page.getByTestId("premium-info")).toHaveAttribute("role", "status");
      const retry = page.getByTestId("premium-try-again");
      await expect(retry).toBeVisible();
      await expect(retry).toHaveText("Try again");
      await expectFullWidthButton(page, retry, actions);
      await expectEqualActionRow(page, primary, secondary, actions);
    }
  });
});

test.describe("decks Play action on mobile and desktop (#1038)", () => {
  test("starters show a compact Play button with no overflow at 390, 360 and 1440", async ({
    page,
  }) => {
    for (const viewport of viewportsForProject()) {
      await page.setViewportSize(viewport);
      await page.goto("/decks");
      const list = page.getByTestId("deck-list");
      const starters = list.locator("li", { has: page.getByTestId("starter-row") });
      await expect(starters.first()).toBeVisible();
      expect(await starters.count()).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < (await starters.count()); i++) {
        const wrap = starters.nth(i);
        const row = wrap.getByTestId("starter-row");
        const play = wrap.getByTestId("deck-play");
        await expect(play).toBeVisible();
        await expectCompactPlay(page, wrap, row, play);
      }
    }
  });

  test("legal local draft Play uses the same compact action bar", async ({ page }) => {
    const list: DeckList = {
      legend: annie.legend,
      champion: annie.champion,
      mainDeck: annie.mainDeck.filter((entry) => entry.name !== annie.champion),
      runes: annie.runes,
      battlefields: annie.battlefields,
    };
    await page.addInitScript(({ key, value }) => window.localStorage.setItem(key, value), {
      key: "riftbound.localDecks",
      value: JSON.stringify([
        {
          id: "local-1038",
          name: "Local Layout Proof",
          list,
          updatedAt: 1_700_000_000_000,
          isLegal: true,
        },
      ]),
    });
    for (const viewport of viewportsForProject()) {
      await page.setViewportSize(viewport);
      await page.goto("/decks");
      const drafts = page.getByTestId("local-drafts");
      await expect(drafts).toBeVisible();
      const play = drafts.getByTestId("local-play");
      await expect(play).toHaveAttribute("aria-label", "Play Local Layout Proof");
      const wrap = play.locator("xpath=..");
      const row = wrap.getByTestId("local-row");
      await expectCompactPlay(page, wrap, row, play);
    }
  });

  test("imported saved deck Play stays compact after saving", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL for saved decks");
    const name = `Layout 1038 ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    await page.goto("/decks/import");
    await page.getByTestId("import-text").fill(formatDeckText(annie));
    await page.getByLabel("Deck name").fill(name);
    await page.getByRole("button", { name: "Save deck" }).click();
    await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/, { timeout: 15_000 });

    for (const viewport of viewportsForProject()) {
      await page.setViewportSize(viewport);
      await page.goto("/decks");
      const row = page.getByTestId("deck-row").filter({ hasText: name });
      await expect(row).toBeVisible();
      const wrap = row.locator("xpath=..");
      const play = wrap.getByTestId("deck-play");
      await expectCompactPlay(page, wrap, row, play);
    }
  });
});
