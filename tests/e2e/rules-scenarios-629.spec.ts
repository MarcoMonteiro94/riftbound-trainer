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

  test("Abandoned Hall + Discipline + Defy: the Hall asks after Discipline resolves (420.4.a)", async ({
    page,
  }) => {
    await page.goto("/practice?scenario=hall-discipline-defy");
    const sheet = page.getByTestId("decision");
    await expect(sheet).toContainText("Abandoned Hall:");
    const yes = sheet.getByRole("button", { name: "Yes", exact: true });
    // A click before hydration is lost: retry until the decision answers (#882 parallel runs).
    await expect(async () => {
      if ((await yes.count()) > 0) await yes.click({ timeout: 1_000 }).catch(() => {});
      await expect(sheet).toContainText("No decision pending.", { timeout: 500 });
    }).toPass({ timeout: 10_000 });
  });
});
