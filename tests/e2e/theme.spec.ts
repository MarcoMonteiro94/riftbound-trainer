import { expect, test } from "@playwright/test";

test("home renders with the dark theme by default", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(13, 21, 27)");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(236, 230, 214)");
  expect(await html.evaluate((el) => getComputedStyle(el).colorScheme)).toBe("dark");

  const heading = page.getByRole("heading", { level: 1, name: "Riftbound Trainer" });
  await expect(heading).toBeVisible();
  // "Marcellus Fallback" only exists when next/font wired the family in.
  await expect(heading).toHaveCSS("font-family", /Marcellus Fallback/);
  const marcellusLoaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('32px "Marcellus"');
  });
  expect(marcellusLoaded).toBe(true);
});

test("the light theme swaps the grounds", async ({ page }) => {
  await page.goto("/");
  await page.locator("html").evaluate((el) => el.setAttribute("data-theme", "light"));
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 241, 232)");
});
