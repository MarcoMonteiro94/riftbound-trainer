import { expect } from "@playwright/test";
import { answer, endTurn, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #792: on a crowded phone battlefield the "Move here" destination must sit above the bot's
// units, not under them. Seed 1 with the Azir deck: Clockwork Keeper stays ready in the Base
// while the bot fills Trifarian War Camp (First Mate, Recruit and Crackshot Corsair) by turn 6.
test("Move here stays above the bot's units on a crowded battlefield (#792)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/792",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  for (let turn = 2; turn <= 6; turn++) await endTurn(page);

  const field = page.getByRole("region", { name: "Battlefield Trifarian War Camp" });
  const enemyUnits = field.getByRole("img", {
    name: /^(Vanguard Attendant|Crackshot Corsair|First Mate|Recruit),/,
  });
  await expect.poll(() => enemyUnits.count()).toBeGreaterThanOrEqual(2);
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();

  const destination = page.getByRole("button", { name: "Move here: Trifarian War Camp" });
  await expect(destination).toBeVisible();
  // As fontes de display carregam depois do primeiro quadro e o span entra com animação
  // (`cardActionIn`); medir antes deixa o span alguns pixels fora do botão (#882).
  await page.evaluate(async () => {
    await document.fonts.ready;
    const span = document.querySelector('[aria-label^="Move here:"] span');
    await Promise.all((span?.getAnimations() ?? []).map((a) => a.finished.catch(() => {})));
  });
  const layout = await destination.evaluate((el) => {
    const button = el as HTMLElement;
    const rect = button.getBoundingClientRect();
    const span = button.querySelector("span")!;
    const spanRect = span.getBoundingClientRect();
    const battlefield = button.closest('[data-area="battlefield"]')!;
    const units = [...battlefield.querySelectorAll<HTMLElement>("[data-card-id]")];
    const at = (x: number, y: number) => document.elementFromPoint(x, y);
    const N = 7;
    let hits = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = rect.left + ((i + 0.5) / N) * rect.width;
        const y = rect.top + ((j + 0.5) / N) * rect.height;
        const hit = at(x, y);
        if (hit !== null && button.contains(hit)) hits++;
      }
    }
    const unitsBelow = units.map((unit) => {
      const r = unit.getBoundingClientRect();
      const hit = at(r.left + r.width / 2, r.top + r.height / 2);
      return {
        label: unit.getAttribute("aria-label") ?? "",
        below: hit !== null && button.contains(hit),
      };
    });
    const inside = (r: DOMRect) =>
      r.left >= rect.left && r.right <= rect.right && r.top >= rect.top && r.bottom <= rect.bottom;
    return {
      hits,
      total: N * N,
      inViewport:
        rect.left >= 0 &&
        rect.top >= 0 &&
        rect.right <= window.innerWidth &&
        rect.bottom <= window.innerHeight,
      spanInButton: inside(spanRect),
      spanInViewport:
        spanRect.left >= 0 &&
        spanRect.top >= 0 &&
        spanRect.right <= window.innerWidth &&
        spanRect.bottom <= window.innerHeight,
      spanText: (span.textContent ?? "").trim(),
      unitsBelow,
    };
  });

  proof.note(
    `Move here: ${layout.hits}/${layout.total} points hit the destination, ` +
      `${layout.unitsBelow.filter((u) => u.below).length}/${layout.unitsBelow.length} bot units below it`,
  );
  expect(layout.spanText).toBe("Move here");
  expect(layout.inViewport).toBe(true);
  expect(layout.spanInButton).toBe(true);
  expect(layout.spanInViewport).toBe(true);
  expect(layout.unitsBelow.length).toBeGreaterThanOrEqual(2);
  for (const unit of layout.unitsBelow) {
    expect(unit.below, `${unit.label} covers the Move here destination`).toBe(true);
  }
  expect(layout.hits).toBe(layout.total);
  await proof.shot("1-move-here-over-bot-units");
  await proof.check("Move here destination", destination, {
    expected: "Move here fully visible above both bot units",
    observed: `${layout.hits}/${layout.total} points hit; ${layout.unitsBelow.filter((u) => u.below).length}/${layout.unitsBelow.length} bot units below`,
    pad: 0,
  });

  await destination.click();
  await expect(field.getByRole("img", { name: /^Clockwork Keeper,/ })).toBeVisible();
  await expect(destination).toHaveCount(0);
  proof.note("Clockwork Keeper moved from the Base to Trifarian War Camp");
  await proof.shot("2-keeper-moved-to-trifarian-war-camp");
});
