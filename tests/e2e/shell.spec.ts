import { expect, test, type Page } from "@playwright/test";

const SHELL_ROUTES = [
  { path: "/", active: null },
  { path: "/play", active: "Play" },
  { path: "/cards", active: "Cards" },
  { path: "/decks", active: "Decks" },
] as const;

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
      return {
        color: getComputedStyle(el).color,
        background: `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`,
      };
    });
}

test("shell appears on every top-level route with the active page marked", async ({ page }) => {
  for (const route of SHELL_ROUTES) {
    await page.goto(route.path);
    await expect(page.getByTestId("site-header")).toBeVisible();
    await expect(page.getByTestId("site-footer")).toBeVisible();
    if (isMobile(page)) {
      await expect(page.getByTestId("mobile-tab-bar")).toBeVisible();
      await expect(
        page.getByTestId("site-header").getByRole("link", { name: "Cards" }),
      ).toBeHidden();
      for (const label of ["Play", "Cards", "Decks"]) {
        const link = page
          .getByTestId("mobile-tab-bar")
          .getByRole("link", { name: label, exact: true });
        await expect(link).toBeVisible();
        const box = (await link.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        if (route.active === label) await expect(link).toHaveAttribute("aria-current", "page");
        else await expect(link).not.toHaveAttribute("aria-current");
      }
      await expect(page.getByTestId("mobile-tab-bar")).toHaveCSS("position", "fixed");
    } else {
      await expect(page.getByTestId("mobile-tab-bar")).toBeHidden();
      for (const label of ["Play", "Cards", "Decks"]) {
        const link = page
          .getByTestId("site-header")
          .getByRole("link", { name: label, exact: true });
        await expect(link).toBeVisible();
        if (route.active === label) await expect(link).toHaveAttribute("aria-current", "page");
        else await expect(link).not.toHaveAttribute("aria-current");
      }
    }
    await expect(page.getByTestId("site-header")).toHaveCSS("position", "sticky");
  }
});

test("the shell links navigate between sections", async ({ page }) => {
  await page.goto("/");
  const scope = isMobile(page)
    ? page.getByTestId("mobile-tab-bar")
    : page.getByTestId("site-header");
  await scope.getByRole("link", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/\/play$/);
  await scope.getByRole("link", { name: "Cards", exact: true }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await scope.getByRole("link", { name: "Decks", exact: true }).click();
  await expect(page).toHaveURL(/\/decks$/);
  if (isMobile(page)) {
    await scope.getByRole("link", { name: "Play", exact: true }).click();
    await expect(page).toHaveURL(/\/play$/);
    await page.goto("/");
    await expect(
      page.getByTestId("site-header").getByRole("link", { name: /home/i }),
    ).toBeVisible();
  } else {
    await page.getByTestId("site-header").getByRole("link", { name: "Play now" }).click();
    await expect(page).toHaveURL(/\/play$/);
  }
});

test("/practice keeps the shell off the board and offers the way back to /play", async ({
  page,
}) => {
  await page.goto("/practice?seed=1");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("site-footer")).toHaveCount(0);
  await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
  await expect(page.getByTestId("site-header")).toHaveCount(0);
  const back = page.getByTestId("match-header").getByRole("link", { name: "Play" });
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute("href", "/play");
  await back.click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByTestId("site-footer")).toBeVisible();
});

test("the theme toggle switches, persists and paints before the first frame", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  const body = page.locator("body");
  await expect(body).toHaveCSS("background-color", "rgb(13, 21, 27)");
  const toggle = page.getByTestId("theme-toggle").first();
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(body).toHaveCSS("background-color", "rgb(245, 241, 232)");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(body).toHaveCSS("background-color", "rgb(245, 241, 232)");
  await page.getByTestId("theme-toggle").first().click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(body).toHaveCSS("background-color", "rgb(13, 21, 27)");

  // With a saved light preference the head script sets the attribute before
  // the body parses, so the first frame is already light.
  await page.addInitScript(() => {
    try {
      localStorage.setItem("riftbound.theme", "light");
    } catch {
      // about:blank has no storage
    }
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(body).toHaveCSS("background-color", "rgb(245, 241, 232)");
});

test("shell text meets AA contrast in dark and light", async ({ page }) => {
  await page.goto("/");
  const check = async () => {
    const body = await styleOf(page, "body");
    expect(contrast(body.color, body.background)).toBeGreaterThanOrEqual(4.5);
    const nav = await styleOf(page, '[data-testid="site-header"] a');
    expect(contrast(nav.color, nav.background)).toBeGreaterThanOrEqual(4.5);
    const footerLink = await styleOf(page, '[data-testid="site-footer"] a');
    expect(contrast(footerLink.color, footerLink.background)).toBeGreaterThanOrEqual(4.5);
    const cta = await styleOf(page, '[data-testid="site-header"] a[href="/play"]:last-child');
    expect(contrast(cta.color, cta.background)).toBeGreaterThanOrEqual(4.5);
  };
  await check();
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await check();
});

test("no shell route overflows horizontally at 390x844", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone width check");
  for (const route of [
    "/",
    "/play",
    "/cards",
    "/decks",
    "/practice?seed=1",
    "/decks/import",
    "/decks/new",
  ]) {
    await page.goto(route);
    expect(await overflow(page), route).toBeLessThanOrEqual(0);
  }
});
