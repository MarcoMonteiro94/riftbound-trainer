import { expect, test, type Locator, type Page } from "@playwright/test";

// #508 (spec §2, G16): the Base, the rune rows and the battlefields are drawn with
// corner brackets, not a full rectangle (on desktop the battlefields add a thin full
// border, #594); empty zones show no placeholder text; a
// battlefield shows its controller by the corner colour on that player's side and a
// small unit count in the corner, with no status pill; there is no sentence under
// the runes, and the Energy/Power box shows only with something in the pool or
// while paying.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

async function open(page: Page, scenario: string) {
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.locator(TABLE)).toBeVisible();
}

/** Border, brackets and their colours, as the browser computed them. */
function chrome(locator: Locator) {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      // Sides drawn as a line: some width and a colour that is not transparent.
      drawnSides: (["Top", "Right", "Bottom", "Left"] as const).filter(
        (side) =>
          parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
          style.getPropertyValue(`border-${side.toLowerCase()}-color`) !== "rgba(0, 0, 0, 0)",
      ),
      gradients: (style.backgroundImage.match(/linear-gradient/g) ?? []).length,
      top: style.getPropertyValue("--corner-top").trim(),
      bottom: style.getPropertyValue("--corner-bottom").trim(),
      topWidth: style.getPropertyValue("--corner-top-w").trim(),
      bottomWidth: style.getPropertyValue("--corner-bottom-w").trim(),
    };
  });
}

test("zones are corner brackets, not rectangles, and never scroll the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await open(page, "incinerate");
    const at = `${viewport.width}x${viewport.height}`;
    const zones = [
      page.getByRole("region", { name: "Your Base" }),
      page.getByRole("region", { name: "Opponent's Base" }),
      page.getByRole("region", { name: /: Runes$/ }).first(),
      page.getByRole("region", { name: /: Runes$/ }).last(),
    ];
    for (const zone of zones) {
      const { drawnSides, gradients } = await chrome(zone);
      expect(drawnSides, `${at}: no full border`).toEqual([]);
      expect(gradients, `${at}: eight corner strokes`).toBeGreaterThanOrEqual(8);
    }
    // #594 (spec §3): on desktop a battlefield is a full thin rectangle with the
    // brackets on top; on phones it keeps the brackets only.
    const desktop = viewport.width >= 900 && viewport.height > 500;
    for (const battlefield of await page.locator(`${TABLE} [data-area="battlefield"]`).all()) {
      const { drawnSides, gradients } = await chrome(battlefield);
      expect(drawnSides, `${at}: battlefield border`).toEqual(
        desktop ? ["Top", "Right", "Bottom", "Left"] : [],
      );
      expect(gradients, `${at}: eight corner strokes`).toBeGreaterThanOrEqual(8);
    }
    const scroll = await page.evaluate(() => ({
      sh: document.documentElement.scrollHeight,
      sw: document.documentElement.scrollWidth,
      ih: innerHeight,
      iw: innerWidth,
    }));
    expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
    expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
  }
});

test("battlefield control is the corner colour on the controller's side, with a unit count", async ({
  page,
}) => {
  await open(page, "incinerate");
  const yours = page.getByRole("region", { name: "Battlefield Windswept Hillock" });
  const theirs = page.getByRole("region", { name: "Battlefield Trifarian War Camp" });
  await expect(yours).toHaveAttribute("data-controller", "you");
  await expect(theirs).toHaveAttribute("data-controller", "opponent");

  const mine = await chrome(yours);
  expect(mine.bottom).not.toBe(mine.top);
  expect(mine.bottomWidth).toBe("2px");
  const other = await chrome(theirs);
  expect(other.top).not.toBe(other.bottom);
  expect(other.topWidth).toBe("2px");
  // You and the opponent use different colours (the plate and score track accents).
  expect(mine.bottom).not.toBe(other.top);

  for (const bf of [yours, theirs]) {
    // The status is text for screen readers only: no pill on the board.
    const status = bf.getByTestId("battlefield-status");
    await expect(status).toHaveText(/^Controlled by /);
    expect((await status.boundingBox())!.width).toBeLessThanOrEqual(1);
    // The corner count matches the units at the battlefield.
    const units = await bf.locator('[aria-label*="units at"] li').count();
    const count = bf.getByTestId("battlefield-unit-count");
    await expect(count).toHaveText(String(units));
    const box = (await count.boundingBox())!;
    const bfBox = (await bf.boundingBox())!;
    expect(box.x + box.width).toBeGreaterThan(bfBox.x + bfBox.width * 0.8);
    expect(box.y).toBeLessThan(bfBox.y + 20);
  }
});

test("empty zones show no placeholder text", async ({ page }) => {
  await open(page, "main-phase");
  const placeholders = page
    .locator(TABLE)
    .getByText(/^(Empty|No units|No runes)$/, { exact: true });
  expect(await placeholders.count()).toBeGreaterThan(0);
  for (const text of await placeholders.all()) {
    const box = await text.boundingBox();
    // Screen-reader only: clipped to a 1px box, or out of the layout.
    if (box !== null) expect(box.width).toBeLessThanOrEqual(1);
  }
  // The empty battlefields have no dashed box either.
  for (const bf of await page.locator(`${TABLE} [data-area="battlefield"]`).all()) {
    const dashed = await bf.evaluate(
      (el) =>
        [el, ...el.querySelectorAll("*")].filter((node) => {
          const style = getComputedStyle(node);
          return style.borderTopStyle === "dashed" && node.getBoundingClientRect().width > 1;
        }).length,
    );
    expect(dashed).toBe(0);
  }
});

test("the Energy/Power box shows only with something in the pool or while paying", async ({
  page,
}) => {
  await open(page, "main-two-domains");
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  const pool = page.getByRole("group", { name: "You: Rune Pool" });
  await expect(runes).not.toContainText("The Rune Pool empties");
  await expect(pool).toHaveAttribute("data-shown", "false");
  expect((await pool.boundingBox())!.width).toBeLessThanOrEqual(1);

  // While choosing the runes to pay, the (empty) pool shows.
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Choose runes" }).click();
  await expect(pool).toHaveAttribute("data-shown", "true");
  expect((await pool.boundingBox())!.width).toBeGreaterThan(20);
  await page.keyboard.press("Escape");
});

test("Energy in the pool shows the box", async ({ page }) => {
  await open(page, "main-two-domains");
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  const pool = page.getByRole("group", { name: "You: Rune Pool" });
  await expect(pool).toHaveAttribute("data-shown", "false");
  await runes
    .getByRole("button", { name: /^Exhaust / })
    .first()
    .click();
  await expect(pool).toHaveAttribute("data-shown", "true");
  await expect(pool).toContainText("Energy 1");
  expect((await pool.boundingBox())!.width).toBeGreaterThan(20);
});
