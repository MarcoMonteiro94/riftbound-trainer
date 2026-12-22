import { expect, test, type Page } from "@playwright/test";
import { findCatalogCard } from "../../src/lib/sim/cards";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function withArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const PROTECTED_ROUTE =
  /^\/(play|practice|online|decks|cards|cosmetics|tutorial|offline|dev)(\/|\?|$)/;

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

// #1042: the default E2E project is signed in; guest specs get a clean browser.
test.describe("public landing for guests (#1043)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("guest at / sees the public landing with its own header/footer, not the workspace shell", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("public-landing")).toBeVisible();
    await expect(page.getByTestId("landing-header")).toBeVisible();
    await expect(page.getByTestId("landing-footer")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
    await expect(page.getByTestId("site-header")).toHaveCount(0);
    await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
    await expect(page.getByTestId("site-footer")).toHaveCount(0);
    await expect(page.getByTestId("landing")).toHaveCount(0);

    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toContainText("Riftbound Trainer");
    await expect(page.getByTestId("public-landing-lead")).toContainText("fan-made");

    for (const text of [
      "Online 1v1",
      "Deck builder & import",
      "Card library",
      "Practice & AI",
      "Play anywhere",
      ...(COSMETICS_ENABLED ? ["Cosmetics"] : []),
      "Create your account",
      "Pick or build a deck",
      "Take the board",
    ]) {
      await expect(
        page
          .getByTestId("public-landing")
          .getByText(text, { exact: false })
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
    }
    if (!COSMETICS_ENABLED) {
      await expect(page.getByTestId("public-landing")).not.toContainText(/cosmetic/i);
      await expect(page.getByTestId("public-landing")).not.toContainText(
        /playmat|card back|alternate art/i,
      );
      await expect(page.getByTestId("public-landing-feature")).toHaveCount(5);
    }
    await expect(page.getByTestId("public-landing-step")).toHaveCount(3);
    await expect(page.getByTestId("public-landing-online")).toBeVisible();
    await expect(page.getByTestId("public-landing-showcase")).toBeVisible();
    const footer = page.getByTestId("landing-footer");
    await expect(footer).toContainText("not affiliated with or endorsed by Riot Games");
    await expect(footer).toContainText("fan-made");
  });

  test("guest CTAs go to /login and every link avoids protected routes", async ({ page }) => {
    await page.goto("/");
    const links = await page
      .getByTestId("public-landing")
      .locator("a[href]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
    expect(links.length).toBeGreaterThan(5);
    for (const href of links) {
      expect(href).toMatch(/^(\/($|login(\?mode=create)?)|#[\w-]+|https:\/\/rifthunt\.com\/)$/);
      expect(href).not.toMatch(PROTECTED_ROUTE);
    }

    const create = page.getByTestId("public-landing-create-cta");
    await expect(create).toHaveAttribute("href", "/login?mode=create");
    await expect(create).toContainText("Create free account");
    await create.click();
    await expect(page).toHaveURL(/\/login\?mode=create$/);
    await expect(page.getByRole("heading", { level: 1, name: "Create account" })).toBeVisible();
    await expect(page.getByTestId("login-mode-create")).toHaveAttribute("aria-selected", "true");

    await page.goto("/");
    const how = page.getByTestId("public-landing-how-it-works-cta");
    await expect(how).toHaveAttribute("href", "#how-it-works");
    await how.click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await expect(page.getByTestId("public-landing-how-it-works")).toBeVisible();

    await page.goto("/");
    await page.getByTestId("public-landing-sign-in-cta").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  });

  test("Continue with Google on the landing signs in and opens the signed-in home", async ({
    page,
  }) => {
    await page.goto("/");
    const google = page.getByTestId("public-landing-google-cta");
    await expect(google).toBeEnabled();
    await expect(google).toContainText("Continue with Google");
    await google.click();
    await expect(page).toHaveURL((url) => url.pathname === "/");
    await expect(page.getByTestId("public-landing")).toHaveCount(0);
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toBeAttached();
    const cookies = await page.context().cookies();
    expect(
      cookies.filter(
        (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("auth-token"),
      ).length,
    ).toBeGreaterThan(0);
  });

  test("the landing fits 1440x900, 390x844, 360x740 and 844x390 without overflow or clipped text", async ({
    page,
  }) => {
    await withArt(page);
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
      { width: 360, height: 740 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByTestId("public-landing")).toBeVisible();
      expect(await overflow(page), `${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(0);

      const clipped = await page
        .getByTestId("public-landing")
        .locator("h1, h2, h3, p, a, button, li")
        .evaluateAll((els) =>
          els
            .filter((el) => {
              const style = getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") return false;
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) return false;
              if (rect.left < -1 || rect.right > window.innerWidth + 1) return true;
              return el.scrollWidth > el.clientWidth + 1 && style.overflow !== "auto";
            })
            .map((el) => `${el.tagName}:${el.textContent?.trim().slice(0, 40)}`),
        );
      expect(clipped, `${viewport.width}x${viewport.height}`).toEqual([]);

      if (viewport.width <= 430) {
        const targets = await page
          .getByTestId("public-landing")
          .locator("a, button")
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
                width: el.getBoundingClientRect().width,
              })),
          );
        for (const target of targets) {
          expect(target.height, target.label).toBeGreaterThanOrEqual(44);
          expect(target.width, target.label).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });

  test("real catalog art and names appear in the landing previews", async ({ page }) => {
    await withArt(page);
    await page.goto("/");
    const cards = page.getByTestId("public-landing").locator("[data-card-name]");
    const count = await cards.count();
    expect(count).toBeGreaterThan(3);
    const names = await cards.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-card-name") ?? ""),
    );
    for (const name of names) expect(findCatalogCard(name), name).toBeTruthy();
    const images = page.getByTestId("public-landing").locator("img");
    expect(await images.count()).toBeGreaterThan(3);
    const first = images.first();
    await first.scrollIntoViewIfNeeded();
    await expect
      .poll(() => first.evaluate((el: HTMLImageElement) => el.currentSrc.includes("/_next/image")))
      .toBe(true);
  });

  test("the landing text meets AA contrast in dark and light", async ({ page }) => {
    await page.goto("/");
    const check = async () => {
      for (const selector of [
        '[data-testid="public-landing-lead"]',
        '[data-testid="public-landing-create-cta"]',
        '[data-testid="public-landing-sign-in-cta"]',
        '[data-testid="public-landing-google-cta"]',
        '[data-testid="public-landing-feature"] p',
        '[data-testid="public-landing-step"] p',
        '[data-testid="public-landing-online"] p',
        '[data-testid="public-landing-footnote"]',
      ]) {
        const style = await styleOf(page, selector);
        expect(contrast(style.color, style.background), selector).toBeGreaterThanOrEqual(4.5);
      }
    };
    await check();
    await page.getByTestId("theme-toggle").first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.waitForTimeout(260);
    await check();
  });

  test("prefers-reduced-motion turns the landing fan animation off", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const fanCard = page.getByTestId("public-landing-fan-card").first();
    await expect(fanCard).toBeVisible();
    const motion = await fanCard.evaluate((el) => {
      const style = getComputedStyle(el);
      return { animationName: style.animationName, transitionDuration: style.transitionDuration };
    });
    expect(motion.animationName).toBe("none");
    expect(motion.transitionDuration).toBe("0s");
  });

  test("a guest sign-in from the landing CTA lands on the workspace home", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("public-landing-sign-in-cta").click();
    await page.getByTestId("login-email").fill("player@riftbound.gg");
    await page.getByTestId("login-password").fill("correcthorse");
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("public-landing")).toHaveCount(0);
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toBeAttached();
  });
});

test.describe("signed-in home (#1043)", () => {
  test("logged-in / keeps the workspace home instead of the marketing landing", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("public-landing")).toHaveCount(0);
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toBeAttached();
    await expect(page.getByTestId("site-header")).toBeVisible();
    await expect(page.getByTestId("site-footer")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Study every card.");
  });
});
