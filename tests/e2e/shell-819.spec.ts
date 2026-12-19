import { expect, test } from "@playwright/test";

const CARD_ART_SOURCE_FALLBACK = "https://cmsassets.rgpub.io/";

test("og:image and twitter:image use the site origin instead of localhost:3000", async ({
  page,
}) => {
  await page.goto("/");
  const siteOrigin = new URL(page.url()).origin;
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  const twitter = await page.locator('meta[name="twitter:image"]').getAttribute("content");
  expect(og, "og:image meta tag").toBeTruthy();
  expect(twitter, "twitter:image meta tag").toBeTruthy();
  expect(new URL(og!).origin).toBe(siteOrigin);
  expect(new URL(twitter!).origin).toBe(siteOrigin);
  expect(new URL(og!).origin).not.toBe("http://localhost:3000");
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
