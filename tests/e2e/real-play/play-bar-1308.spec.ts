/**
 * #1308: a barra flutuante de Play não cobre o rodapé do bot (labels e inputs de
 * Auto resolve / Skip animation) nem o botão principal da vez (End Turn etc.)
 * no 390x844. O caminho é a partida real do seed 7462 (azir), sem estado injetado.
 */
import { expect } from "@playwright/test";
import { click } from "../../../scripts/play/property-run";
import { startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const ACTIONS = [
  "Cancel",
  "Select Apprentice Smith, unit, cost 2, 2 Might, ready, playable",
  "Confirm play",
  "End Turn",
  "Select Brutalizer, gear, cost 2, ready, Equip, playable",
  "Choose runes",
  "Confirm play",
  "Equip",
  "Move Apprentice Smith, unit, cost 2, 5 Might, ready, with Brutalizer attached",
  "Move Apprentice Smith, unit, cost 2, 5 Might, ready, with Brutalizer attached",
  "Move Apprentice Smith, unit, cost 2, 5 Might, ready, with Brutalizer attached",
  "Move Apprentice Smith, unit, cost 2, 5 Might, ready, with Brutalizer attached",
  "Move Apprentice Smith, unit, cost 2, 5 Might, ready, with Brutalizer attached",
  "Move here: Altar to Unity",
  "Pass Focus",
  "Select Disciple of Shen, unit, cost 2, 1 Might, ready, Hidden, playable",
  "Cancel",
  "End Turn",
  "Pass Focus",
  "Select Sacred Shears, gear, cost 2, ready, Equip, playable",
  "Select Honest Broker, unit, cost 2, 2 Might, ready, Deathknell, playable",
  "Select Disciple of Shen, unit, cost 2, 1 Might, ready, Hidden, playable",
] as const;

test("the play bar leaves the bot footer and the turn button clickable (#1308)", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone portrait layout");
  test.setTimeout(180_000);
  testInfo.annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1308",
  });
  proof.seed = 7462;
  await page.setViewportSize({ width: 390, height: 844 });
  await startMatch(page, { deck: "azir", seed: 7462, skipAnimation: true });
  // Same replay rule as the property script: an action that is not on screen
  // at its turn is skipped (the shrink keeps steps that may have disappeared).
  for (const action of ACTIONS) {
    const button = page.getByRole("button", { name: action, exact: true }).first();
    const deadline = Date.now() + 4_000;
    while (Date.now() < deadline && !(await button.isVisible().catch(() => false))) {
      await page.waitForTimeout(80);
    }
    if (!(await button.isVisible().catch(() => false))) continue;
    const failure = await click(page, action);
    expect(failure, action).toBeNull();
    await page.waitForTimeout(60);
  }
  const actionBar = page.getByTestId("play-action");
  await expect(actionBar).toHaveAttribute("data-placed", "true");
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.waitForTimeout(150);

  const metrics = await page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const overlap = (
      a: { left: number; top: number; right: number; bottom: number } | null,
      b: { left: number; top: number; right: number; bottom: number } | null,
    ) =>
      a !== null &&
      b !== null &&
      Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
      Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
    const hits = (el: Element | null) => {
      if (el === null) return 0;
      const r = el.getBoundingClientRect();
      let count = 0;
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) {
          const hit = document.elementFromPoint(
            r.left + ((i + 0.5) / 7) * r.width,
            r.top + ((j + 0.5) / 7) * r.height,
          );
          if (
            hit !== null &&
            (hit === el || el.contains(hit) || el.closest("label")?.contains(hit))
          )
            count++;
        }
      }
      return count;
    };
    const bar = document.querySelector<HTMLElement>('[data-testid="play-action"]');
    const selected = document.querySelector<HTMLElement>(
      '[data-area="hand"] button[aria-pressed="true"]',
    );
    const main = document.querySelector<HTMLElement>('[data-testid="chain-action"]');
    const input = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const labelFor = (id: string) => input(id)?.closest("label") ?? null;
    const controls = ["auto-resolve-toggle", "bot-speed-toggle"].flatMap((id) => [
      { id, el: input(id) },
      { id: `${id}-label`, el: labelFor(id) },
    ]);
    const box = rect(bar);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      bar: box,
      side: bar?.getAttribute("data-side") ?? null,
      selected: { rect: rect(selected), hits: hits(selected) },
      main: { label: main?.textContent?.trim() ?? null, rect: rect(main), hits: hits(main) },
      footer: controls.map(({ id, el }) => ({
        id,
        rect: rect(el),
        hits: hits(el),
        overlapBar: overlap(box, rect(el)),
      })),
      overlapsSelected: overlap(box, rect(selected)),
      overlapsMain: overlap(box, rect(main)),
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
    };
  });
  proof.note(`play bar ${JSON.stringify(metrics.bar)} side=${metrics.side}`);
  proof.note(`footer ${JSON.stringify(metrics.footer)}`);
  await proof.shot("play-bar-1308-390x844");

  expect(metrics.bar).not.toBeNull();
  expect(metrics.bar!.left).toBeGreaterThanOrEqual(0);
  expect(metrics.bar!.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bar!.right).toBeLessThanOrEqual(metrics.viewport.width);
  expect(metrics.bar!.bottom).toBeLessThanOrEqual(metrics.viewport.height);
  expect(metrics.overlapsSelected, "covers the selected card").toBe(false);
  expect(metrics.overlapsMain, "covers the main turn button").toBe(false);
  expect(metrics.main.label).toBe("End Turn");
  expect(metrics.main.hits).toBe(49);
  for (const control of metrics.footer) {
    expect(control.overlapBar, `${control.id} covered by play bar`).toBe(false);
    expect(control.hits, `${control.id} reachable`).toBe(49);
  }
  expect(metrics.scroll.width).toBeLessThanOrEqual(metrics.viewport.width);
  expect(metrics.scroll.height).toBeLessThanOrEqual(metrics.viewport.height);

  // The bar is already in its final place: no slide/jump after it appears.
  const before = await actionBar.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.left)} ${Math.round(r.top)} ${Math.round(r.width)} ${Math.round(r.height)}`;
  });
  await page.waitForTimeout(350);
  const after = await actionBar.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.left)} ${Math.round(r.top)} ${Math.round(r.width)} ${Math.round(r.height)}`;
  });
  expect(after).toBe(before);
});
