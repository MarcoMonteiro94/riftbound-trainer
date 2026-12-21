import { expect, test, type Page } from "@playwright/test";

// #1126: on phones the /play "Change deck" link (#saved-decks) jumped so the
// "Saved decks" heading sat behind the 54px sticky topbar. The destination
// heading and the "New deck" CTA must land fully below the topbar, hit-testable,
// both from the click, the keyboard and a directly opened URL hash.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const CASES = {
  mobile: [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ],
  desktop: [{ width: 1440, height: 900 }],
} as const;

type Case = { readonly width: number; readonly height: number };

const casesForProject = (): readonly Case[] =>
  CASES[test.info().project.name as keyof typeof CASES] ?? CASES.mobile;

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

async function setTheme(page: Page, theme: "dark" | "light") {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("riftbound.theme", next);
    } catch {
      // Storage blocked: the attribute still pins the theme.
    }
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function waitForScrollToSettle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let stable = 0;
        const tick = () => {
          if (window.scrollY === last) stable += 1;
          else {
            last = window.scrollY;
            stable = 0;
          }
          if (stable >= 20) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

async function measureSavedDecks(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('[data-testid="site-header"]');
    const section = document.querySelector<HTMLElement>("#saved-decks");
    const heading = document.querySelector<HTMLElement>("#saved-title");
    const newDeck =
      section?.querySelector<HTMLAnchorElement>('a[href="/decks/new"]:not([aria-label])') ?? null;
    if (header === null || section === null || heading === null || newDeck === null) {
      throw new Error("Missing saved decks anchor elements");
    }
    const box = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      };
    };
    const hits = (element: Element, rect: ReturnType<typeof box>) => {
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (hit === element || element.contains(hit));
    };
    const headerRect = box(header);
    const sectionRect = box(section);
    const headingRect = box(heading);
    const newDeckRect = box(newDeck);
    return {
      hash: location.hash,
      scrollY: window.scrollY,
      viewportHeight: window.innerHeight,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      headerPosition: getComputedStyle(header).position,
      headerTop: headerRect.top,
      headerBottom: headerRect.bottom,
      sectionTop: sectionRect.top,
      headingText: heading.textContent?.trim() ?? "",
      headingTop: headingRect.top,
      headingBottom: headingRect.bottom,
      headingHeight: headingRect.height,
      headingHit: hits(heading, headingRect),
      newDeckText: newDeck.textContent?.trim() ?? "",
      newDeckTop: newDeckRect.top,
      newDeckBottom: newDeckRect.bottom,
      newDeckHeight: newDeckRect.height,
      newDeckHit: hits(newDeck, newDeckRect),
    };
  });
}

async function expectSavedDecksBelowTopbar(page: Page) {
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#saved-decks");
  await expect(page.getByTestId("play-hub")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await waitForScrollToSettle(page);
  const metrics = await measureSavedDecks(page);
  expect(metrics.overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  expect(metrics.headerPosition).toBe("sticky");
  expect(metrics.headerTop).toBe(0);
  expect(metrics.headerBottom).toBeGreaterThan(0);
  expect(metrics.headingText).toBe("Saved decks");
  expect(metrics.newDeckText).toBe("New deck");
  expect(
    metrics.headingTop,
    `Saved decks heading top ${metrics.headingTop} is below the sticky topbar bottom ${metrics.headerBottom}`,
  ).toBeGreaterThanOrEqual(metrics.headerBottom);
  expect(
    metrics.newDeckTop,
    `New deck link top ${metrics.newDeckTop} is below the sticky topbar bottom ${metrics.headerBottom}`,
  ).toBeGreaterThanOrEqual(metrics.headerBottom);
  expect(metrics.headingBottom, "heading inside the viewport").toBeLessThanOrEqual(
    metrics.viewportHeight,
  );
  expect(metrics.newDeckBottom, "New deck inside the viewport").toBeLessThanOrEqual(
    metrics.viewportHeight,
  );
  expect(metrics.headingHit, "elementFromPoint at heading center hits the heading").toBe(true);
  expect(metrics.newDeckHit, "elementFromPoint at New deck center hits the link").toBe(true);
  expect(metrics.headingHeight, "heading has a rendered height").toBeGreaterThan(20);
  expect(metrics.newDeckHeight, "New deck link keeps a 44px touch target").toBeGreaterThanOrEqual(
    44,
  );
}

test("Change deck lands Saved decks and New deck below the sticky topbar", async ({ page }) => {
  for (const viewport of casesForProject()) {
    for (const theme of ["dark", "light"] as const) {
      await test.step(`${viewport.width}x${viewport.height} ${theme}`, async () => {
        await page.setViewportSize(viewport);
        await page.goto("about:blank");
        await page.goto("/play");
        await expect(page.getByTestId("play-hub")).toBeVisible();
        await setTheme(page, theme);

        const changeDeck = page.locator('a[href="#saved-decks"]');
        await expect(changeDeck).toHaveText("Change deck");
        await expect(changeDeck).toBeVisible();
        const target = await changeDeck.boundingBox();
        expect(target, "Change deck bounding box").not.toBeNull();
        expect(target!.height, "Change deck keeps a 44px touch target").toBeGreaterThanOrEqual(44);

        await changeDeck.click();
        await expectSavedDecksBelowTopbar(page);
      });
    }
  }
});

test("Change deck hash link stays focusable and works from the keyboard", async ({ page }) => {
  for (const viewport of casesForProject()) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await page.goto("about:blank");
      await page.goto("/play");
      await expect(page.getByTestId("play-hub")).toBeVisible();

      const changeDeck = page.locator('a[href="#saved-decks"]');
      await expect(changeDeck).toHaveAttribute("href", "#saved-decks");
      await changeDeck.focus();
      await expect(changeDeck).toBeFocused();
      await page.keyboard.press("Enter");
      await expectSavedDecksBelowTopbar(page);

      const newDeck = page.getByRole("link", { name: "New deck", exact: true });
      await expect(newDeck).toHaveAttribute("href", "/decks/new");
      await newDeck.focus();
      await expect(newDeck).toBeFocused();
    });
  }
});

test("Direct /play#saved-decks opens with Saved decks below the sticky topbar", async ({
  page,
}) => {
  for (const viewport of casesForProject()) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await page.goto("about:blank");
      await page.goto("/play#saved-decks");
      await expectSavedDecksBelowTopbar(page);
    });
  }
});
