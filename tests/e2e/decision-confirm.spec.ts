import { expect, test, type Page } from "@playwright/test";

// #532: a decision's counter and Confirm stay in view, and take a real click, in
// the five target viewports, with the first-match tip open and dismissed, with
// and without the bot. A long option list scrolls inside itself, never the page.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const TABLE = '[data-testid="match-table"]';
const decision = (page: Page) => page.getByTestId("decision");
const tip = (page: Page) => page.getByTestId("onboarding-tip");
const shownTip = (page: Page) => page.locator('[data-testid="coach-mark"] [data-shown="true"]');

type Placement = {
  inView: boolean;
  hit: boolean;
  scroll: string | null;
  box: string;
};

/** Where `el` sits: inside the viewport and every clipping ancestor, and on top at its centre. */
async function placement(page: Page, selector: string): Promise<Placement> {
  return page.locator(selector).evaluate((el) => {
    const b = el.getBoundingClientRect();
    let inView = b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const pb = p.getBoundingClientRect();
      if (b.top < pb.top - 0.5 || b.bottom > pb.bottom + 0.5) inView = false;
    }
    const x = b.left + b.width / 2;
    const y = b.top + b.height / 2;
    const top = document.elementFromPoint(x, y);
    const d = document.documentElement;
    return {
      inView,
      hit: top !== null && (top === el || el.contains(top)),
      scroll:
        d.scrollHeight > innerHeight || d.scrollWidth > innerWidth
          ? `${d.scrollWidth}x${d.scrollHeight}`
          : null,
      box: `${Math.round(b.top)}-${Math.round(b.bottom)} of ${innerHeight}`,
    };
  });
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator(TABLE)).toBeVisible();
  await expect(decision(page)).toBeVisible();
  await page.waitForTimeout(150);
}

for (const viewport of VIEWPORTS) {
  test(`choose objects: Confirm in view and clickable at ${viewport.width}x${viewport.height}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "every viewport runs in the desktop project");
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    for (const withTip of [true, false]) {
      for (const mode of ["", "&vs=bot&level=mestre"]) {
        const label = `${viewport.width}x${viewport.height}${withTip ? " tip" : " no tip"}${mode ? " bot" : ""}`;
        await open(page, `/practice?scenario=decision-choose-objects${mode}`);
        if (withTip) {
          // The first-match tip shows on desktop as a card in free space or, when no
          // free space clears the board zones (#577), as its chip; phones mute it
          // after turn 1 and landscape has no room for it.
          if (viewport.width >= 900 && viewport.height > 500)
            await expect(shownTip(page), label).toBeVisible();
        } else {
          while ((await tip(page).count()) > 0 && (await tip(page).isVisible())) {
            await tip(page).getByRole("button", { name: "Dismiss tip" }).click();
          }
          await page.waitForTimeout(100);
        }
        // On a phone the list folds behind "List" (#533); open it to choose there.
        const listToggle = decision(page).getByRole("button", { name: "List", exact: true });
        if (await listToggle.isVisible()) await listToggle.click();
        const options = decision(page).locator("form > ul button");
        expect(await options.count(), label).toBeGreaterThanOrEqual(4);

        // Choose one in the list; the counter and Confirm stay on screen.
        await options.first().scrollIntoViewIfNeeded();
        await options.first().click();
        const counter = await placement(
          page,
          '[data-testid="decision"] [data-testid="objects-counter"]',
        );
        expect(counter.scroll, `${label}: page scroll`).toBeNull();
        expect(counter.inView, `${label}: counter ${counter.box}`).toBe(true);

        const confirmSelector = '[data-testid="decision"] button[type="submit"]';
        const confirm = await placement(page, confirmSelector);
        expect(confirm.scroll, `${label}: page scroll`).toBeNull();
        expect(confirm.inView, `${label}: Confirm ${confirm.box}`).toBe(true);
        expect(confirm.hit, `${label}: Confirm covered`).toBe(true);

        // A real mouse click at its centre resolves the decision.
        const box = (await page.locator(confirmSelector).boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(page.locator(TABLE), label).not.toHaveAttribute("data-decision", "pending");
      }
    }
  });
}

test("a long option list scrolls inside the rail at 1280x720", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport test runs in the desktop project");
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, "/practice?scenario=decision-choose-objects&vs=bot&level=mestre");
  // Squeeze the rail as a list of eight would: Confirm still sits in view.
  await page.evaluate(() => {
    const list = document.querySelector('[data-testid="decision"] form > ul')!;
    const first = list.querySelector("li")!;
    for (let i = 0; i < 6; i += 1) list.appendChild(first.cloneNode(true));
  });
  const confirmSelector = '[data-testid="decision"] button[type="submit"]';
  // Under parallel load the rail's layout can settle a frame late (#882).
  await expect.poll(async () => (await placement(page, confirmSelector)).hit).toBe(true);
  const confirm = await placement(page, confirmSelector);
  expect(confirm.scroll).toBeNull();
  expect(confirm.inView, `Confirm ${confirm.box}`).toBe(true);
  expect(confirm.hit).toBe(true);
});
