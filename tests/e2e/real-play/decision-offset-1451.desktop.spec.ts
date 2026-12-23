import { expect, type Page } from "@playwright/test";
import { startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #1451: no desktop, o painel Decision sai do centro quando cobre o alvo que pede para tocar.
// Seed 1538, deck annie dos dois lados: Pouty Poro em Grove of the God-Willow e Flash no
// Showdown, com um só alvo possível (achado pelo property-nightly).
const SEED = 1538;
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

const PORO = "Pouty Poro, unit, cost 2, 2 Might";
const RUNE = "Choose Fury Rune, exhausted";

async function press(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("button", { name, exact: true }).first().click();
}

async function toFlashTarget(page: Page): Promise<void> {
  await startMatch(page, { deck: "annie", seed: SEED, skipAnimation: true });
  await press(page, "End Turn");
  await press(page, `Select ${PORO}, ready, Deflect 1, playable`);
  await press(page, "Auto pay for Pouty Poro");
  await press(page, "End Turn");
  // Annie - Dark Child: prepara 2 runas no fim do turno.
  await press(page, RUNE);
  await page.getByRole("button", { name: RUNE, exact: true }).nth(1).click();
  await press(page, "Confirm");
  await press(page, "Select Incinerate, spell, cost 2, ready, Action, playable");
  await press(page, "Auto pay for Incinerate");
  await press(page, "Pass Focus");
  await press(page, `Move ${PORO}, ready, Deflect 1`);
  await press(page, "Move here: Grove of the God-Willow");
  await press(page, "Select Flash, spell, cost 2, ready, Reaction, playable");
  await press(page, "Confirm play");
}

for (const viewport of VIEWPORTS) {
  test(`the Flash target is tappable with the Decision open at ${viewport.width}x${viewport.height} (#1451)`, async ({
    page,
    proof,
  }) => {
    proof.seed = SEED;
    await page.setViewportSize(viewport);
    await toFlashTarget(page);

    const dialog = page.getByRole("dialog").and(page.getByTestId("decision"));
    await expect(dialog).toContainText("Flash: choose up to 1 target");
    const target = page.locator('[data-area="field"]').getByRole("button", {
      name: /^Choose Pouty Poro/,
    });
    await page.screenshot({ path: test.info().outputPath("decision-open.png") });
    const before = (await dialog.boundingBox())!;
    await target.click({ timeout: 5_000 });
    await expect(target).toHaveAttribute("aria-pressed", "true");
    // Escolher não faz o painel pular.
    expect(await dialog.boundingBox()).toEqual(before);
    const covered = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="decision"]')!.getBoundingClientRect();
      const out =
        panel.left < 0 ||
        panel.top < 0 ||
        panel.right > window.innerWidth ||
        panel.bottom > window.innerHeight;
      const over = ["main-action-band", "target-toast"].filter((id) => {
        const rect = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return (
          rect !== undefined &&
          rect.width > 0 &&
          panel.left < rect.right &&
          panel.right > rect.left &&
          panel.top < rect.bottom &&
          panel.bottom > rect.top
        );
      });
      return { out, over };
    });
    expect(covered).toEqual({ out: false, over: [] });
  });
}
