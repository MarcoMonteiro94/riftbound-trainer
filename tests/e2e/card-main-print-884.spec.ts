import { expect, test, type Locator, type Page } from "@playwright/test";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function recordArt(page: Page) {
  const requested: string[] = [];
  await page.route("**/_next/image*", (route) => {
    requested.push(new URL(route.request().url()).searchParams.get("url") ?? "");
    return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
  return requested;
}

async function currentArtUrl(art: Locator) {
  await expect(art).toBeVisible();
  return expect
    .poll(async () =>
      art.evaluate((img: HTMLImageElement) => {
        if (!img.currentSrc) return null;
        return new URL(img.currentSrc).searchParams.get("url");
      }),
    )
    .not.toBeNull()
    .then(async () => {
      const url = await art.evaluate(
        (img: HTMLImageElement) => new URL(img.currentSrc).searchParams.get("url") ?? "",
      );
      return url;
    });
}

test("#884 card detail shows the base set, number and art, not a promo/showcase print", async ({
  page,
}) => {
  const requested = await recordArt(page);

  await page.goto("/cards/aphelios-exalted");
  await expect(page.getByTestId("detail-set")).toHaveText("Spiritforged (SFD)");
  await expect(page.getByTestId("detail-number")).toHaveText("049");
  const apheliosArt = await currentArtUrl(page.getByTestId("detail-art").getByTestId("card-art"));
  expect(apheliosArt).toContain("/sfd/049/aphelios-exalted.webp");
  expect(requested.some((url) => url.includes("/sfd/049/aphelios-exalted.webp"))).toBe(true);

  await page.goto("/cards/edge-of-night");
  await expect(page.getByTestId("detail-set")).toHaveText("Spiritforged (SFD)");
  const edgeArt = await currentArtUrl(page.getByTestId("detail-art").getByTestId("card-art"));
  expect(edgeArt).toContain("/sfd/139/edge-of-night.webp");

  await page.goto("/cards/ahri-nine-tailed-fox");
  await expect(page.getByTestId("detail-set")).toHaveText("Origins (OGN)");
  await expect(page.getByTestId("detail-number")).toHaveText("255");
  const ahriArt = await currentArtUrl(page.getByTestId("detail-art").getByTestId("card-art"));
  expect(ahriArt).toContain("/ogn/255/ahri-nine-tailed-fox.webp");

  await page.goto("/cards/annie-dark-child");
  await expect(page.getByTestId("detail-set")).toContainText("Proving Grounds (OGS)");
  const annieArt = await currentArtUrl(page.getByTestId("detail-art").getByTestId("card-art"));
  expect(annieArt).toContain("/ogs/017/annie-dark-child-starter.webp");
});

test("#884 the card library tile uses the base print art", async ({ page }) => {
  const requested = await recordArt(page);
  await page.goto("/cards?q=Aphelios%20-%20Exalted");
  const tile = page.locator('[data-testid="card-tile"][data-card-name="Aphelios - Exalted"]');
  await expect(tile).toHaveCount(1);
  const tileArt = await currentArtUrl(tile.getByTestId("card-art"));
  expect(tileArt).toContain("/sfd/049/aphelios-exalted.webp");
  expect(requested.some((url) => url.includes("/sfd/049/aphelios-exalted.webp"))).toBe(true);
});
