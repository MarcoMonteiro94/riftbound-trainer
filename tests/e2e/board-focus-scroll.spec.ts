import { expect, test, type Page } from "@playwright/test";

// #538: focusing a hand card, rune button or action (Tab or `.focus()`) must
// never scroll the table. The board owns the viewport: the hand bleeds past the
// bottom edge on purpose and the browser used to scroll the clipped `.body`
// (and the shell) to reveal the focused card.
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

/** Every element that is scrolled, from the table up to the document. */
async function scrolled(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("*")) {
      if (el.closest("[data-scrollable], dialog, [role='dialog']")) continue;
      if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
        out.push(
          `${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollTop}/${el.scrollLeft}`,
        );
      }
    }
    const root = document.scrollingElement;
    if (root && (root.scrollTop !== 0 || root.scrollLeft !== 0)) out.push("document");
    return out;
  });
}

for (const viewport of VIEWPORTS) {
  const at = `${viewport.width}x${viewport.height}`;

  test(`focusing hand cards, runes and actions never scrolls the table at ${at}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the viewport loop runs once");
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=incinerate");
    const hand = page.getByRole("list", { name: "Cards in your hand" });
    await expect(hand.locator("button").first()).toBeVisible();

    // Programmatic focus on every focusable inside the table.
    const focusables = page
      .getByTestId("match-table")
      .locator("button:not([disabled]), [tabindex='0']");
    const count = await focusables.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await focusables
        .nth(i)
        .focus({ timeout: 2_000 })
        .catch(() => {});
      expect(await scrolled(page), `${at}: after focus() #${i}`).toEqual([]);
    }

    // Keyboard: Tab through to the hand and across it.
    await page
      .locator("body")
      .click({ position: { x: 1, y: 1 } })
      .catch(() => {});
    await hand.locator("button").first().focus();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await scrolled(page), `${at}: after Tab #${i}`).toEqual([]);
    }

    // The ring stays visible on the focused hand card.
    await hand.locator("button").first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), shadow: cs.boxShadow };
    });
    expect(ring, `${at}: focused element`).not.toBeNull();
    const visible = ring!.style !== "none" && ring!.width > 0;
    expect(visible || ring!.shadow !== "none", `${at}: focus ring is visible`).toBe(true);

    // Clipped, not scrollable: even a script cannot move the table.
    const body = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(
        '[data-testid="match-table"] > div[class*="body"]',
      );
      if (!el) return null;
      el.scrollTop = 40;
      return { top: el.scrollTop, overflow: getComputedStyle(el).overflowY };
    });
    expect(body, `${at}: body found`).not.toBeNull();
    expect(body!.top, `${at}: body stays at 0`).toBe(0);
  });
}
