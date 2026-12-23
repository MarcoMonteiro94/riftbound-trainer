import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
  { width: 1440, height: 900 },
] as const;

/** Anexa a captura ao relatório e, com `SHOTS_DIR`, grava em disco. */
export async function shot(page: Page, name: string): Promise<void> {
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: "image/png" });
  const dir = process.env.SHOTS_DIR;
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`) });
}

/**
 * #1418: nas quatro telas, cada "Move here" é o elemento que recebe o clique
 * (`elementFromPoint`): o painel Decision não o cobre.
 */
export async function expectMoveHereUncovered(
  page: Page,
  name: string,
  destinations: number,
): Promise<void> {
  const original = page.viewportSize()!;
  const buttons = page.getByRole("button", { name: /^Move here: / });
  for (const viewport of VIEWPORTS) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await expect(buttons, label).toHaveCount(destinations);
    await shot(page, `${name}-${label}`);
    for (let index = 0; index < destinations; index += 1) {
      await expect
        .poll(
          () =>
            buttons.nth(index).evaluate((button) => {
              const box = button.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              if (hit !== null && button.contains(hit)) return "";
              return `${button.getAttribute("aria-label")} covered by ${hit?.outerHTML.slice(0, 160)}`;
            }),
          { message: label },
        )
        .toBe("");
    }
  }
  await page.setViewportSize(original);
}
