import { expect, test, type Page } from "@playwright/test";

// #505: the Rune Deck, Main Deck, Trash and (when it holds cards) Banishment are card
// piles with a dark count chip, never a "Main Deck N Trash N" text line. The Rune Deck
// sits at the outer end of its rune row; Main Deck and Trash beside the champion.
// "flow-from-trash": the viewer (p2) has one card in their Trash.
const TABLE = '[data-testid="match-table"]';
const SCENARIO = "/practice?scenario=flow-from-trash";

function pile(page: Page, owner: "You" | "Opponent", zone: string) {
  return page.locator(`${TABLE} [data-pile][aria-label^="${owner}: ${zone},"]`);
}

async function rect(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
}

test("each pile shows its count chip, and Banishment only when it holds cards", async ({
  page,
}) => {
  await page.goto(SCENARIO);
  const counts = {
    You: { "Rune Deck": 9, "Main Deck": 15, Trash: 1 },
    Opponent: { "Rune Deck": 10, "Main Deck": 15, Trash: 0 },
  } as const;
  for (const owner of ["You", "Opponent"] as const) {
    for (const [zone, count] of Object.entries(counts[owner])) {
      const target = pile(page, owner, zone);
      await expect(target).toHaveCount(1);
      await expect(target.getByTestId("pile-count")).toHaveText(String(count));
    }
    await expect(pile(page, owner, "Banishment")).toHaveCount(0);
    const piles = page.getByRole("region", { name: `${owner}: Piles` });
    await expect(piles.locator("dl")).toHaveCount(0);
  }
  await expect(page.locator(TABLE).getByText(/Main Deck\s*\d+\s*Trash/)).toHaveCount(0);
});

test("an empty pile is a dashed slot of the pile's size with its chip inside", async ({ page }) => {
  await page.goto(SCENARIO);
  const trash = pile(page, "Opponent", "Trash");
  await expect(trash).toHaveAttribute("data-empty", "true");
  const slot = await trash.evaluate((el) => {
    const stack = el.querySelector('[aria-hidden="true"]')!;
    const chip = el.querySelector('[data-testid="pile-count"]')!.getBoundingClientRect();
    const r = stack.getBoundingClientRect();
    return {
      style: getComputedStyle(stack).borderTopStyle,
      width: r.width,
      height: r.height,
      inside:
        chip.left >= r.left &&
        chip.right <= r.right &&
        chip.top >= r.top &&
        chip.bottom <= r.bottom,
    };
  });
  // evaluate waits for the pile, where boundingBox() returns null mid re-render.
  const deck = await pile(page, "Opponent", "Main Deck").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  expect(slot.style).toBe("dashed");
  expect(Math.abs(slot.width - deck.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(slot.height - deck.height)).toBeLessThanOrEqual(1);
  expect(slot.inside).toBe(true);
});

test("piles sit where the reference puts them on both sides", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  await page.goto(SCENARIO);
  const you = {
    rune: await rect(page, `${TABLE} [data-pile="rune-deck"][aria-label^="You:"]`),
    runes: await rect(page, `${TABLE} [aria-label="You: Runes"] [class*="runeRow"]`),
    champion: await rect(page, `${TABLE} [aria-label="Your Champion Zone"]`),
    main: await rect(page, `${TABLE} [data-pile="main-deck"][aria-label^="You:"]`),
    trash: await rect(page, `${TABLE} [data-pile="trash"][aria-label^="You:"]`),
  };
  expect(you.rune.right).toBeLessThanOrEqual(you.runes.left + 1);
  expect(you.main.left).toBeGreaterThanOrEqual(you.champion.right - 1);
  expect(you.trash.left).toBeGreaterThanOrEqual(you.main.right - 1);

  const opp = {
    rune: await rect(page, `${TABLE} [data-pile="rune-deck"][aria-label^="Opponent:"]`),
    runes: await rect(page, `${TABLE} [aria-label="Opponent: Runes"] [class*="runeRow"]`),
    legend: await rect(page, `${TABLE} [aria-label="Opponent's Legend"]`),
    main: await rect(page, `${TABLE} [data-pile="main-deck"][aria-label^="Opponent:"]`),
    trash: await rect(page, `${TABLE} [data-pile="trash"][aria-label^="Opponent:"]`),
  };
  expect(opp.rune.left).toBeGreaterThanOrEqual(opp.runes.right - 1);
  expect(opp.main.right).toBeLessThanOrEqual(opp.legend.left + 1);
  expect(opp.trash.right).toBeLessThanOrEqual(opp.main.left + 1);
});

test("hover and keyboard focus name the zone and its count", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "hover needs a pointer");
  await page.goto(SCENARIO);
  const main = pile(page, "You", "Main Deck");
  const tip = main.getByRole("tooltip");
  await expect(tip).toBeHidden();
  await main.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText("Main Deck · 15 cards");
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();

  const rune = pile(page, "You", "Rune Deck");
  await rune.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(rune).toBeFocused();
  await expect(rune.getByRole("tooltip")).toBeVisible();
  await expect(rune.getByRole("tooltip")).toHaveText("Rune Deck · 9 cards");
});

test("clicking the Trash opens its cards", async ({ page }) => {
  await page.goto(SCENARIO);
  const trash = page.locator(`${TABLE} details[data-area="trash"]`);
  await expect(trash).not.toHaveAttribute("open");
  await pile(page, "You", "Trash").click();
  await expect(trash).toHaveAttribute("open");
  await expect(trash.locator("p", { hasText: "Trash · 1 card" })).toBeVisible();
  await expect(trash.getByRole("img")).toHaveCount(1);
  const list = await rect(page, `${TABLE} details[data-area="trash"] [class*="list"]`);
  const viewport = page.viewportSize()!;
  expect(list.left).toBeGreaterThanOrEqual(0);
  expect(list.top).toBeGreaterThanOrEqual(0);
  expect(list.right).toBeLessThanOrEqual(viewport.width);
  expect(list.bottom).toBeLessThanOrEqual(viewport.height);
});

test("piles fit every reference viewport without scroll or overlap", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(SCENARIO);
    await expect(page.locator(TABLE)).toBeVisible();
    const problems = await page.evaluate(() => {
      const found: string[] = [];
      const doc = document.documentElement;
      if (doc.scrollHeight > innerHeight || doc.scrollWidth > innerWidth) found.push("scroll");
      const boxes = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-pile], [aria-label$="Legend"], [aria-label$="Champion Zone"], [class*="runeRow"]',
        ),
      ].map((el) => ({
        name: el.getAttribute("aria-label") ?? el.className,
        r: el.getBoundingClientRect(),
      }));
      for (const { name, r } of boxes) {
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
          found.push(`${name} off screen`);
        }
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!.r;
          const b = boxes[j]!.r;
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 1 && y > 1) found.push(`${boxes[i]!.name} × ${boxes[j]!.name}`);
        }
      }
      return found;
    });
    expect(problems, `${viewport.width}x${viewport.height}`).toEqual([]);
  }
});
