import { expect, test } from "@playwright/test";

test("Irelia - Graceful's cost choice: playing a spell that chooses her asks Energy or Power", async ({
  page,
}) => {
  await page.goto("/practice?scenario=irelia-discount");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page
    .getByRole("button", { name: /^Select a-irelia-bolt/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirm play" }).click();

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Choose an option.");
  await expect(decision.getByRole("button", { name: "Energy" })).toBeVisible();
  await expect(decision.getByRole("button", { name: "Power" })).toBeVisible();

  await decision.getByRole("button", { name: "Energy" }).click();
  await expect(decision).toContainText("No decision pending.");
  await expect(decision.getByRole("button")).toHaveCount(0);
});
