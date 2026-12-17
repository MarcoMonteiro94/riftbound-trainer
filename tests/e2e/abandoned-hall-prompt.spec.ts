import { expect, test, type Page } from "@playwright/test";

// #616: an optional trigger asks in game language (source card + effect), a single
// valid target is not asked again, and the log states the effect. #615: the log
// labels each line with its real actor. No page scroll in any viewport.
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

test.describe("Abandoned Hall prompt and log (#616)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(120_000);

  test("one target: asks Yes/No with the effect, then logs the effect", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=abandoned-hall");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toContainText("Abandoned Hall: give a unit they control here +1 Might");
      await expect(sheet.getByRole("button", { name: "Yes", exact: true })).toBeVisible();
      await expect(sheet.getByRole("button", { name: "No", exact: true })).toBeVisible();
      await expectNoPageScroll(page, label);

      await sheet.getByRole("button", { name: "Yes", exact: true }).click();
      // Single valid target: no second prompt asking to choose it.
      await expect(sheet).toContainText("No decision pending.");
      await expectNoPageScroll(page, `${label} answered`);

      // Both seats pass Priority until the chain resolves (hot-seat follows the Priority).
      const action = page.getByTestId("chain-action");
      for (let i = 0; i < 8; i += 1) {
        const text = ((await action.textContent()) ?? "").trim();
        if (!/^(Pass|Resolve)$/.test(text) || !(await action.isEnabled())) break;
        await action.click();
      }

      // The log sentence is in the DOM on every viewport (a sheet on phones).
      await expect(page.getByTestId("turn-log")).toContainText(
        /Abandoned Hall gave \+1 Might to .+ this turn/,
        { useInnerText: false },
      );
    }
  });
});
