import { expect, test } from "@playwright/test";

// #748: a card with two printed triggered lines shows only the line that triggered,
// in the trigger order prompt and in the optional-effect question.
test.describe("Trigger line text (#748)", () => {
  test("order prompt shows the hold line of a two-line card", async ({ page }) => {
    await page.goto("/practice?scenario=trigger-order-748");
    const sheet = page.getByTestId("decision");
    await expect(sheet).toContainText(
      "When you hold here, you may return this to its owner's hand.",
    );
    await expect(sheet).not.toContainText("When one or more friendly units attack here");
  });

  test("optional trigger question names its own printed effect", async ({ page }) => {
    await page.goto("/practice?scenario=two-trigger-lines-748");
    const sheet = page.getByTestId("decision");
    await expect(sheet).toContainText("Blast Cone: move an enemy unit?");
    await expect(sheet).not.toContainText("Use this optional effect?");
  });
});
