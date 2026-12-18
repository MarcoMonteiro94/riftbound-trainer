import { expect, type Locator, type Page } from "@playwright/test";
import { passChain, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #791: a minimized decision keeps "Show decision" visible without covering the
// bottom bar (Skip animation, Undo, Leave) on a portrait or landscape phone.
const SEED = 3;

async function reachable(locator: Locator) {
  return locator.evaluate((el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return { hits: 0, total: 0 };
    const N = 7;
    let hits = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = r.left + ((i + 0.5) / N) * r.width;
        const y = r.top + ((j + 0.5) / N) * r.height;
        const top = document.elementFromPoint(x, y);
        if (top !== null && (el === top || el.contains(top) || el.closest("label")?.contains(top)))
          hits++;
      }
    }
    return { hits, total: N * N };
  });
}

async function expectBarReachable(page: Page) {
  const controls = [
    page.getByTestId("bot-speed-toggle"),
    page.getByRole("button", { name: "Board undo" }),
    page.getByTestId("board-leave"),
  ];
  for (const control of controls) {
    if (!(await control.isVisible().catch(() => false))) continue;
    const hit = await reachable(control);
    expect(
      hit.hits,
      `${(await control.getAttribute("aria-label")) ?? ""} reachable`,
    ).toBeGreaterThanOrEqual(Math.ceil(hit.total * 0.8));
  }
}

test("minimized decision strip leaves the phone bottom bar reachable", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED });
  await playFromHand(page, "Mystic Poro");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain(page);
  await page.getByRole("button", { name: /^End Turn/ }).click();

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  const minimize = decision.getByRole("button", { name: "Minimize" });
  if (await minimize.isVisible()) await minimize.click();
  await expect(decision).toHaveAttribute("data-collapsed", "true");
  proof.note("Decision minimized from the end-of-turn rune choice");
  await proof.shot("1-minimized-portrait");
  await expectBarReachable(page);

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(decision).toBeInViewport();
  await proof.shot("2-minimized-landscape");
  await expectBarReachable(page);

  const show = decision.getByRole("button", { name: "Show decision" });
  const hit = await reachable(show);
  expect(hit.hits, "Show decision reachable").toBeGreaterThanOrEqual(Math.ceil(hit.total * 0.8));
});
