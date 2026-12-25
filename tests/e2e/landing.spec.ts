import { expect, test, type Page } from "@playwright/test";
import { findCatalogCard } from "../../src/lib/sim/cards";
import { pinOneGame } from "./helpers";

test.beforeEach(({ page }) => pinOneGame(page));

// A 1x1 PNG: answer the browser's /_next/image request instead of the network
// (the Next optimizer fetches the remote art server-side).
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function withArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

const landing = (page: Page) => page.getByTestId("landing");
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

test("hero shows the headline and the two CTAs navigate", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByTestId("landing-hero");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Study every card.");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Riftbound Trainer");
  const play = hero.getByRole("link", { name: "Play online" });
  const browse = hero.getByRole("link", { name: "Browse cards" });
  await expect(play).toBeVisible();
  await expect(browse).toBeVisible();
  await expect(play).toHaveAttribute("href", "/online");
  await expect(browse).toHaveAttribute("href", "/cards");
  await play.click();
  await expect(page).toHaveURL(/\/online$/);
  await page.goto("/");
  await browse.click();
  await expect(page).toHaveURL(/\/cards$/);
});

test("the landing search sends the term to /cards", async ({ page }) => {
  await page.goto("/");
  const search = landing(page).getByRole("searchbox", { name: "Search cards" });
  await expect(search).toBeVisible();
  await search.fill("Incinerate");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/cards\?q=Incinerate/);
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("Incinerate");
  await expect(page.getByTestId("card-tile").filter({ hasText: "Incinerate" })).toHaveCount(1);
});

test("featured cards, starters and the spotlight use real catalog art and names", async ({
  page,
}) => {
  await withArt(page);
  await page.goto("/");
  const featured = landing(page).getByTestId("landing-featured-card");
  await expect(featured).toHaveCount(6);
  const names = await featured.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-card-name") ?? ""),
  );
  for (const name of names) {
    expect(findCatalogCard(name), name).toBeTruthy();
  }
  const featuredText = await featured.allInnerTexts();
  for (const [index, name] of names.entries()) {
    expect(featuredText[index]).toContain(name);
    const img = featured.nth(index).locator("img");
    await expect(img).toHaveAttribute("src", /\/_next\/image/);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        img.evaluate(
          (el: HTMLImageElement) => el.complete && el.currentSrc.includes("/_next/image"),
        ),
      )
      .toBe(true);
  }

  const starters = landing(page).getByTestId("landing-starter");
  await expect(starters).toHaveCount(2);
  await expect(landing(page)).toContainText("Annie – Dark Child");
  await expect(landing(page)).toContainText("Garen – Might of Demacia");
  await expect(starters.first().locator("img")).toHaveCount(3);

  const spotlight = landing(page).getByTestId("landing-spotlight");
  await expect(spotlight).toBeVisible();
  const spotlightName = (await spotlight.getAttribute("data-card-name")) ?? "";
  expect(findCatalogCard(spotlightName), spotlightName).toBeTruthy();
  await expect(spotlight).toContainText(spotlightName);
  // #665: rules text uses the card-detail renderer, no raw markup.
  await expect(spotlight.getByTestId("card-text")).toBeVisible();
  await expect(spotlight.getByTestId("card-text")).not.toContainText(/[[\]]|:rb_/);
  const spotImg = spotlight.locator("img");
  await spotImg.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      spotImg.evaluate(
        (el: HTMLImageElement) => el.complete && el.currentSrc.includes("/_next/image"),
      ),
    )
    .toBe(true);

  // No broken image anywhere on the landing (scroll each lazy image into view first).
  const imgs = landing(page).locator("img");
  const count = await imgs.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const img = imgs.nth(i);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        img.evaluate(
          (el: HTMLImageElement) => el.complete && el.currentSrc.includes("/_next/image"),
        ),
      )
      .toBe(true);
  }
});

test("the spotlight is deterministic and the play tiles point to real modes", async ({ page }) => {
  await page.goto("/");
  const first = await landing(page).getByTestId("landing-spotlight").getAttribute("data-card-name");
  await page.reload();
  const second = await landing(page)
    .getByTestId("landing-spotlight")
    .getAttribute("data-card-name");
  expect(second).toBe(first);

  await expect(
    landing(page).getByRole("heading", { name: "Don't just collect: play" }),
  ).toBeVisible();
  const tiles = landing(page).getByTestId("landing-play-tile");
  await expect(tiles).toHaveCount(4);
  await expect(tiles.nth(0)).toHaveAttribute("href", "/online");
  await expect(tiles.nth(0)).toContainText("Online 1v1");
  await expect(tiles.nth(0)).toContainText("Find a match");
  await expect(tiles.nth(1)).toHaveAttribute("href", "/practice?vs=bot");
  await expect(tiles.nth(2)).toHaveAttribute("href", "/decks/new");
  await expect(tiles.nth(3)).toHaveAttribute("href", "/practice?vs=hotseat");

  await expect(landing(page).getByRole("link", { name: "Browse the library" })).toHaveAttribute(
    "href",
    "/cards",
  );
  await expect(landing(page).getByRole("link", { name: "Open the deck builder" })).toHaveAttribute(
    "href",
    "/decks/new",
  );
  await expect(landing(page).getByRole("link", { name: "Choose a mode" })).toHaveAttribute(
    "href",
    "/play",
  );

  const online = landing(page).getByTestId("landing-online-teaser");
  await expect(online).not.toContainText("Coming soon");
  await expect(online).not.toContainText("Not available yet");
  await expect(online).toHaveAttribute("href", "/online");

  // No link points at a route that does not exist on this site.
  const hrefs = await landing(page)
    .getByRole("link")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
  for (const href of hrefs) {
    expect(href).toMatch(/^(\/($|play|online|cards|decks|practice)|https:\/\/)/);
  }
});

test("desktop hero is two columns and mobile stacks it", async ({ page }) => {
  await page.goto("/");
  const copyLocator = page.getByTestId("landing-hero-copy");
  const sideLocator = page.getByTestId("landing-hero-side");
  await expect(copyLocator).toBeVisible();
  await expect(sideLocator).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const copy = await copyLocator.boundingBox();
  const side = await sideLocator.boundingBox();
  expect(copy).not.toBeNull();
  expect(side).not.toBeNull();
  if (isMobile(page)) {
    expect(side!.y).toBeGreaterThanOrEqual(copy!.y + copy!.height - 1);
  } else {
    expect(copy!.x + copy!.width).toBeLessThanOrEqual(side!.x + 1);
    expect(Math.abs(copy!.y - side!.y)).toBeLessThan(120);
  }
});

test("mobile 390 has no horizontal overflow, clipped text or small targets", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone composition only");
  await withArt(page);
  await page.goto("/");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  const clipped = await landing(page)
    .locator("h1, h2, h3, p, a, button, input")
    .evaluateAll((els) =>
      els
        .filter((el) => {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") return false;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          if (rect.left < -1 || rect.right > window.innerWidth + 1) return true;
          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return false;
          return el.scrollWidth > el.clientWidth + 1 && style.overflow !== "auto";
        })
        .map((el) => `${el.tagName}:${el.textContent?.trim().slice(0, 40)}`),
    );
  expect(clipped).toEqual([]);

  const targets = await landing(page)
    .locator("a, button, input")
    .evaluateAll((els) =>
      els
        .filter((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            rect.width > 0 &&
            rect.height > 0 &&
            !el.closest("[aria-hidden='true']")
          );
        })
        .map((el) => ({
          label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30),
          height: el.getBoundingClientRect().height,
        })),
    );
  for (const target of targets) {
    expect(target.height, target.label).toBeGreaterThanOrEqual(44);
  }
});

test("prefers-reduced-motion turns landing animations off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const fanCard = page.getByTestId("landing-hero-fan-card").first();
  await expect(fanCard).toBeVisible();
  const motion = await fanCard.evaluate((el) => {
    const style = getComputedStyle(el);
    return { animationName: style.animationName, transitionDuration: style.transitionDuration };
  });
  expect(motion.animationName).toBe("none");
  expect(motion.transitionDuration).toBe("0s");
});

test("when card art fails the landing keeps real names and no broken image", async ({ page }) => {
  await page.route("**/_next/image*", (route) => route.abort());
  await page.goto("/");
  await expect(landing(page).locator("img")).toHaveCount(0);
  await expect(landing(page).getByTestId("landing-featured-card").first()).toContainText(
    "Annie - Dark Child",
  );
  await expect(landing(page).getByTestId("landing-spotlight")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("landing text meets AA contrast in dark and light", async ({ page }) => {
  await page.goto("/");
  const check = async () => {
    for (const selector of [
      '[data-testid="landing-lead"]',
      '[data-testid="landing-primary-cta"]',
      '[data-testid="landing-secondary-cta"]',
      '[data-testid="landing-band-text"]',
      '[data-testid="landing-play-tile"] p',
      '[data-testid="landing-spotlight-meta"]',
      '[data-testid="landing-online-teaser"]',
      '[data-testid="landing-overline"]',
    ]) {
      const style = await styleOf(page, selector);
      expect(contrast(style.color, style.background), selector).toBeGreaterThanOrEqual(4.5);
    }
  };
  await check();
  await page.getByTestId("theme-toggle").first().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  // The color transition is 140ms; read the settled colors.
  await page.waitForTimeout(300);
  await check();
});

test("landing starter cards open a match with that starter (#817)", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.goto("/");
  const annie = page.locator('[data-testid="landing-starter"][data-starter="annie"]');
  const garen = page.locator('[data-testid="landing-starter"][data-starter="garen"]');
  const annieHref = await annie.getAttribute("href");
  const garenHref = await garen.getAttribute("href");
  expect(annieHref).not.toBe(garenHref);
  expect(annieHref).not.toBe("/play");
  expect(garenHref).not.toBe("/play");

  for (const { id, other } of [
    { id: "annie", other: "garen" },
    { id: "garen", other: "annie" },
  ] as const) {
    await page.goto("/");
    await page.evaluate(() => window.localStorage.clear());
    await page.goto("/");
    await page.locator(`[data-testid="landing-starter"][data-starter="${id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/practice\\?.*p1=${id}`));
    await expect(page).toHaveURL(/seed=\d+/);
    const url = new URL(page.url());
    expect(url.searchParams.get("p1")).toBe(id);
    expect(url.searchParams.get("p2")).toBe(other);
    expect(url.searchParams.get("vs")).toBe("bot");
    await expect(page.getByTestId("match-header")).toBeVisible();
  }
});
