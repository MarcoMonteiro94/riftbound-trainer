/**
 * #1280: a área de cosméticos fica escondida atrás de uma flag desligada por
 * padrão. Sem flag não há link nem menção na sidebar, na conta ou na landing,
 * /cosmetics redireciona para uma página existente sem loop de login e o layout
 * não ganha buraco nem divisória sobrando em 1440x900, 390x844 e 844x390.
 */
import { expect, test, type Page } from "@playwright/test";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

test.skip(COSMETICS_ENABLED, "cosmetics area is enabled");

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "390x844", width: 390, height: 844 },
  { name: "844x390", width: 844, height: 390 },
] as const;
const THEMES = ["dark", "light"] as const;
const FORBIDDEN = /cosmetics|playmats?|card\s?backs?|alternate(?:\s+card)?\s+art|alt\s+art/i;

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function stubImages(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function applyTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.evaluate((value) => {
    try {
      localStorage.setItem("riftbound.theme", value);
    } catch {
      // no storage on the current document
    }
  }, theme);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => document.body.innerText);
}

async function expectNoHorizontalOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, where).toBeLessThanOrEqual(0);
}

async function expectNoCosmeticsLink(page: Page) {
  await expect(page.locator('a[href*="/cosmetics"]')).toHaveCount(0);
  await expect(page.getByTestId("shell-cosmetics")).toHaveCount(0);
  await expect(page.getByTestId("account-cosmetics")).toHaveCount(0);
}

test.describe("signed-in workspace hides cosmetics (#1280)", () => {
  test("sidebar and account have no cosmetics entry, no gap and no leftover divider", async ({
    page,
  }) => {
    await stubImages(page);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of THEMES) {
        await page.goto("/play");
        await applyTheme(page, theme);
        await expect(page.getByTestId("play-hub")).toBeVisible();
        await expectNoCosmeticsLink(page);
        expect(await visibleText(page), `play ${viewport.name} ${theme}`).not.toMatch(FORBIDDEN);
        await expectNoHorizontalOverflow(page, `/play ${viewport.name} ${theme}`);

        if (viewport.width >= 980) {
          const sidebar = page.getByTestId("site-sidebar");
          await expect(sidebar).toBeVisible();
          const footFirst = await sidebar.evaluate((el) => {
            const foot = el.querySelector<HTMLElement>(
              '[data-testid="shell-account"]',
            )?.parentElement;
            return foot?.firstElementChild?.getAttribute("data-testid") ?? null;
          });
          expect(footFirst, "sidebar account stays at the top of the footer").toBe("shell-account");
          const sidebarGap = await sidebar.evaluate((el) => {
            const account = el.querySelector<HTMLElement>('[data-testid="shell-account"]')!;
            const foot = account.parentElement!;
            return account.getBoundingClientRect().top - foot.getBoundingClientRect().top;
          });
          expect(sidebarGap, "no reserved row for the hidden link").toBeLessThanOrEqual(16);
        } else {
          await expect(page.getByTestId("mobile-tab-bar")).toBeVisible();
          await expect(
            page.getByTestId("mobile-tab-bar").getByRole("link", { name: /cosmetics/i }),
          ).toHaveCount(0);
        }

        await page.goto("/account");
        await applyTheme(page, theme);
        const account = page.getByTestId("account-screen");
        await expect(account).toBeVisible();
        await expectNoCosmeticsLink(page);
        expect(await visibleText(page), `account ${viewport.name} ${theme}`).not.toMatch(FORBIDDEN);
        await expectNoHorizontalOverflow(page, `/account ${viewport.name} ${theme}`);
        await expect(page.getByTestId("account-continue")).toBeVisible();
        await expect(page.getByTestId("account-sign-out")).toBeVisible();

        const boxes = await account
          .locator(
            '[data-testid="account-sign-out"], [data-testid="account-continue"], [data-testid="account-you"]',
          )
          .evaluateAll((els) =>
            els
              .map((el) => {
                const rect = el.getBoundingClientRect();
                return { top: rect.top, bottom: rect.bottom };
              })
              .sort((a, b) => a.top - b.top),
          );
        for (let index = 1; index < boxes.length; index += 1) {
          const gap = Math.round(boxes[index]!.top - boxes[index - 1]!.bottom);
          expect(gap).toBeGreaterThanOrEqual(0);
          expect(gap, "no extra hole where Cosmetics was").toBeLessThanOrEqual(16);
        }
      }
    }
  });
});

test.describe("guest landing hides cosmetics (#1280)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("no feature card or promise of playmat/card back/alt art at the three viewports and themes", async ({
    page,
  }) => {
    await stubImages(page);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of THEMES) {
        await page.goto("/");
        await applyTheme(page, theme);
        const landing = page.getByTestId("public-landing");
        await expect(landing).toBeVisible();
        await expectNoCosmeticsLink(page);
        const text = await landing.evaluate((el) => (el as HTMLElement).innerText);
        expect(text, `landing ${viewport.name} ${theme}`).not.toMatch(FORBIDDEN);
        expect(text).not.toContain("Cosmetics");

        const features = landing.getByTestId("public-landing-feature");
        await expect(features).toHaveCount(5);
        await expect(landing.getByRole("heading", { name: "Cosmetics", exact: true })).toHaveCount(
          0,
        );
        await expectNoHorizontalOverflow(page, `/ ${viewport.name} ${theme}`);

        const boxes = await features.evaluateAll((els) =>
          els.map((el) => {
            const rect = el.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width };
          }),
        );
        if (viewport.width > 980) {
          expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
        } else if (viewport.width > 560) {
          expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(3);
          expect(boxes[4]!.width).toBeGreaterThan(boxes[0]!.width * 1.5);
        } else {
          expect(new Set(boxes.map((box) => Math.round(box.x))).size).toBe(1);
          expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(5);
        }
      }
    }
  });
});

test("cosmetics route redirects to home for guests and signed-in, with and without picker", async ({
  page,
  browser,
}) => {
  const paths = ["/cosmetics", "/cosmetics?picker=playmat", "/cosmetics?picker=cardback"];

  const guestContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  try {
    const guest = await guestContext.newPage();
    for (const path of paths) {
      const response = await guest.goto(path);
      expect(response?.status(), path).toBeLessThan(400);
      await expect(guest, path).toHaveURL((url) => url.pathname === "/" && url.search === "");
      await expect(guest.getByTestId("public-landing")).toBeVisible();
      await expect(guest.getByTestId("login-screen")).toHaveCount(0);
      await expect(guest.getByTestId("cosmetics-screen")).toHaveCount(0);
    }
  } finally {
    await guestContext.close();
  }

  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBeLessThan(400);
    await expect(page, path).toHaveURL((url) => url.pathname === "/" && url.search === "");
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByTestId("login-screen")).toHaveCount(0);
    await expect(page.getByTestId("cosmetics-screen")).toHaveCount(0);
    await expect(page.getByTestId("site-sidebar")).toBeAttached();
  }
});
