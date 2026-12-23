import { expect, type Page } from "@playwright/test";

/** #1284: chrome that stays live while a decision is open (desktop panel, phone rail). */
export const LIVE_DECISION_BACKGROUND = [
  '[data-area="panel"]',
  '[data-testid="match-header"]',
  '[data-testid="board-rail"]',
] as const;

/**
 * The decision dialog centres on the board area (desktop field, beside the side
 * panel) and on the viewport on phones.
 */
export async function expectDecisionCentred(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]');
    if (dialog === null) throw new Error("no decision dialog");
    const rect = dialog.getBoundingClientRect();
    const field = document
      .querySelector<HTMLElement>('[data-area="field"]')
      ?.getBoundingClientRect();
    const desktop = window.innerWidth >= 900 && window.innerHeight > 500;
    const cx = desktop && field ? field.x + field.width / 2 : window.innerWidth / 2;
    const cy = desktop && field ? field.y + field.height / 2 : window.innerHeight / 2;
    return {
      dx: rect.x + rect.width / 2 - cx,
      dy: rect.y + rect.height / 2 - cy,
    };
  });
  expect(Math.abs(metrics.dx), `${label}: centred x`).toBeLessThanOrEqual(1.5);
  expect(Math.abs(metrics.dy), `${label}: centred y`).toBeLessThanOrEqual(1.5);
}

/** #1284: the dialog is a dialog, but not aria-modal while the panel stays live. */
export async function expectDecisionNotModal(page: Page, label: string): Promise<void> {
  const dialog = page.getByTestId("decision");
  await expect(dialog, `${label}: role dialog`).toHaveAttribute("role", "dialog");
  await expect(dialog, `${label}: no aria-modal`).not.toHaveAttribute("aria-modal", "true");
}

/** #1284: the board field is inert unless the choice is made on it. */
export async function expectDecisionFieldState(
  page: Page,
  options: { readonly live: boolean; readonly label: string },
): Promise<void> {
  const state = await page.evaluate(() => {
    const field = document.querySelector<HTMLElement>('[data-area="field"]');
    return {
      inert: field?.closest("[inert]") !== null && field?.closest("[inert]") !== undefined,
      ariaHidden: field?.closest('[aria-hidden="true"]') !== null,
    };
  });
  expect(state.inert, `${options.label}: field inert`).toBe(!options.live);
  expect(state.ariaHidden, `${options.label}: field aria-hidden`).toBe(!options.live);
}

/** #1284: on desktop the header and side panel stay live; on phones the rail does. */
export async function expectDecisionChromeLive(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const desktop = window.innerWidth >= 900 && window.innerHeight > 500;
    const hidden = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (element === null) return null;
      return (
        element.hasAttribute("inert") ||
        element.closest("[inert]") !== null ||
        element.getAttribute("aria-hidden") === "true" ||
        element.closest('[aria-hidden="true"]') !== null
      );
    };
    return {
      desktop,
      header: hidden('[data-testid="match-header"]'),
      panel: hidden('[data-area="panel"]'),
      rail: hidden('[data-testid="board-rail"]'),
    };
  });
  if (state.desktop) {
    expect(state.header, `${label}: header live`).toBe(false);
    expect(state.panel, `${label}: side panel live`).toBe(false);
  } else {
    expect(state.rail, `${label}: board rail live`).toBe(false);
  }
}

/** #1284: panel controls are the topmost element at their centre (elementFromPoint). */
export async function expectPanelControlsHit(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const desktop = window.innerWidth >= 900 && window.innerHeight > 500;
    const panel = document.querySelector<HTMLElement>('[data-area="panel"]');
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]');
    const visibleAtCenter = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return false;
      let parent = element.parentElement;
      while (parent !== null) {
        const style = getComputedStyle(parent);
        if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) {
          const box = parent.getBoundingClientRect();
          if (cx < box.x || cx > box.right || cy < box.y || cy > box.bottom) return false;
        }
        parent = parent.parentElement;
      }
      // A log line scrolled under its sticky turn title is out of view too.
      const over = document.elementFromPoint(cx, cy);
      return !(
        over !== null &&
        element.closest('[data-testid="turn-log"]') !== null &&
        over.closest('[data-testid="turn-log"]') !== null &&
        getComputedStyle(over).position === "sticky"
      );
    };
    const buttons = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="match-header"] button, [data-area="panel"] button',
      ),
    ].filter(
      (element) =>
        !element.hasAttribute("disabled") &&
        element.closest("[inert]") === null &&
        visibleAtCenter(element),
    );
    const misses = buttons
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return {
          name: (element.getAttribute("aria-label") ?? element.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim(),
          hit: hit !== null && (hit === element || element.contains(hit)),
        };
      })
      .filter((entry) => !entry.hit)
      .map((entry) => entry.name);
    const panelBox = panel?.getBoundingClientRect() ?? null;
    const layerBox = layer?.getBoundingClientRect() ?? null;
    const overlap =
      panelBox === null || layerBox === null
        ? 0
        : Math.max(0, Math.min(panelBox.right, layerBox.right) - Math.max(panelBox.x, layerBox.x)) *
          Math.max(
            0,
            Math.min(panelBox.bottom, layerBox.bottom) - Math.max(panelBox.y, layerBox.y),
          );
    return { desktop, count: buttons.length, misses, overlap };
  });
  if (!result.desktop) return;
  expect(result.count, `${label}: panel controls present`).toBeGreaterThan(0);
  expect(result.misses, `${label}: panel controls hit by elementFromPoint`).toEqual([]);
  expect(result.overlap, `${label}: scrim does not cover the side panel`).toBe(0);
}
