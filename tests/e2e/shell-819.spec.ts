import { expect, test } from "@playwright/test";

const CARD_ART_SOURCE_FALLBACK = "https://cmsassets.rgpub.io/";

test("no Open Graph or Twitter image is exposed on the workspace or login (#1307)", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await expect(page.locator('meta[property="og:image"], meta[name="twitter:image"]')).toHaveCount(
    0,
  );
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("/login");
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();
    await expect(
      guestPage.locator('meta[property="og:image"], meta[name="twitter:image"]'),
    ).toHaveCount(0);
    const robots = await guestPage.locator('meta[name="robots"]').first().getAttribute("content");
    expect(robots).toContain("noindex");
    expect(robots).toContain("nofollow");
  } finally {
    await guest.close();
  }
});

test("the footer Card art source links to a real external RiftHunt page", async ({
  page,
  request,
}) => {
  await page.goto("/");
  const link = page.getByTestId("site-footer").getByRole("link", { name: "Card art source" });
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toBeTruthy();
  const url = new URL(href!);
  expect(["http:", "https:"]).toContain(url.protocol);
  expect(url.toString()).not.toBe(CARD_ART_SOURCE_FALLBACK);
  expect(url.pathname === "/" && url.host === "cmsassets.rgpub.io").toBe(false);
  expect(await link.getAttribute("target")).toBe("_blank");
  expect(await link.getAttribute("rel")).toContain("noreferrer");

  const response = await request.get(url.toString(), { timeout: 15_000 }).catch(() => null);
  if (response) expect(response.status()).toBeLessThan(400);
});
