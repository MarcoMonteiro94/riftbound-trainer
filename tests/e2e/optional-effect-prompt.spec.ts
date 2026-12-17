import { expect, test, type Page } from "@playwright/test";

// #578 (spec §7, §9): the optional effect of a resolving chain item is asked
// by the chain, names the card that asks, dims the table and replaces the
// chain's disabled Resolve; Yes answers it. No page scroll in any viewport.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });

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

test.describe("optional effect prompt by the chain (#578)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(120_000);

  test("names the card, sits above the battlefields, hides Resolve and answers Yes", async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=decision-yes-no");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("data-layout", "prompt");
      await expect(sheet).toHaveAttribute("data-at-chain", /^(card|top)$/);
      await expect(sheet.getByTestId("decision-source")).toContainText("a-may-draw");
      await expect(chain(page).getByTestId("chain-action")).toHaveCount(0);
      await expectNoPageScroll(page, label);

      const box = (await sheet.boundingBox())!;
      const row = (await page.locator('[data-area="battlefields"]').boundingBox())!;
      expect(box.y, `${label}: on screen`).toBeGreaterThanOrEqual(0);
      expect(box.x, `${label}: on screen`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${label}: on screen`).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y + box.height, `${label}: above the battlefields`).toBeLessThanOrEqual(row.y + 1);
      // The table behind is dimmed.
      const spread = await sheet.evaluate((node) =>
        Math.max(
          0,
          ...(getComputedStyle(node).boxShadow.match(/\d+(?:\.\d+)?(?=px)/g) ?? []).map(Number),
        ),
      );
      expect(spread, `${label}: dims the table`).toBeGreaterThanOrEqual(
        Math.max(viewport.width, viewport.height),
      );

      const yes = sheet.getByRole("button", { name: "Yes", exact: true });
      await expect(yes).toBeVisible();
      await yes.click();
      await expect(sheet).toContainText("No decision pending.");
      await expect(sheet).not.toHaveAttribute("data-at-chain", /.+/);
      await expectNoPageScroll(page, `${label} answered`);
    }
  });
});
