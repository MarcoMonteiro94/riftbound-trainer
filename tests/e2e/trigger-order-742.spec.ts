import { expect, test, type Page } from "@playwright/test";

// #742: ordering two triggers shows what each does and what "first" means on the Chain;
// the mandatory Hunt never asks Yes/No and the Recital's "you may" names its own effect.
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

test.describe("Trigger order prompt (#742)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(120_000);

  test("each item says what it does; only the Recital asks Yes/No, by name", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=trigger-order-742");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText("goes on the Chain first, so it resolves last");
      const effects = sheet.getByTestId("order-effect");
      await expect(effects).toHaveCount(2);
      await expect(sheet).toContainText("When I conquer or hold, gain 2 XP.");
      await expect(sheet).toContainText("You may: When you hold here, you may move a unit");
      await expectNoPageScroll(page, label);

      await sheet.getByRole("button", { name: "Confirm order" }).click();
      // The Recital is the only "you may": its question names the effect, not "this optional effect".
      await expect(sheet).toContainText(
        "Amateur Recital: move a unit at a battlefield to its base?",
      );
      await expect(sheet).not.toContainText("Use this optional effect?");
      await expectNoPageScroll(page, `${label} yes/no`);
    }
  });
});
