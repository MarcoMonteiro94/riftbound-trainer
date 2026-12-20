import { expect, test, type Locator, type Page } from "@playwright/test";

// #1067: the setup/mulligan/ready primary CTA (Keep hand, Confirm mulligan,
// Start game) must reach WCAG AA (4.5:1) on the light theme in /practice and
// /tutorial, on desktop and phone, without regressing the dark theme.

const PRACTICE_URL = "/practice?seed=1&vs=bot&setup=auto&first=p1&level=facil";

const THEMES = ["light", "dark"] as const;

async function freshTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.goto("/");
  await page.evaluate((value) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("riftbound.theme", value);
  }, theme);
}

/** Resolve any computed color (rgb, color(srgb), oklab) to real pixels. */
async function measureCta(page: Page, locator: Locator, theme: string, name: string) {
  await expect(locator).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  const measured = await locator.evaluate((el) => {
    const toRgb = (value: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.fillStyle = "#000";
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b] as [number, number, number];
    };
    const luminance = ([r, g, b]: [number, number, number]) => {
      const channels = [r, g, b].map((value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    const style = getComputedStyle(el);
    const fg = toRgb(style.color);
    const bg = toRgb(style.backgroundColor);
    const la = luminance(fg);
    const lb = luminance(bg);
    const box = el.getBoundingClientRect();
    const hex = (rgb: [number, number, number]) =>
      "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("");
    return {
      ratio: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05),
      foreground: hex(fg),
      background: hex(bg),
      height: box.height,
      width: box.width,
    };
  });
  test.info().annotations.push({
    type: "contrast",
    description: `${theme} ${name}: ${measured.ratio.toFixed(2)}:1 (${measured.foreground} on ${measured.background})`,
  });
  expect(
    measured.ratio,
    `${theme} ${name}: ${measured.foreground} on ${measured.background} = ${measured.ratio.toFixed(2)}:1`,
  ).toBeGreaterThanOrEqual(4.5);
  expect(measured.height, `${theme} ${name} height`).toBeGreaterThanOrEqual(44);
}

test("setup primary CTAs reach AA contrast in light and keep dark", async ({ page }) => {
  for (const theme of THEMES) {
    await freshTheme(page, theme);
    await page.goto(PRACTICE_URL);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const mulligan = page.getByTestId("mulligan");
    await expect(mulligan).toBeVisible();
    await measureCta(
      page,
      mulligan.getByRole("button", { name: "Keep hand" }),
      theme,
      "practice Keep hand",
    );
    await mulligan.locator('ul[aria-label="Opening hand"] button[data-card-id]').first().click();
    const confirm = mulligan.getByRole("button", { name: "Confirm mulligan" });
    await measureCta(page, confirm, theme, "practice Confirm mulligan");
    await confirm.click();
    const ready = page.getByTestId("ready-to-start");
    await expect(ready).toBeVisible();
    await measureCta(
      page,
      ready.getByRole("button", { name: "Start game" }),
      theme,
      "practice Start game",
    );
  }
});

test("tutorial setup primary CTAs reach AA contrast in light and keep dark", async ({ page }) => {
  for (const theme of THEMES) {
    await freshTheme(page, theme);
    await page.goto("/tutorial");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const mulligan = page.getByTestId("mulligan");
    await expect(mulligan).toBeVisible();
    await measureCta(
      page,
      mulligan.getByRole("button", { name: "Keep hand" }),
      theme,
      "tutorial Keep hand",
    );
    await mulligan.getByRole("button", { name: "Keep hand" }).click();
    const ready = page.getByTestId("ready-to-start");
    await expect(ready).toBeVisible();
    await measureCta(
      page,
      ready.getByRole("button", { name: "Start game" }),
      theme,
      "tutorial Start game",
    );
  }
});
