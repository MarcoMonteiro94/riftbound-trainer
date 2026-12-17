import { expect, test } from "@playwright/test";

// #715: o texto do hub vale nos dois layouts (o deck equipado fica à direita no desktop e acima
// no mobile) e o chip do deck equipado não termina com um "·" solto.

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`hub copy and equipped deck meta at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/play");
    const hub = page.getByTestId("play-hub");
    await expect(hub).toBeVisible();
    await expect(hub).not.toContainText("on the right");
    await expect(hub).toContainText("Every mode runs on your equipped deck");

    const equipped = hub.getByRole("region", { name: "Equipped deck" });
    await expect(equipped).toBeVisible();
    const text = (await equipped.innerText()).replace(/\s+/g, " ");
    expect(text).not.toMatch(/·\s*$/m);
    for (const line of (await equipped.innerText()).split("\n")) {
      expect(line.trim()).not.toMatch(/(^·|·$)/);
    }
    await expect(equipped.getByTestId("equipped-counts")).toContainText(/\d+ main · \d+ runes/);
  });
}
