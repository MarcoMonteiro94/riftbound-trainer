/**
 * #1343: no celular deitado (844x390) o aviso do bot não cobre a Base do
 * oponente nem o aviso de alvo; o texto continua no leitor de tela e no Log.
 */
import { expect } from "@playwright/test";
import { click } from "../../../scripts/play/property-run";
import { endTurn, handLabels, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 1440, height: 900 },
  { width: 2560, height: 1300 },
] as const;

test("the bot toast stays off the opponent Base and the target toast (#1343)", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone landscape layout");
  test.setTimeout(180_000);
  testInfo.annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1343",
  });
  proof.seed = 3;
  await page.setViewportSize({ width: 844, height: 390 });
  await startMatch(page, { deck: "annie", seed: 3, skipAnimation: true });
  // Turn 4: the bot has a card on its Base and Disintegrate is playable.
  await endTurn(page);
  await endTurn(page);
  await endTurn(page);
  const playable = (await handLabels(page)).find(
    (label) => label.includes("Disintegrate") && /, playable$/.test(label),
  );
  expect(playable).toBeDefined();
  const failure = await click(page, playable!);
  expect(failure).toBeNull();
  await page.waitForTimeout(150);
  await page
    .getByRole("button", { name: /^Confirm play$|^Auto pay for / })
    .first()
    .click();
  const targetToast = page.getByTestId("target-toast");
  await expect(targetToast).toBeVisible();
  await expect(targetToast).toContainText("Choose target from Disintegrate");

  const check = await page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const visible = (el: Element | null) => {
      if (el === null) return false;
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0 &&
        r.width > 1 &&
        r.height > 1 &&
        !el.getAttribute("aria-hidden")
      );
    };
    const overlap = (
      a: { left: number; top: number; right: number; bottom: number } | null,
      b: { left: number; top: number; right: number; bottom: number } | null,
    ) =>
      a !== null &&
      b !== null &&
      Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
      Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
    const toast = document.querySelector<HTMLElement>('[data-testid="log-toast"]');
    const status = document.querySelector<HTMLElement>('[data-testid="log-toast-status"]');
    const target = document.querySelector<HTMLElement>('[data-testid="target-toast"]');
    const baseCards = [
      ...document.querySelectorAll<HTMLElement>('section[aria-label="Bot\'s Base"] [data-card-id]'),
    ];
    const targets = baseCards.map((card) => {
      const r = card.getBoundingClientRect();
      const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      let hits = 0;
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) {
          const hit = document.elementFromPoint(
            r.left + ((i + 0.5) / 7) * r.width,
            r.top + ((j + 0.5) / 7) * r.height,
          );
          if (
            hit !== null &&
            (hit === card ||
              card.contains(hit) ||
              hit.closest("button")?.contains(card) === true ||
              hit.closest("label")?.contains(card) === true)
          )
            hits++;
        }
      }
      return {
        label: card.getAttribute("aria-label"),
        rect: rect(card),
        centerHit: center?.closest("button")?.getAttribute("aria-label") ?? center?.tagName ?? null,
        centerCoveredByToast: center?.closest('[data-testid="log-toast"]') !== null,
        hits,
      };
    });
    return {
      viewport: { width: innerWidth, height: innerHeight },
      logToast: { rect: rect(toast), visible: visible(toast) },
      status: {
        live: status?.getAttribute("aria-live") ?? null,
        atomic: status?.getAttribute("aria-atomic") ?? null,
        text: status?.textContent ?? null,
      },
      target: rect(target),
      overlapsTarget: overlap(rect(toast), rect(target)) && visible(toast) && visible(target),
      baseCards: targets,
    };
  });
  proof.note(`bot toast ${JSON.stringify(check.logToast)} status=${JSON.stringify(check.status)}`);
  proof.note(`Bot Base targets ${JSON.stringify(check.baseCards)}`);
  await proof.shot("bot-toast-1343-844x390");

  expect(check.logToast.visible, "visual bot toast hidden in landscape").toBe(false);
  expect(check.overlapsTarget).toBe(false);
  expect(check.status.live).toBe("polite");
  expect(check.status.atomic).toBe("true");
  expect(check.status.text).toContain("Bot Ended the turn");
  expect(check.baseCards.length).toBeGreaterThan(0);
  for (const target of check.baseCards) {
    expect(target.centerCoveredByToast, `${target.label} center covered by bot toast`).toBe(false);
    expect(target.hits, `${target.label} reachable`).toBeGreaterThanOrEqual(8);
  }

  // The target toast is on screen at every size. The bot toast is hidden by
  // design on portrait (#774) and replaced by the live region on landscape
  // (#1343), so it can never overlap the target toast.
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    const boxes = await page.evaluate(() => {
      const state = (sel: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (el === null) return null;
        const style = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          visible:
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            Number(style.opacity) > 0 &&
            r.width > 1 &&
            r.height > 1,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        };
      };
      const status = document.querySelector<HTMLElement>('[data-testid="log-toast-status"]');
      return {
        log: state('[data-testid="log-toast"]'),
        target: state('[data-testid="target-toast"]'),
        status: status
          ? {
              live: status.getAttribute("aria-live"),
              atomic: status.getAttribute("aria-atomic"),
              text: status.textContent,
              display: getComputedStyle(status).display,
            }
          : null,
      };
    });
    expect(
      boxes.target?.visible,
      `${viewport.width}x${viewport.height}: target toast visible`,
    ).toBe(true);
    expect(boxes.log?.visible, `${viewport.width}x${viewport.height}: bot visual toast`).toBe(
      false,
    );
    if (boxes.log?.visible && boxes.target?.visible) {
      const overlaps =
        Math.min(boxes.log.right, boxes.target.right) >
          Math.max(boxes.log.left, boxes.target.left) &&
        Math.min(boxes.log.bottom, boxes.target.bottom) > Math.max(boxes.log.top, boxes.target.top);
      expect(overlaps, `${viewport.width}x${viewport.height} bot and target toasts`).toBe(false);
    }
    if (viewport.width === 390 && viewport.height === 844) {
      // Portrait keeps the bot line in the strip (#774): the live region is
      // still mounted with the text, and the target toast is visible above it.
      expect(boxes.status?.live).toBe("polite");
      expect(boxes.status?.text).toContain("Bot Ended the turn");
      expect(
        boxes.log,
        "390x844: bot toast exists in the DOM (hidden by the portrait strip rule)",
      ).not.toBeNull();
    }
  }

  // The text also stays in the Log.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Board log" }).click();
  const log = page.getByTestId("log-section");
  await expect(log).toBeVisible();
  const showEarlier = log.getByRole("button", { name: "Show earlier turns" });
  if (await showEarlier.isVisible().catch(() => false)) await showEarlier.click();
  await expect(log).toContainText("Turn 4 · You");
  await expect(log).toContainText("played Garen - Commander");
});
