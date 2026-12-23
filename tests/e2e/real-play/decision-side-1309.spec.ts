import { expect, type Locator, type Page } from "@playwright/test";
import { passChain, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 3;

// #1309: on a landscape phone Annie's end-of-turn rune choice used to have its
// Decision bar centred over the rune row, so the "Choose ... Rune" targets on
// the table could not be tapped. The bar goes to the edge opposite the targets
// (the top for your runes), and opening the player's List still closes in one tap.
async function targetTouchReport(page: Page) {
  return page.locator("[data-pick-id]").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const N = 7;
      let hits = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const x = r.left + ((i + 0.5) / N) * r.width;
          const y = r.top + ((j + 0.5) / N) * r.height;
          const hit = document.elementFromPoint(x, y);
          if (
            hit !== null &&
            (hit === el || el.contains(hit) || el.closest("label")?.contains(hit))
          )
            hits++;
        }
      }
      return { label: el.getAttribute("aria-label") ?? "", hits, total: N * N };
    }),
  );
}

async function expectTargetsTouchable(page: Page, label: string): Promise<void> {
  const targets = await targetTouchReport(page);
  expect(targets.length, `${label}: board targets`).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target.hits, `${label}: ${target.label} receives the touch`).toBeGreaterThan(0);
  }
}

async function hitPoint(locator: Locator): Promise<{ x: number; y: number }> {
  const point = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const N = 7;
    let best: { x: number; y: number; d: number } | null = null;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = r.left + ((i + 0.5) / N) * r.width;
        const y = r.top + ((j + 0.5) / N) * r.height;
        const hit = document.elementFromPoint(x, y);
        if (hit === null || !(hit === el || el.contains(hit) || el.closest("label")?.contains(hit)))
          continue;
        const dx = x - (r.left + r.width / 2);
        const dy = y - (r.top + r.height / 2);
        const d = dx * dx + dy * dy;
        if (best === null || d < best.d) best = { x, y, d };
      }
    }
    return best;
  });
  expect(point, "a reachable point on the target").not.toBeNull();
  return { x: point!.x, y: point!.y };
}

test("landscape phone: the rune decision bar sits opposite the runes and every table target is tappable", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  test.setTimeout(120_000);
  proof.seed = SEED;
  await page.setViewportSize({ width: 844, height: 390 });
  await startMatch(page, { deck: "annie", seed: SEED, skipAnimation: true });
  await playFromHand(page, "Mystic Poro");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain(page);
  await page.getByRole("button", { name: /^End Turn/ }).click();

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");

  for (const viewport of [
    { name: "844x390", width: 844, height: 390 },
    { name: "740x360", width: 740, height: 360 },
  ] as const) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const at = viewport.name;
    await expect(decision, `${at}: bar opposite the runes`).toHaveAttribute(
      "data-target-bar",
      "top",
    );
    const bar = (await decision.boundingBox())!;
    expect(bar.y, `${at}: bar anchored at the top`).toBeLessThanOrEqual(1);
    expect(bar.x, `${at}: bar left`).toBeGreaterThanOrEqual(-1);
    expect(bar.x + bar.width, `${at}: bar clear of the rail`).toBeLessThanOrEqual(
      viewport.width - 44 + 1,
    );
    await expectTargetsTouchable(page, `${at} list closed`);
    proof.note(`${at} list closed: ${JSON.stringify(await targetTouchReport(page))}`);

    const list = decision.getByRole("button", { name: "List", exact: true });
    await list.click();
    const hide = decision.getByRole("button", { name: "Hide list", exact: true });
    await expect(hide, `${at}: Hide list visible`).toBeVisible();
    const hidePoint = await hitPoint(hide);
    await page.mouse.click(hidePoint.x, hidePoint.y);
    await expect(decision.getByRole("button", { name: "List", exact: true }), at).toBeVisible();
    await expectTargetsTouchable(page, `${at} after closing the list`);
    await proof.shot(`decision-${at}`);

    // Tap a rune on the table (not in the list): the counter reacts.
    const rune = page
      .getByTestId("match-table")
      .getByRole("button", { name: /^Choose .*Rune/ })
      .first();
    const point = await hitPoint(rune);
    await page.mouse.click(point.x, point.y);
    await expect(decision.getByTestId("objects-counter"), `${at}: chosen on the table`).toHaveText(
      "1 of up to 2 chosen",
    );
    // Clear the pick so the next viewport starts from zero (tapping again un-chooses).
    await page.mouse.click(point.x, point.y);
    await expect(decision.getByTestId("objects-counter"), at).toHaveText("0 of up to 2 chosen");
  }

  const rune = page
    .getByTestId("match-table")
    .getByRole("button", { name: /^Choose .*Rune/ })
    .first();
  const point = await hitPoint(rune);
  await page.mouse.click(point.x, point.y);
  await expect(decision.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision).not.toHaveAttribute("role", "dialog");
});
