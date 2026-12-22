import { expect, test } from "@playwright/test";
import { click, newPlayContext, VIEWPORTS } from "../../../scripts/play/property-run";

test.describe("property harness timeouts (#1292)", () => {
  test("click returns in a few seconds on a covered button that disappears", async ({ page }) => {
    await page.setContent(`
      <button id="target" style="position:absolute;left:100px;top:100px;width:120px;height:40px">Target</button>
      <div data-testid="log-toast" style="position:absolute;left:0;top:0;width:400px;height:300px"></div>
    `);
    await page.evaluate(() => {
      window.setTimeout(() => document.getElementById("target")?.remove(), 150);
    });
    const started = Date.now();
    const result = await click(page, "Target");
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(6_000);
  });

  test("locator waits fall back to the context default timeout", async ({ browser }) => {
    const context = await newPlayContext(browser, VIEWPORTS[0]!);
    try {
      const page = await context.newPage();
      await page.setContent(`<button>Target</button>`);
      await page.evaluate(() => document.querySelector("button")?.remove());
      const started = Date.now();
      await expect(
        page.getByRole("button", { name: "Target" }).getAttribute("data-seq"),
      ).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await context.close().catch(() => {});
    }
  });
});
