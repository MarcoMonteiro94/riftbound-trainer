import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const preview = (page: Page) => page.getByTestId("card-preview");

/** A touch long press: a touch pointerdown held past the threshold (no mouse hover on phones). */
async function longPress(page: Page, selector: string) {
  await page.locator(selector).first().dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: 20,
    clientY: 20,
  });
  await page.waitForTimeout(650);
}

test("table: a card shows the large art and the rules text on hover or long press", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const hand = page.locator('[data-area="hand"]');
  const card = hand.getByRole("img").first();
  if (isMobile) {
    await longPress(page, '[data-area="hand"] [role="img"]');
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(preview(page)).toBeVisible();
    await page.screenshot({ path: "test-results/card-preview-mobile.png" });
    // The close guard (350ms) ignores the finger that lifts right after the press.
    await page.waitForTimeout(400);
    await page.getByRole("dialog").click({ position: { x: 5, y: 5 } });
    await expect(preview(page)).toHaveCount(0);
  } else {
    // A hover before hydration is lost: hover again until the preview opens (#882 parallel runs).
    await expect(async () => {
      await page.mouse.move(5, 5);
      await card.hover();
      await expect(preview(page)).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(preview(page).locator("h3")).not.toBeEmpty();
    await page.screenshot({ path: "test-results/card-preview-desktop.png" });
    await page.mouse.move(5, 5);
    await expect(preview(page)).toHaveCount(0);
  }
});

test("table: the opponent's hidden cards never preview", async ({ page, isMobile }) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const hidden = page.locator('[data-area="opponent"] [data-hidden="true"]').first();
  await hidden.scrollIntoViewIfNeeded();
  if (isMobile) {
    await longPress(page, '[data-area="opponent"] [data-hidden="true"]');
  } else {
    await hidden.hover();
    await page.waitForTimeout(600);
  }
  await expect(preview(page)).toHaveCount(0);
});

test("table: previewing a card does not stop you from selecting and playing it", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  const unit = page.getByRole("button", { name: /^Select a-unit-2/ }).first();
  if (!isMobile) {
    await unit.hover();
    await page.waitForTimeout(400);
  }
  await unit.click();
  await expect(preview(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^a-unit-2/ }),
  ).toHaveCount(1);
});

test("catalog: the tile art previews the card with its rules text", async ({ page, isMobile }) => {
  await page.goto("/cards");
  const frame = page.getByTestId("card-tile").first().getByTestId("card-art-frame");
  await expect(frame).toBeVisible();
  if (isMobile) {
    await longPress(page, '[data-testid="card-tile"] [data-testid="card-art-frame"]');
    await expect(page.getByRole("dialog")).toBeVisible();
  } else {
    await frame.hover();
  }
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).getByTestId("card-art")).toBeVisible();
});

test("Trash: every public card can be inspected without playing it", async ({ page, isMobile }) => {
  await page.goto("/practice?scenario=flow-from-trash");
  await page.locator('[data-pile="trash"][aria-label^="You: Trash,"]').click();
  const dialog = page.getByTestId("pile-viewer");
  await expect(dialog).toBeVisible();
  const card = dialog.getByRole("img").first();
  if (isMobile) {
    await longPress(page, '[data-testid="pile-viewer"] [role="img"]');
  } else {
    await card.hover();
  }
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).locator("h3")).toHaveText("a-flow");
  // The modal preview inerts/aria-hides the table (#1068); count the card in the DOM.
  await expect(dialog.locator('[role="img"]')).toHaveCount(1);
});

test("catalog: the entire preview fits when its trigger is near the viewport bottom", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop positioning");
  await page.goto("/cards?q=Incinerate");
  const frame = page.getByTestId("card-tile").first().getByTestId("card-art-frame");
  await frame.evaluate((el) => {
    (el as HTMLElement).style.marginTop = "450px";
  });
  await frame.hover();
  await expect(preview(page)).toBeVisible();
  const bounds = await preview(page).boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
});
