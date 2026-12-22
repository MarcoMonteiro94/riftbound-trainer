import { expect, test } from "@playwright/test";
import { openPlay } from "./support/play";

// #715: o texto da mesa vale nos dois layouts (o seu lado fica à esquerda no desktop e
// embaixo no celular em pé) e a linha do seu deck não começa nem termina com um "·" solto.

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`table copy and your deck line at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openPlay(page);
    await expect(page.getByTestId("play-hub")).not.toContainText("on the right");

    const you = page.getByTestId("play-you");
    await expect(you).toBeVisible();
    await expect(you.getByRole("heading", { level: 2 })).toHaveText("Annie – Dark Child");
    await expect(you).toContainText("Starter deck");
    for (const line of (await you.innerText()).split("\n")) {
      expect(line.trim()).not.toMatch(/(^·|·$)/);
    }
  });
}
