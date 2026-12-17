import { expect, test, type Page } from "@playwright/test";

// Every card image goes through /_next/image from RiftHunt's large render, sharp at DPR 2.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function recordArt(page: Page) {
  const sources: string[] = [];
  await page.route("**/_next/image*", (route) => {
    sources.push(new URL(route.request().url()).searchParams.get("url") ?? "");
    return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
  return sources;
}

/** Each visible card image asked for at least 2x its displayed width, at q90. */
async function expectSharp(page: Page) {
  const images = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('img[data-testid="card-art"]')]
      .filter((img) => img.currentSrc && img.getBoundingClientRect().width > 0)
      .map((img) => ({
        width: img.getBoundingClientRect().width,
        src: new URL(img.currentSrc),
        dpr: window.devicePixelRatio,
      })),
  );
  expect(images.length).toBeGreaterThan(0);
  for (const { width, src, dpr } of images) {
    const w = Number(src.searchParams.get("w"));
    // 2x the displayed width even on a 1x screen; the source tops out at 744px.
    const required = Math.min(Math.ceil(width * Math.max(2, dpr)), 744);
    expect(w, `${width}px wide asked for ${w}w`).toBeGreaterThanOrEqual(required);
    expect(src.searchParams.get("q")).toBe("90");
  }
}

function expectSingleSource(sources: readonly string[]) {
  expect(sources.length).toBeGreaterThan(0);
  for (const url of sources) {
    expect(url).toMatch(/^https:\/\/images\.rifthunt\.com\/cards\/large\/front\//);
  }
}

for (const dpr of [1, 2, 3]) {
  test.describe(`DPR ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });

    test(`/cards art comes from the single source and is sharp at ${dpr}x`, async ({ page }) => {
      const sources = await recordArt(page);
      await page.goto("/cards");
      await expect(page.getByTestId("card-art").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectSharp(page);
      expectSingleSource(sources);
    });

    test(`the table art comes from the single source and is sharp at ${dpr}x`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "the 2x desktop board is the reference");
      const sources = await recordArt(page);
      await page.goto("/dev/table?scenario=full-board");
      await expect(
        page.locator('[data-area="hand"]').getByTestId("card-art").first(),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectSharp(page);
      expectSingleSource(sources);
    });

    test(`the large preview asks for the full 744px art at ${dpr}x`, async ({ page, isMobile }) => {
      test.skip(isMobile, "hover preview is desktop-only");
      await recordArt(page);
      await page.goto("/dev/table?scenario=full-board");
      await page.locator('[data-area="hand"]').getByRole("img").last().hover();
      const art = page.getByTestId("card-preview").getByTestId("card-art");
      await expect(art).toBeVisible();
      await expect
        .poll(async () =>
          Number(
            await art.evaluate((img: HTMLImageElement) =>
              new URL(img.currentSrc).searchParams.get("w"),
            ),
          ),
        )
        .toBeGreaterThanOrEqual(744);
    });

    test(`board cards carry no text name over the printed art at ${dpr}x`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "the desktop board is the reference");
      await recordArt(page);
      await page.goto("/dev/table?scenario=full-board");
      const card = page.locator('[data-area="hand"]').getByRole("img").last();
      await expect(card.getByTestId("card-art")).toBeVisible();
      const name = ((await card.getAttribute("aria-label")) ?? "").split(",")[0] ?? "";
      expect(name).not.toBe("");
      expect(await card.evaluate((el) => el.textContent ?? "")).not.toContain(name);
    });
  });
}
