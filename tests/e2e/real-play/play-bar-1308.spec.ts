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

  const VIEWPORTS = [
    { name: "390x844", width: 390, height: 844 },
    { name: "360x740", width: 360, height: 740 },
    { name: "844x390", width: 844, height: 390 },
  ] as const;

  const waitSettled = async () => {
    let previous = "";
    for (let i = 0; i < 50; i++) {
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const current = await actionBar.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return `${Math.round(r.left)} ${Math.round(r.top)} ${Math.round(r.width)} ${Math.round(r.height)}`;
      });
      if (current === previous && i > 1) return current;
      previous = current;
      await page.waitForTimeout(100);
    }
    return previous;
  };

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const stable = await waitSettled();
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
        if (r.width < 1 || r.height < 1) return 0;
        let count = 0;
        for (let i = 0; i < 7; i++) {
          for (let j = 0; j < 7; j++) {
            const hit = document.elementFromPoint(
              r.left + ((i + 0.5) / 7) * r.width,
              r.top + ((j + 0.5) / 7) * r.height,
            );
            if (
              hit !== null &&
              (hit === el ||
                el.contains(hit) ||
                el.closest("label")?.contains(hit) === true ||
                hit.closest("label")?.contains(el) === true)
            )
              count++;
          }
        }
        return count;
      };
      const visible = (el: Element): el is HTMLElement =>
        el instanceof HTMLElement &&
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0;
      const bar = document.querySelector<HTMLElement>('[data-testid="play-action"]');
      const selected = document.querySelector<HTMLElement>(
        '[data-area="hand"] button[aria-pressed="true"]',
      );
      const main = document.querySelector<HTMLElement>('[data-testid="chain-action"]');
      const footerControls = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-testid="board-rail"] :is(button, a), [data-testid="bot-status"] :is(label, input)',
        ),
      ].filter(visible);
      const box = rect(bar);
      const mainHits = hits(main);
      const before = bar?.style.visibility ?? "";
      if (bar) bar.style.visibility = "hidden";
      const baseline = footerControls.map((el) => ({
        label:
          el.getAttribute("aria-label") ??
          (el.matches("label") ? `label:${el.textContent?.trim()}` : el.textContent?.trim()) ??
          el.tagName,
        id: el.getAttribute("data-testid"),
        tag: el.tagName,
        rect: rect(el),
        baselineHits: hits(el),
        overlapBar: overlap(box, rect(el)),
      }));
      if (bar) bar.style.visibility = before;
      const present = footerControls.map((el, index) => ({
        ...baseline[index]!,
        presentHits: hits(el),
      }));
      return {
        viewport: { width: innerWidth, height: innerHeight },
        bar: box,
        side: bar?.getAttribute("data-side") ?? null,
        selected: { rect: rect(selected), hits: hits(selected) },
        main: { label: main?.textContent?.trim() ?? null, rect: rect(main), hits: mainHits },
        footer: present,
        overlapsSelected: overlap(box, rect(selected)),
        overlapsMain: overlap(box, rect(main)),
        scroll: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
      };
    });
    proof.note(
      `${viewport.name}: bar ${JSON.stringify(metrics.bar)} side=${metrics.side} selectedHits=${metrics.selected.hits} mainHits=${metrics.main.hits} footer=${JSON.stringify(metrics.footer)}`,
    );
    await proof.shot(`play-bar-1308-${viewport.name}`);

    expect(metrics.bar, `${viewport.name}: bar box`).not.toBeNull();
    expect(metrics.bar!.left, `${viewport.name}: left`).toBeGreaterThanOrEqual(0);
    expect(metrics.bar!.top, `${viewport.name}: top`).toBeGreaterThanOrEqual(0);
    expect(metrics.bar!.right, `${viewport.name}: right`).toBeLessThanOrEqual(
      metrics.viewport.width,
    );
    expect(metrics.bar!.bottom, `${viewport.name}: bottom`).toBeLessThanOrEqual(
      metrics.viewport.height,
    );
    expect(metrics.overlapsSelected, `${viewport.name}: covers the selected card`).toBe(false);
    expect(metrics.overlapsMain, `${viewport.name}: covers the main turn button`).toBe(false);
    expect(metrics.main.label, `${viewport.name}: main label`).toBe("End Turn");
    expect(metrics.main.hits, `${viewport.name}: main button reachable`).toBe(49);
    expect(metrics.footer.length, `${viewport.name}: footer controls present`).toBeGreaterThan(0);
    for (const control of metrics.footer) {
      expect(control.overlapBar, `${viewport.name} ${control.label} overlap bar`).toBe(false);
      expect(
        control.presentHits,
        `${viewport.name} ${control.label} reachable (baseline ${control.baselineHits})`,
      ).toBeGreaterThanOrEqual(control.baselineHits);
      if (control.baselineHits === 49) {
        expect(control.presentHits, `${viewport.name} ${control.label} 49/49`).toBe(49);
      }
    }
    expect(metrics.scroll.width, `${viewport.name}: horizontal scroll`).toBeLessThanOrEqual(
      metrics.viewport.width,
    );
    expect(metrics.scroll.height, `${viewport.name}: vertical scroll`).toBeLessThanOrEqual(
      metrics.viewport.height,
    );
    const after = await waitSettled();
    expect(after, `${viewport.name}: bar stays put`).toBe(stable);
  }
});
