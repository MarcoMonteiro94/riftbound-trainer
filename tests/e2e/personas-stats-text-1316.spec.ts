/**
 * E2E #1316: os dois textos da tela Estatísticas (estado vazio e ajuda do
 * contador) dizem que contam partidas online Casual e Ranked, incluindo salas
 * com amigos, e que Play vs Bot, prática e hot-seat ficam de fora — sem
 * afirmar que todo adversário é uma pessoa.
 */
import { expect, test, type Page } from "@playwright/test";
import { makeDefaultMetaFixture, makeEmptyMetaFixture } from "../support/meta-fixtures";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==",
  "base64",
);

const EXPECTED_TEXT =
  "Stats count online Casual and Ranked matches, including rooms with friends. Play vs Bot, practice and hot-seat games stay out.";

async function stubImages(page: Page): Promise<void> {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function stubMeta(page: Page, empty: boolean): Promise<void> {
  const fixture = empty ? makeEmptyMetaFixture() : makeDefaultMetaFixture({ seed: 1316 });
  await stubImages(page);
  await page.route("**/api/stats/meta**", async (route) => {
    const url = new URL(route.request().url());
    const filters = {
      mode: "all",
      period: "all",
      season: null,
      periodLabel: "All time (UTC)",
    } as const;
    if (url.pathname === "/api/stats/meta/legend") {
      const legend = url.searchParams.get("legend") ?? "";
      const detail = fixture.details[legend];
      await route.fulfill({
        status: detail === undefined ? 404 : 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(detail ?? { error: "unknown_legend" }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ ...fixture.overview, ...filters }),
    });
  });
}

test("empty Stats states that Casual and Ranked matches including friends rooms count without claiming everyone is a person", async ({
  page,
}) => {
  await stubMeta(page, true);
  await page.goto("/stats?period=all&mode=all");
  const empty = page.getByTestId("stats-empty");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText(EXPECTED_TEXT);
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(body).not.toContain("between two signed-in players");
  expect(body).not.toContain("Bot and practice games don't count");
  expect(body).not.toMatch(/\bpersona\b/i);
});

test("Stats sample help states the same match scope", async ({ page }) => {
  await stubMeta(page, false);
  await page.goto("/stats?period=all&mode=all");
  const sample = page.getByTestId("stats-sample");
  await expect(sample).toBeVisible();
  await page.getByRole("button", { name: "About the sample" }).click();
  await expect(page.getByRole("tooltip")).toContainText(EXPECTED_TEXT);
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(body).not.toContain("Only online matches between two signed-in players count");
  expect(body).not.toMatch(/\bpersona\b/i);
});
