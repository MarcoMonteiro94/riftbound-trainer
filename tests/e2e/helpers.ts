import type { Page } from "@playwright/test";

/** Phone: the header controls (Undo, Help, Log, Setup, Concede) live behind Menu. */
export async function openMenu(page: Page): Promise<void> {
  // Right after a navigation the header may not be painted yet: wait for it so
  // the toggle's visibility (CSS, phone only) is read on the real layout.
  await page.getByTestId("match-header").waitFor({ state: "visible" });
  const toggle = page.getByTestId("match-menu-toggle");
  if (!(await toggle.isVisible().catch(() => false))) return;
  // A click before hydration would be lost; retry until React opens the menu.
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await toggle.getAttribute("aria-expanded")) === "true") return;
    await toggle.click({ timeout: 2_000 }).catch(() => {});
    await page.waitForTimeout(40);
  }
}

/** Phone: close the header menu when it is open. */
export async function closeMenu(page: Page): Promise<void> {
  const toggle = page.getByTestId("match-menu-toggle");
  if (!(await toggle.isVisible().catch(() => false))) return;
  if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
}

/** Phone: the practice controls collapse behind the Setup toggle (#272). */
export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId("match-table").waitFor({ state: "visible" });
  let toggle = page.getByTestId("setup-toggle");
  if (!(await toggle.isVisible().catch(() => false))) {
    await page.waitForTimeout(80);
    if (!(await toggle.isVisible().catch(() => false))) await openMenu(page);
  }
  toggle = page.getByTestId("setup-toggle");
  if (!(await toggle.isVisible().catch(() => false))) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  else await closeMenu(page);
}

/** Phone: toggle the Setup drawer from the header menu. */
export async function toggleSetup(page: Page): Promise<void> {
  await openMenu(page);
  await page.getByTestId("setup-toggle").click();
}

/** Phone: click a control inside the header menu; desktop clicks it directly. */
export async function clickHeaderButton(page: Page, name: string, exact = true): Promise<void> {
  await openMenu(page);
  await page.getByTestId("match-header").getByRole("button", { name, exact }).click();
}
