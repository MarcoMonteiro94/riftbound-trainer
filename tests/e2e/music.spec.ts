import { expect, test, type Page } from "@playwright/test";
import { closeSetup, openSetup } from "./helpers";

// #848: background music is temporarily disabled. No audio request or playback
// happens after clicks on the home or the board, and the menu/Setup controls
// are gone without breaking the layout at 1440 and 390.

function trackAudio(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/audio/")) requests.push(request.url());
  });
  return requests;
}

async function audioSnapshot(page: Page) {
  return page.evaluate(() => {
    const elements = Array.from(document.querySelectorAll("audio"));
    return elements.map((element) => {
      const audio = element as HTMLAudioElement;
      return {
        src: audio.getAttribute("src"),
        paused: audio.paused,
        currentTime: audio.currentTime,
      };
    });
  });
}

test("no audio loads or plays after clicks on the home page", async ({ page }) => {
  const requests = trackAudio(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  await expect(page.getByTestId("landing-hero-copy")).toBeVisible();
  await expect(page.getByTestId("music-audio")).toHaveCount(0);
  await expect(page.getByTestId("music-menu-toggle")).toHaveCount(0);
  await expect(page.getByTestId("music-control")).toHaveCount(0);

  await page.getByTestId("landing-hero-copy").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Tab");
  await page.mouse.move(200, 200);
  await page.waitForTimeout(500);

  expect(requests).toEqual([]);
  expect(await audioSnapshot(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("no audio loads or plays after clicks on the board; setup has no music control", async ({
  page,
}, testInfo) => {
  const requests = trackAudio(page);
  await page.setViewportSize(
    testInfo.project.name === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  );
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("music-audio")).toHaveCount(0);

  await openSetup(page);
  await expect(page.getByTestId("setup-section")).toBeVisible();
  await expect(page.getByTestId("setup-section").getByTestId("music-control")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Background music" })).toHaveCount(0);
  await expect(page.getByRole("slider", { name: "Music volume" })).toHaveCount(0);
  await closeSetup(page);

  await page.getByTestId("match-table").click({ position: { x: 10, y: 10 } });
  await page.keyboard.press("Tab");
  await page.waitForTimeout(500);

  expect(requests).toEqual([]);
  expect(await audioSnapshot(page)).toEqual([]);

  const metrics = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: window.innerHeight,
    iw: window.innerWidth,
  }));
  expect(metrics.sh).toBeLessThanOrEqual(metrics.ih);
  expect(metrics.sw).toBeLessThanOrEqual(metrics.iw);
});

test("the nav menu has no music toggle on desktop or mobile", async ({ page }, testInfo) => {
  await page.setViewportSize(
    testInfo.project.name === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  );
  await page.goto("/");
  await expect(page.getByTestId("landing-hero-copy")).toBeVisible();
  await expect(page.getByTestId("music-menu-toggle")).toHaveCount(0);
  await expect(page.getByTestId("music-control")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Background music" })).toHaveCount(0);
  const metrics = await page.evaluate(() => ({
    sw: document.scrollingElement!.scrollWidth,
    iw: window.innerWidth,
  }));
  expect(metrics.sw).toBeLessThanOrEqual(metrics.iw);
});
