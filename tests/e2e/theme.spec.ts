import { expect, test } from "@playwright/test";

test("home renders with the dark theme by default", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(15, 23, 28)");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(233, 229, 218)");
  expect(await html.evaluate((el) => getComputedStyle(el).colorScheme)).toBe("dark");

  const heading = page.getByRole("heading", { level: 1, name: "Riftbound Trainer" });
  await expect(heading).toBeVisible();
  // "Archivo Fallback" only exists when next/font wired the family in.
  await expect(heading).toHaveCSS("font-family", /Archivo Fallback/);
  const archivoLoaded = await heading.evaluate(async (el) => {
    await document.fonts.ready;
    const family = getComputedStyle(el).fontFamily.split(",")[0] ?? "";
    return document.fonts.check(`700 32px ${family}`);
  });
  expect(archivoLoaded).toBe(true);
});

test("the light theme swaps the grounds", async ({ page }) => {
  await page.goto("/");
  await page.locator("html").evaluate((el) => el.setAttribute("data-theme", "light"));
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 241, 232)");
});
