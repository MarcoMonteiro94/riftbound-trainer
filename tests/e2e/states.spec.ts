import { expect, test, type Page } from "@playwright/test";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function luminance(rgb: string): number {
  const values = rgb
    .match(/\d+(?:\.\d+)?/g)!
    .slice(0, 3)
    .map(Number);
  const channels = values.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

async function styleOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const rgba = (value: string) => {
        const parts = (value.match(/[\d.]+/g) ?? []).map(Number);
        return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
      };
      const layers: ReturnType<typeof rgba>[] = [];
      let node: Element | null = el;
      while (node) {
        const layer = rgba(getComputedStyle(node).backgroundColor);
        if (layer.a > 0) {
          layers.unshift(layer);
          if (layer.a >= 1) break;
        }
        node = node.parentElement;
      }
      let r = 255;
      let g = 255;
      let b = 255;
      for (const layer of layers) {
        r = layer.r * layer.a + r * (1 - layer.a);
        g = layer.g * layer.a + g * (1 - layer.a);
        b = layer.b * layer.a + b * (1 - layer.a);
      }
      const box = (el as HTMLElement).getBoundingClientRect();
      return {
        color: getComputedStyle(el).color,
        background: `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`,
        height: box.height,
        outlineWidth: getComputedStyle(el).outlineWidth,
        outlineStyle: getComputedStyle(el).outlineStyle,
      };
    });
}

test("an unknown route shows Page not found inside the shell with working links", async ({
  page,
}) => {
  await page.goto("/this-route-does-not-exist");
  const heading = page.getByRole("heading", { level: 1, name: "Page not found" });
  await expect(heading).toBeVisible();
  await expect(page.getByTestId("site-header")).toBeVisible();
  await expect(page.getByTestId("site-footer")).toBeVisible();
  if (isMobile(page)) await expect(page.getByTestId("mobile-tab-bar")).toBeVisible();
  await expect(page.getByText("This page could not be found")).toHaveCount(0);
  await expect(page.getByTestId("not-found")).toBeVisible();

  // The heading receives focus on load, then Tab reaches the first action.
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      text: el?.textContent?.trim(),
      outlineWidth: el ? getComputedStyle(el).outlineWidth : "",
      outlineStyle: el ? getComputedStyle(el).outlineStyle : "",
    };
  });
  expect(focused.text).toBe("Play");
  expect(focused.outlineStyle).not.toBe("none");
  expect(focused.outlineWidth).not.toBe("0px");

  for (const [name, href] of [
    ["Play", "/play"],
    ["Cards", "/cards"],
    ["Decks", "/decks"],
  ] as const) {
    const link = page.getByTestId("not-found").getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId("not-found").getByRole("link", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByTestId("play-hub")).toBeVisible();
});

test("Page not found has no horizontal overflow and reaches AA contrast in both themes", async ({
  page,
}) => {
  await page.goto("/missing-page");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const check = async () => {
    for (const selector of [
      '[data-testid="not-found"] h1',
      '[data-testid="not-found"] p',
      '[data-testid="not-found"] a',
    ]) {
      const style = await styleOf(page, selector);
      expect(contrast(style.color, style.background), selector).toBeGreaterThanOrEqual(4.5);
    }
  };
  await check();
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  // Let the 120ms theme colour transition settle before sampling contrast.
  await page.waitForTimeout(250);
  await check();
});

test("an unknown deck id shows the deck not-found or unavailable screen inside the shell", async ({
  page,
}) => {
  await page.goto("/decks/00000000-0000-4000-8000-000000000000");
  const found = page.getByTestId("deck-not-found");
  const unavailable = page.getByTestId("deck-load-error");
  await expect(found.or(unavailable)).toBeVisible();
  await expect(page.getByTestId("site-header")).toBeVisible();
  await expect(page.getByTestId("site-footer")).toBeVisible();
  await expect(page.getByText("This page could not be found")).toHaveCount(0);
  if (await found.isVisible()) {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deck not found");
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
  } else {
    // Without a database the honest unavailable notice stays distinct from not-found.
    await expect(unavailable).toContainText("Saved decks are unavailable");
    await expect(found).toHaveCount(0);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a render error shows the error boundary with the shell, resets and keeps navigation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/boundary-test");
  const heading = page.getByRole("heading", { level: 1, name: "Something went wrong" });
  await expect(heading).toBeVisible();
  await expect(page.getByTestId("error-boundary")).toBeVisible();
  await expect(page.getByTestId("site-header")).toBeVisible();
  await expect(page.getByTestId("site-footer")).toBeVisible();
  await expect(page.getByText("This page could not be found")).toHaveCount(0);
  await expect(page.getByText("Application error")).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  const style = await styleOf(page, '[data-testid="error-boundary"] button');
  expect(contrast(style.color, style.background)).toBeGreaterThanOrEqual(4.5);
  expect(style.height).toBeGreaterThanOrEqual(44);

  // Reset re-renders the segment; the probe throws again, so the screen stays
  // up while the shell keeps navigating without a full reload.
  await page.getByTestId("error-boundary").getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("error-boundary")).toBeVisible();
  const scope = isMobile(page)
    ? page.getByTestId("mobile-tab-bar")
    : page.getByTestId("site-sidebar");
  await scope.getByRole("link", { name: "Cards", exact: true }).click();
  await expect(page).toHaveURL(/\/cards$/);
});

test("the error boundary offers Play as a way back", async ({ page }) => {
  await page.goto("/boundary-test");
  await page.getByTestId("error-boundary").getByRole("link", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByTestId("play-hub")).toBeVisible();
});
