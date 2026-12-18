import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openSetup } from "./helpers";

// #783: background music starts only after the first user gesture, the toggle
// and volume persist in localStorage, and the board control fits without scroll
// at 1440 and 390 (with screenshots of the control).

async function visibleSwitch(page: Page) {
  const switches = page.getByRole("switch", { name: "Background music" }).filter({ visible: true });
  if ((await switches.count()) > 0) return switches.first();
  const opener = page.getByTestId("music-menu-toggle");
  if (await opener.isVisible().catch(() => false)) await opener.click();
  return page.getByRole("switch", { name: "Background music" }).filter({ visible: true }).first();
}

test("no music loads or plays before the first user interaction", async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/audio/")) requests.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  const audio = page.getByTestId("music-audio");
  await expect(audio).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(requests).toHaveLength(0);
  expect(
    await audio.evaluate((element) => ({
      src: element.getAttribute("src"),
      paused: (element as HTMLAudioElement).paused,
    })),
  ).toEqual({ src: null, paused: true });

  await page.getByTestId("landing-hero-copy").click({ position: { x: 4, y: 4 } });
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect
    .poll(() => audio.evaluate((element) => !(element as HTMLAudioElement).paused))
    .toBe(true);
  expect(await audio.evaluate((element) => (element as HTMLAudioElement).src)).toContain(
    "/audio/theme.ogg",
  );
  expect(errors).toEqual([]);
});

test("the toggle changes state and survives reload; volume persists too", async ({ page }) => {
  await page.goto("/");
  let toggle = await visibleSwitch(page);
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(await page.evaluate(() => localStorage.getItem("riftbound.music.enabled"))).toBe("false");

  await page.reload();
  toggle = await visibleSwitch(page);
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  let slider = page.getByTestId("music-volume").filter({ visible: true }).first();
  await expect(slider).toHaveValue("25");
  await slider.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "60");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("riftbound.music.volume")))
    .toBe("0.6");

  await page.reload();
  toggle = await visibleSwitch(page);
  slider = page.getByTestId("music-volume").filter({ visible: true }).first();
  await expect(slider).toHaveValue("60");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
});

test("the board music control fits without scroll and is captured at 1440 and 390", async ({
  page,
}, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(page.getByTestId("match-table")).toBeVisible();

  await openSetup(page);
  await expect(page.getByTestId("setup-section")).toBeVisible();
  const control = page.locator('[data-testid="setup-section"] [data-testid="music-control"]');
  await expect(control).toBeVisible();
  await expect(control.getByRole("switch", { name: "Background music" })).toBeVisible();
  await expect(control.getByRole("slider", { name: "Music volume" })).toBeVisible();

  const box = (await control.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  const metrics = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: window.innerHeight,
    iw: window.innerWidth,
  }));
  expect(metrics.sh).toBeLessThanOrEqual(metrics.ih);
  expect(metrics.sw).toBeLessThanOrEqual(metrics.iw);

  const dir = path.resolve("docs/screenshots/i783");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, mobile ? "board-390.png" : "board-1440.png") });
});

test("the menu music control is captured at 1440 and 390", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto("/");
  if (mobile) {
    await page.getByTestId("music-menu-toggle").click();
  }
  const control = page.locator('[data-testid="music-control"]').filter({ visible: true }).first();
  await expect(control).toBeVisible();
  const dir = path.resolve("docs/screenshots/i783");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, mobile ? "menu-390.png" : "menu-1440.png") });
});
