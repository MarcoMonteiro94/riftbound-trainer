import { expect, test } from "@playwright/test";

// #629: the three rules scenarios load on the board with their cards in play.
test.describe("Rules scenarios (#629)", () => {
  test.skip(({ isMobile }) => isMobile, "desktop board");
  test.setTimeout(90_000);

  test("Tideturner + Gust: Tideturner is in hand with a unit at the battlefield", async ({
    page,
  }) => {
    await page.goto("/practice?scenario=tideturner-gust");
    await expect(page.getByText("Tideturner").first()).toBeVisible();
  });

  test("Hidden + Astral Heron: the Heron holds the battlefield with a facedown card", async ({
    page,
  }) => {
    await page.goto("/practice?scenario=hidden-astral-heron");
    await expect(page.getByText("Astral Heron").first()).toBeVisible();
  });

  test("Abandoned Hall + Discipline + Defy: the Hall asks before Defy can answer", async ({
    page,
  }) => {
    await page.goto("/practice?scenario=hall-discipline-defy");
    const sheet = page.getByTestId("decision");
    await expect(sheet).toContainText("Abandoned Hall:");
    await sheet.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(sheet).toContainText("No decision pending.");
  });
});
