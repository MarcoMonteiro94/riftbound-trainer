import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE_PATH } from "./support/auth-state";

// #788: the visible /practice loading skeleton used to be taller than the viewport
// on phones, so the page scrolled while Next streamed the table into a hidden node.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    h: window.innerHeight,
    w: window.innerWidth,
  }));
  expect(size.sh, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.h);
  expect(size.sw, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.w);
}

test("the practice loading state never scrolls the page", async ({ browser, baseURL }) => {
  // Without JavaScript the streamed table stays hidden and the skeleton stays on screen.
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: AUTH_STATE_PATH,
    viewport: VIEWPORTS[0],
  });
  const page = await context.newPage();
  try {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=trigger-order-742");
      await expect(page.getByTestId("practice-loading")).toBeVisible();
      await expectNoPageScroll(page, label);
    }
  } finally {
    await context.close();
  }
});
