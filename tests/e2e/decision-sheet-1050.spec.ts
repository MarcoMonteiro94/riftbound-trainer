import { expect, test } from "@playwright/test";
import {
  DECISION_THEMES,
  DECISION_VIEWPORTS,
  expectSheetContained,
  setTheme,
} from "./decision-sheet-layout";

// #1050: combat damage and other decision sheets keep their head and actions
// inside the modal/card and viewport on phones, landscape and desktop, in both
// themes. 390x640 is the iPhone Safari chrome/safe-area height that leaked the
// Auto-assign / Confirm damage footer on production.
const CASES = [
  { scenario: "assign-damage", labels: ["Auto-assign", "Confirm damage"] },
  { scenario: "assign-damage-crowd", labels: ["Auto-assign", "Confirm damage"] },
  { scenario: "decision-distribute", labels: ["Confirm"] },
  { scenario: "decision-order-items", labels: ["Confirm order"] },
] as const;

test("decision sheets stay inside the modal and viewport on every viewport and theme", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets each viewport itself");
  test.setTimeout(240_000);
  for (const viewport of DECISION_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    for (const entry of CASES) {
      await page.goto(`/practice?scenario=${entry.scenario}`);
      const decision = page.getByTestId("decision");
      await expect(decision).toBeVisible();
      if (viewport.width < 900) {
        await expect(decision).toHaveAttribute("data-modal", "true");
      } else if (entry.scenario !== "decision-distribute") {
        await expect(decision).toHaveAttribute("data-anchored", "true");
      }
      for (const theme of DECISION_THEMES) {
        await setTheme(page, theme);
        await expectSheetContained(page, {
          labels: entry.labels,
          label: `${size} ${entry.scenario} ${theme}`,
        });
      }
    }
  }
});

test("combat damage Auto-assign and Confirm are clickable and resolve the decision at 390x640", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets each viewport itself");
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto("/practice?scenario=assign-damage");
  const form = page.getByRole("form", { name: "Assign combat damage" });
  await expect(form).toBeVisible();
  await expect(page.getByTestId("decision")).toHaveAttribute("data-modal", "true");
  const auto = form.getByTestId("auto-assign");
  const confirm = form.getByRole("button", { name: "Confirm damage" });
  expect(
    await auto.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === node || node.contains(hit);
    }),
  ).toBe(true);
  await auto.click();
  await expect(form.getByTestId("damage-assigned")).toHaveText("Assigned 2 of 2");
  await expect(confirm).toBeEnabled();
  expect(
    await confirm.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === node || node.contains(hit);
    }),
  ).toBe(true);
  await confirm.click();
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId("decision")).toContainText("No decision pending.");
});
