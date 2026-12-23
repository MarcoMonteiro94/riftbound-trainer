import { expect, test } from "@playwright/test";
import { chainPanel, expectChainLayout } from "./support/chain-card-1445";

// #1445: uma Chain longa não sobe na carta grande nem nos botões do log. Cenário chain-stack
// (3 itens) com linhas repetidas no DOM até 5 e 7.
for (const count of [3, 5, 7]) {
  test(`${count} items keep the large card and the log clear`, async ({ page }) => {
    await page.goto("/practice?scenario=chain-stack");
    await expect(chainPanel(page)).toHaveAttribute("data-large", "true");
    await chainPanel(page)
      .getByRole("list", { name: "Chain items" })
      .evaluate((list, total) => {
        while (list.children.length < total) {
          list.append(list.lastElementChild!.cloneNode(true));
        }
      }, count);
    await expectChainLayout(page, `rows-${count}`);
  });
}

test("a very low window keeps the list instead of the large card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/practice?scenario=chain-stack");
  await expect(chainPanel(page).getByRole("list", { name: "Chain items" })).toBeVisible();
  await expect(chainPanel(page)).not.toHaveAttribute("data-large", "true");
});
