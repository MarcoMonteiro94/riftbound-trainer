import { expect, test, type Locator, type Page } from "@playwright/test";
import { dismissFirstTimeNotice, modeTab, openPlay } from "./support/play";

// #1026: Online is the primary play entry on /play (first tab, chosen by default, #1301),
// on the home page and in the shell.

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const primaryColor = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--color-primary)";
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });

const backgroundOf = (locator: Locator) =>
  locator.evaluate((el) => getComputedStyle(el).backgroundColor);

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

test("/play leads with Online: first tab, chosen by default, gold button", async ({ page }) => {
  await openPlay(page);
  await dismissFirstTimeNotice(page);
  const tabs = page.getByRole("group", { name: "Play against" }).getByRole("button");
  await expect(tabs).toHaveText(["Online", "Friend", "Bot", "Same device"]);
  await expect(modeTab(page, "Online")).toHaveAttribute("aria-pressed", "true");

  const cta = page.getByRole("button", { name: "Find Casual match" });
  const box = (await cta.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  const primary = await primaryColor(page);
  // Away from the pointer (no hover tint), once the neutral-to-gold transition ends.
  await page.mouse.move(0, 0);
  await expect.poll(() => backgroundOf(cta)).toBe(primary);
  // Only one gold button between the two sides of the table.
  await expect(page.getByTestId("play-hub").locator(".btn-primary:visible")).toHaveCount(1);

  const checkContrast = async () => {
    const colors = await cta.evaluate((el) => ({
      color: getComputedStyle(el).color,
      background: getComputedStyle(el).backgroundColor,
    }));
    expect(contrast(colors.color, colors.background)).toBeGreaterThanOrEqual(4.5);
  };
  await checkContrast();
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.waitForTimeout(250);
  await checkContrast();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("home hero, play tiles and shell navigation lead with Online", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByTestId("landing-hero");
  const heroPlay = hero.getByRole("link", { name: "Play online" });
  await expect(heroPlay).toBeVisible();
  await expect(heroPlay).toHaveAttribute("href", "/online");

  const tiles = page.getByTestId("landing-play-tile");
  await expect(tiles).toHaveCount(4);
  expect(await tiles.evaluateAll((els) => els.map((el) => el.getAttribute("href")))).toEqual([
    "/online",
    "/practice?vs=bot",
    "/decks/new",
    "/practice?vs=hotseat",
  ]);
  await expect(tiles.nth(0)).toContainText("Online 1v1");
  await expect(tiles.nth(0)).toContainText("Find a match");
  await expect(page.getByTestId("landing-online-teaser")).toHaveAttribute("href", "/online");

  const footer = page.getByTestId("site-footer");
  const footerPlay = footer.locator("ul").first().getByRole("link").first();
  await expect(footerPlay).toHaveText("Play online");
  await expect(footerPlay).toHaveAttribute("href", "/online");

  const mobile = (page.viewportSize()?.width ?? 1440) < 980;
  if (!mobile) {
    const sidebar = page.getByTestId("site-sidebar");
    const sideOnline = sidebar.getByTestId("shell-play-online");
    await expect(sideOnline).toBeVisible();
    await expect(sideOnline).toHaveAttribute("href", "/online");
    const box = (await sideOnline.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    // Sidebar content stays inside the sidebar box and does not overlap.
    const boxes = await sidebar.locator("a, button").evaluateAll((els) =>
      els
        .filter((el) => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
        })
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30),
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
          };
        }),
    );
    const sideBox = (await sidebar.boundingBox())!;
    for (const item of boxes) {
      expect(item.left, item.label).toBeGreaterThanOrEqual(sideBox.x - 1);
      expect(item.right, item.label).toBeLessThanOrEqual(sideBox.x + sideBox.width + 1);
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlaps =
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1;
        expect(overlaps, `${a.label} overlaps ${b.label}`).toBe(false);
      }
    }
    await sideOnline.click();
    await expect(page).toHaveURL(/\/online$/);
    await expect(page.getByTestId("quick-match")).toBeVisible();
  } else {
    const playTab = page
      .getByTestId("mobile-tab-bar")
      .getByRole("link", { name: "Play", exact: true });
    await expect(playTab).toHaveAttribute("href", "/play");
    await playTab.click();
    await expect(page).toHaveURL(/\/play$/);
    await expect(modeTab(page, "Online")).toHaveAttribute("aria-pressed", "true");
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("play hierarchy has no overflow or small targets on phone, landscape and desktop", async ({
  page,
}) => {
  const viewports = [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const path of ["/", "/play"]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      expect(
        await overflow(page),
        `${path} @ ${viewport.width}x${viewport.height}`,
      ).toBeLessThanOrEqual(0);
      const clipped = await page.evaluate(() =>
        [...document.querySelectorAll("h1, h2, h3, a, button, p")]
          .filter((el) => {
            if (el.closest("[aria-hidden='true']")) return false;
            const style = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            if (style.display === "none" || style.visibility === "hidden") return false;
            if (rect.width === 0 || rect.height === 0) return false;
            if (rect.left < -1 || rect.right > window.innerWidth + 1) return true;
            if (style.whiteSpace === "nowrap" || style.overflow === "hidden") return false;
            return el.scrollWidth > el.clientWidth + 1;
          })
          .map((el) => `${el.tagName}:${(el.textContent ?? "").trim().slice(0, 40)}`),
      );
      expect(clipped, `${path} @ ${viewport.width}x${viewport.height}`).toEqual([]);
      const targets = await page
        .locator("main a, main button:not([disabled]), main select, main [role='button']")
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
        expect(
          target.height,
          `${path} @ ${viewport.width}x${viewport.height} ${target.label}`,
        ).toBeGreaterThanOrEqual(44);
      }
    }
  }
});
