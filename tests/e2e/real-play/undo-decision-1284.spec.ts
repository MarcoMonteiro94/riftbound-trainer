import { expect, type Page } from "@playwright/test";
import { passChain, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 3;

const turnState = (page: Page) =>
  page
    .getByTestId("turn-block")
    .evaluate((el) => `${el.getAttribute("data-title")} | ${el.getAttribute("data-detail")}`);

const dialog = (page: Page) => page.getByTestId("decision");

async function measureMobileUndo(page: Page, label: string) {
  const undo = page.getByRole("button", { name: "Board undo", exact: true });
  await expect(undo, `${label}: Undo visible`).toBeVisible();
  const metrics = await undo.evaluate((element) => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    const rule = element.getBoundingClientRect();
    const panel = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    const panelBox = panel.getBoundingClientRect();
    const hit = document.elementFromPoint(rule.x + rule.width / 2, rule.y + rule.height / 2);
    const dialogButtons = [...panel.querySelectorAll<HTMLElement>("button, input, select, a[href]")]
      .filter((button) => {
        const r = button.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !button.closest("[inert]");
      })
      .map((button) => ({
        name: (button.getAttribute("aria-label") ?? button.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim(),
        box: box(button),
        hit: (() => {
          const r = button.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return top !== null && (top === button || button.contains(top));
        })(),
      }));
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return {
      undo: box(element),
      hit: hit !== null && (hit === element || element.contains(hit)),
      dialogOverlap: overlap(rule, panelBox),
      buttonOverlaps: dialogButtons
        .map((button) => {
          const r = button.box;
          const overlapArea = overlap(rule, new DOMRect(r.x, r.y, r.width, r.height));
          return overlapArea > 0 ? button.name : null;
        })
        .filter((name): name is string => name !== null),
      buttons: dialogButtons,
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      },
    };
  });
  expect(metrics.undo.width, `${label}: Undo width`).toBeGreaterThanOrEqual(44);
  expect(metrics.undo.height, `${label}: Undo height`).toBeGreaterThanOrEqual(44);
  expect(metrics.undo.x, `${label}: Undo inside viewport left`).toBeGreaterThanOrEqual(-1);
  expect(metrics.undo.y, `${label}: Undo inside viewport top`).toBeGreaterThanOrEqual(-1);
  expect(metrics.undo.right, `${label}: Undo inside viewport right`).toBeLessThanOrEqual(
    metrics.scroll.innerWidth + 1,
  );
  expect(metrics.undo.bottom, `${label}: Undo inside viewport bottom`).toBeLessThanOrEqual(
    metrics.scroll.innerHeight + 1,
  );
  expect(metrics.hit, `${label}: Undo hit-testable`).toBe(true);
  expect(metrics.dialogOverlap, `${label}: Undo does not cover the dialog`).toBe(0);
  expect(metrics.buttonOverlaps, `${label}: Undo does not cover dialog buttons`).toEqual([]);
  for (const button of metrics.buttons) {
    expect(button.hit, `${label}: dialog button ${button.name} stays reachable`).toBe(true);
  }
  expect(metrics.scroll.width, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(
    metrics.scroll.innerWidth + 1,
  );
  expect(metrics.scroll.height, `${label}: no vertical page scroll`).toBeLessThanOrEqual(
    metrics.scroll.innerHeight + 1,
  );
}

test("Undo with a decision open reverts the turn without minimizing, and Redo returns", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(150_000);
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED });
  await playFromHand(page, "Mystic Poro");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain(page);
  const before = await turnState(page);

  await page.getByRole("button", { name: /^End Turn/ }).click();
  const decision = dialog(page);
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decision).toHaveAttribute("role", "dialog");
  await expect(decision).not.toHaveAttribute("aria-modal", "true");
  proof.note(`Turn before End Turn: ${before}`);
  proof.note(`Decision open: ${(await decision.innerText()).replace(/\s+/g, " ").trim()}`);
  await proof.shot("1-decision-open");

  const desktop = testInfo.project.name === "desktop";
  const undo = desktop
    ? page.getByTestId("match-header").getByRole("button", { name: "Undo", exact: true })
    : page.getByRole("button", { name: "Board undo", exact: true });
  const redo = desktop
    ? page.getByTestId("match-header").getByRole("button", { name: "Redo", exact: true })
    : page.getByRole("button", { name: "Board redo", exact: true });

  if (desktop) {
    await expect(undo).toBeVisible();
    const panel = page.locator('[data-area="panel"]');
    const panelHit = await panel.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top !== null && (top === element || element.contains(top));
    });
    expect(panelHit, "side panel outside the scrim and clickable").toBe(true);
    const undoHit = await undo.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top !== null && (top === element || element.contains(top));
    });
    expect(undoHit, "desktop Undo hit-testable with the decision open").toBe(true);
  } else {
    await measureMobileUndo(page, "390x844");
  }

  await undo.click();
  await expect(page.getByTestId("decision-layer")).toHaveCount(0);
  await expect(decision).not.toHaveAttribute("role", "dialog");
  await expect(page.locator("[inert]"), "no inert left after Undo").toHaveCount(0);
  expect(await turnState(page)).toBe(before);
  proof.note(`After Undo: ${await turnState(page)}`);
  await proof.shot("2-after-undo");

  await redo.click();
  await expect(decision).toHaveAttribute("role", "dialog");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decision).not.toHaveAttribute("aria-modal", "true");
  await expect(decision.locator("h2")).toBeFocused();
  proof.note(`After Redo: ${(await decision.innerText()).replace(/\s+/g, " ").trim()}`);

  if (!desktop) {
    for (const viewport of [
      { width: 390, height: 844, name: "390x844" },
      { width: 360, height: 740, name: "360x740" },
      { width: 844, height: 390, name: "844x390" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(120);
      await expect(decision).toBeVisible();
      await measureMobileUndo(page, viewport.name);
      await proof.shot(`3-undo-${viewport.name}`);
      await page.getByRole("button", { name: "Board undo", exact: true }).click();
      await expect(page.getByTestId("decision-layer")).toHaveCount(0);
      const railRedo = page.getByRole("button", { name: "Board redo", exact: true });
      if (await railRedo.isVisible().catch(() => false)) {
        await railRedo.click();
      } else {
        await page.getByTestId("match-menu-toggle").click();
        await page
          .getByTestId("match-header")
          .getByRole("button", { name: "Redo", exact: true })
          .click();
      }
      await expect(decision).toHaveAttribute("role", "dialog");
    }
  }
});
