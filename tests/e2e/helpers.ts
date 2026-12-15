import type { Page } from "@playwright/test";

/** Phone: the practice controls collapse behind the Setup toggle (#272). */
export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId("match-table").waitFor({ state: "visible" });
  const toggle = page.getByTestId("setup-toggle");
  if (!(await toggle.isVisible())) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
