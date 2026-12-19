import { expect, test } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

test("a failed catalog load shows one error state with Try again and no loading indicator", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/decks/catalog*", async (route) => {
    if (fail) {
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });

  await page.goto("/decks/new");
  await page.getByTestId("legend-select").selectOption(annie.legend);

  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load cards." });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Couldn't load cards.");
  await expect(page.getByText("Loading cards…")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Loading cards…" })).toHaveCount(0);
  await expect(page.getByTestId("catalog-count")).not.toContainText("Loading cards…");
  await expect(page.getByTestId("catalog-no-results")).toHaveCount(0);

  const retry = alert.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();

  fail = false;
  await retry.click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("Loading cards…")).toHaveCount(0);
  await expect(page.getByTestId("catalog").getByTestId("card-tile").first()).toBeVisible();
});
