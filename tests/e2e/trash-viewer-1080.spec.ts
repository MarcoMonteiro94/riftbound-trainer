import { expect, test, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  passChain,
  playFromHand,
  startMatch,
  type DeckFile,
} from "../../scripts/play/driver";

// #1080: the Trash pile viewer (and any pile viewer) is a topmost modal over
// the whole board. Reproduced in a real seeded match against the bot (no
// injected state): Death Mark and Blood Rush leave 5 real cards in the Trash
// on turn 2. The overlay is measured in the DOM (elementFromPoint, boxes,
// inert/aria-hidden, focus, overflow), not by reading screenshots.

// Zed (fury/chaos): seed 12 opens with Death Mark + Blood Rush. Death Mark
// burns/fills the Trash to 4 cards, then Blood Rush (Repeat = No) brings it to 5.
const TRASH_DEATH_MARK_DECK: DeckFile = {
  legend: "Zed - Master of Shadows",
  champion: "Zed - From the Shadows",
  mainDeck: [
    { name: "Death Mark", count: 3 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Blood Rush", count: 3 },
    { name: "Cleave", count: 3 },
    { name: "Hextech Ray", count: 3 },
    { name: "Gust", count: 3 },
    { name: "Flash", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Morbid Return", count: 2 },
    { name: "Disintegrate", count: 2 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

const TABLE = '[data-testid="match-table"]';
const VIEWER = '[data-testid="pile-viewer"]';
const TRASH_TRIGGER = '[data-pile="trash"][aria-label^="You: Trash,"]';

async function setTheme(page: Page, theme: "dark" | "light"): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("riftbound.theme", next);
    } catch {
      // storage blocked: the attribute still fixes the theme
    }
  }, theme);
  await page.waitForTimeout(30);
}

async function reachTrashWithFiveCards(page: Page): Promise<void> {
  await startMatch(page, { deck: TRASH_DEATH_MARK_DECK, seed: 12, skipAnimation: true });
  await playFromHand(page, "Death Mark");
  await page.waitForTimeout(400);
  await passChain(page);
  await expect
    .poll(
      async () =>
        (await page
          .locator(TRASH_TRIGGER)
          .getAttribute("aria-label")
          .catch(() => "")) ?? "",
    )
    .toContain("4 cards");
  await endTurn(page);
  await playFromHand(page, "Blood Rush");
  await page.waitForTimeout(300);
  await answer(page, false);
  await passChain(page);
  await expect
    .poll(
      async () =>
        (await page
          .locator(TRASH_TRIGGER)
          .getAttribute("aria-label")
          .catch(() => "")) ?? "",
    )
    .toContain("5 cards");
}

const CHROME_SELECTORS = [
  '[data-testid="match-header"]',
  '[data-testid="board-icons"]',
  '[data-testid="board-rail"]',
  '[data-testid="match-toasts"]',
  '[data-testid^="score-track-"] [data-node]',
  '[data-testid^="score-track-"]',
] as const;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface TrashProbe {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly dialog: Box;
  readonly heading: Box;
  readonly close: Box;
  readonly cards: readonly Box[];
  readonly cardLabels: readonly string[];
  readonly dialogClientWidth: number;
  readonly dialogScrollWidth: number;
  readonly dialogClientHeight: number;
  readonly dialogScrollHeight: number;
  readonly bodyClientWidth: number;
  readonly bodyScrollWidth: number;
  readonly bodyScrollHeight: number;
  readonly bodyClientHeight: number;
  readonly bodyOverflowY: string;
  readonly backdropZ: string;
  readonly backdropParentIsBody: boolean;
  readonly chromeAbove: readonly string[];
  readonly hits: readonly {
    readonly label: string;
    readonly insideDialog: boolean;
    readonly hitLabel: string;
    readonly hitChrome: string | null;
  }[];
  readonly headingHitOwn: boolean;
  readonly closeHitOwn: boolean;
  readonly cardsHitOwn: readonly boolean[];
  readonly activeInsideDialog: boolean;
  readonly activeLabel: string;
  readonly backgroundInert: boolean;
  readonly backgroundAriaHidden: boolean;
  readonly backgroundInteractive: number;
  readonly backgroundReachable: readonly string[];
  readonly chromeInert: readonly string[];
  readonly documentScroll: {
    readonly width: number;
    readonly height: number;
    readonly innerWidth: number;
    readonly innerHeight: number;
    readonly scrollX: number;
    readonly scrollY: number;
  };
  readonly colors: {
    readonly dialogBg: string;
    readonly title: string;
    readonly close: string;
    readonly owner: string;
  };
  readonly contrast: {
    readonly title: number;
    readonly close: number;
    readonly owner: number;
  };
  readonly closeTarget: { readonly width: number; readonly height: number };
  readonly titleText: string;
  readonly cardCount: number;
  readonly role: string | null;
  readonly ariaModal: string | null;
  readonly labelledBy: string | null;
  readonly closeClipped: boolean;
  readonly headingClipped: boolean;
}

async function probeTrash(page: Page): Promise<TrashProbe> {
  return page.evaluate(
    ({ viewer, chromeSelectors }) => {
      const parseRgb = (value: string) => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        if (!match) return [0, 0, 0, 1] as const;
        const parts = match[1]!
          .split(/[\s,/]+/)
          .filter(Boolean)
          .map(Number);
        return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1] as const;
      };
      const lum = (rgb: readonly [number, number, number, number]) => {
        const channel = (value: number) => {
          const v = value / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
      };
      const contrast = (a: string, b: string) => {
        const [light, dark] = [lum(parseRgb(a)), lum(parseRgb(b))].sort((x, y) => y - x);
        return (light! + 0.05) / (dark! + 0.05);
      };
      const norm = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
      const labelOf = (el: Element) =>
        `${el.tagName.toLowerCase()}${
          el.getAttribute("aria-label") ? `[${norm(el.getAttribute("aria-label"))}]` : ""
        }:${norm(el.textContent).slice(0, 30)}`;
      const boxOf = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return (
          r.width > 0 &&
          r.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0
        );
      };
      const dialog = document.querySelector<HTMLElement>(viewer)!;
      const backdrop = dialog.parentElement!;
      const heading = dialog.querySelector<HTMLElement>("h2")!;
      const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close Trash"]')!;
      const body = dialog.querySelector<HTMLElement>("[data-pile-viewer-body]")!;
      const cards = [...dialog.querySelectorAll<HTMLButtonElement>('button[aria-label^="View "]')];
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const dialogBox = boxOf(dialog);
      const headingBox = boxOf(heading);
      const closeBox = boxOf(close);
      const cardBoxes = cards.map(boxOf);

      const chrome = [...document.querySelectorAll<HTMLElement>(chromeSelectors.join(","))].filter(
        (el) => !dialog.contains(el) && visible(el),
      );
      const chromeMatch = (el: Element | null): string | null => {
        if (el === null || dialog.contains(el)) return null;
        for (const selector of chromeSelectors) {
          const hit = el.closest(selector);
          if (hit !== null && !dialog.contains(hit)) return labelOf(hit);
        }
        return null;
      };

      const hits: {
        label: string;
        insideDialog: boolean;
        hitLabel: string;
        hitChrome: string | null;
      }[] = [];
      const sample = (label: string, x: number, y: number) => {
        const hit = document.elementFromPoint(
          Math.max(0, Math.min(viewport.width - 1, x)),
          Math.max(0, Math.min(viewport.height - 1, y)),
        );
        hits.push({
          label,
          insideDialog: hit !== null && (hit === dialog || dialog.contains(hit)),
          hitLabel: hit === null ? "none" : labelOf(hit),
          hitChrome: chromeMatch(hit),
        });
      };
      sample("dialog-top", dialogBox.x + dialogBox.width / 2, dialogBox.y + 1);
      sample(
        "dialog-center",
        dialogBox.x + dialogBox.width / 2,
        dialogBox.y + dialogBox.height / 2,
      );
      sample(
        "dialog-bottom",
        dialogBox.x + dialogBox.width / 2,
        dialogBox.y + dialogBox.height - 1,
      );
      sample("heading", headingBox.x + headingBox.width / 2, headingBox.y + headingBox.height / 2);
      sample("close", closeBox.x + closeBox.width / 2, closeBox.y + closeBox.height / 2);
      for (const [index, box] of cardBoxes.entries()) {
        sample(`card-${index + 1}`, box.x + box.width / 2, box.y + box.height / 2);
      }

      // Every visible chrome element (header, menu, rail, icons, toasts, score
      // markers 0-8) must be covered by the modal at its overlapping points.
      const chromeAbove: string[] = [];
      for (const el of chrome) {
        const box = boxOf(el);
        const overlap = !(
          box.x + box.width <= dialogBox.x ||
          box.x >= dialogBox.x + dialogBox.width ||
          box.y + box.height <= dialogBox.y ||
          box.y >= dialogBox.y + dialogBox.height
        );
        const points: Array<[number, number]> = [[box.x + box.width / 2, box.y + box.height / 2]];
        if (overlap) {
          const left = Math.max(box.x, dialogBox.x);
          const right = Math.min(box.x + box.width, dialogBox.x + dialogBox.width);
          const top = Math.max(box.y, dialogBox.y);
          const bottom = Math.min(box.y + box.height, dialogBox.y + dialogBox.height);
          points.push(
            [(left + right) / 2, (top + bottom) / 2],
            [left + 1, (top + bottom) / 2],
            [right - 1, (top + bottom) / 2],
            [(left + right) / 2, top + 1],
            [(left + right) / 2, bottom - 1],
          );
        }
        for (const [x, y] of points) {
          if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit === null) continue;
          const covered = hit === dialog || dialog.contains(hit) || hit === backdrop;
          if (!covered && chromeMatch(hit) !== null) {
            chromeAbove.push(
              `${labelOf(el)} at (${Math.round(x)},${Math.round(y)}) hit ${labelOf(hit)}`,
            );
            break;
          }
        }
      }

      // Background: every control outside the dialog must be inert/aria-hidden
      // or covered by the overlay at its centre.
      const interactiveSelector =
        "button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1']), [role='button']";
      let backgroundInteractive = 0;
      const backgroundReachable: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(interactiveSelector)) {
        if (dialog.contains(el) || el === dialog) continue;
        if (!visible(el)) continue;
        backgroundInteractive += 1;
        const inert = el.closest("[inert]") !== null || el.closest('[aria-hidden="true"]') !== null;
        if (inert) continue;
        const box = boxOf(el);
        const hit = document.elementFromPoint(
          Math.max(0, Math.min(viewport.width - 1, box.x + box.width / 2)),
          Math.max(0, Math.min(viewport.height - 1, box.y + box.height / 2)),
        );
        const covered =
          hit !== null && (hit === dialog || dialog.contains(hit) || hit === backdrop);
        if (!covered) backgroundReachable.push(labelOf(el));
      }
      const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
      const root = main?.closest<HTMLElement>("[inert], [aria-hidden='true']") ?? null;
      const chromeInert = chrome
        .filter(
          (el) => el.closest("[inert]") === null && el.closest('[aria-hidden="true"]') === null,
        )
        .map(labelOf);

      const active = document.activeElement;
      const dialogStyle = getComputedStyle(dialog);
      const titleStyle = getComputedStyle(heading);
      const closeStyle = getComputedStyle(close);
      const ownerEl = dialog.querySelector<HTMLElement>("p")!;
      const closeClipped =
        close.scrollWidth > close.clientWidth + 1 || close.scrollHeight > close.clientHeight + 1;
      const headingClipped =
        heading.scrollWidth > heading.clientWidth + 1 ||
        heading.scrollHeight > heading.clientHeight + 1;

      return {
        viewport,
        dialog: dialogBox,
        heading: headingBox,
        close: closeBox,
        cards: cardBoxes,
        cardLabels: cards.map((card) => card.getAttribute("aria-label") ?? ""),
        dialogClientWidth: dialog.clientWidth,
        dialogScrollWidth: dialog.scrollWidth,
        dialogClientHeight: dialog.clientHeight,
        dialogScrollHeight: dialog.scrollHeight,
        bodyClientWidth: body.clientWidth,
        bodyScrollWidth: body.scrollWidth,
        bodyScrollHeight: body.scrollHeight,
        bodyClientHeight: body.clientHeight,
        bodyOverflowY: getComputedStyle(body).overflowY,
        backdropZ: getComputedStyle(backdrop).zIndex,
        backdropParentIsBody: backdrop.parentElement === document.body,
        chromeAbove,
        hits,
        headingHitOwn:
          document.elementFromPoint(
            headingBox.x + headingBox.width / 2,
            headingBox.y + headingBox.height / 2,
          ) === heading,
        closeHitOwn:
          document.elementFromPoint(
            closeBox.x + closeBox.width / 2,
            closeBox.y + closeBox.height / 2,
          ) === close ||
          close.contains(
            document.elementFromPoint(
              closeBox.x + closeBox.width / 2,
              closeBox.y + closeBox.height / 2,
            ),
          ),
        cardsHitOwn: cards.map((card, index) => {
          const box = cardBoxes[index]!;
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return hit !== null && (hit === card || card.contains(hit));
        }),
        activeInsideDialog: active !== null && (active === dialog || dialog.contains(active)),
        activeLabel: active === null ? "none" : labelOf(active),
        backgroundInert: root !== null && root.hasAttribute("inert"),
        backgroundAriaHidden: root !== null && root.getAttribute("aria-hidden") === "true",
        backgroundInteractive,
        backgroundReachable,
        chromeInert,
        documentScroll: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
        },
        colors: {
          dialogBg: dialogStyle.backgroundColor,
          title: titleStyle.color,
          close: closeStyle.color,
          owner: getComputedStyle(ownerEl).color,
        },
        contrast: {
          title: contrast(titleStyle.color, dialogStyle.backgroundColor),
          close: contrast(closeStyle.color, dialogStyle.backgroundColor),
          owner: contrast(getComputedStyle(ownerEl).color, dialogStyle.backgroundColor),
        },
        closeTarget: { width: closeBox.width, height: closeBox.height },
        titleText: norm(heading.textContent),
        cardCount: cards.length,
        role: dialog.getAttribute("role"),
        ariaModal: dialog.getAttribute("aria-modal"),
        labelledBy: dialog.getAttribute("aria-labelledby"),
        closeClipped,
        headingClipped,
      };
    },
    { viewer: VIEWER, chromeSelectors: [...CHROME_SELECTORS] },
  );
}

const insideViewport = (box: Box, viewport: { width: number; height: number }) =>
  box.x >= -0.5 &&
  box.y >= -0.5 &&
  box.x + box.width <= viewport.width + 0.5 &&
  box.y + box.height <= viewport.height + 0.5;

const insideBox = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

test("real match: Trash with 5 cards is a topmost modal above all board chrome on every viewport and theme", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const viewports =
    testInfo.project.name === "mobile"
      ? [
          { width: 390, height: 844, name: "390x844" },
          { width: 360, height: 740, name: "360x740" },
          { width: 844, height: 390, name: "844x390" },
        ]
      : [{ width: 1440, height: 900, name: "1440x900" }];

  await page.setViewportSize({ width: 1440, height: 900 });
  await reachTrashWithFiveCards(page);
  const trigger = page.locator(TRASH_TRIGGER);
  await expect(trigger).toHaveAttribute("aria-label", /5 cards/);
  const dialog = page.getByTestId("pile-viewer");

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await setTheme(page, theme);
      const label = `${viewport.name} ${theme}`;
      await expect(trigger).toBeVisible();
      await expect(dialog).toHaveCount(0);
      await testInfo.attach(`trash-before-${viewport.name}-${theme}.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });

      await trigger.click();
      await expect(dialog).toBeVisible();
      const probe = await probeTrash(page);

      // Portal, top layer and ARIA dialog.
      expect(probe.backdropParentIsBody, `${label}: portal to body`).toBe(true);
      expect(Number(probe.backdropZ), `${label}: top-layer z-index`).toBeGreaterThanOrEqual(85);
      expect(probe.role, `${label}: role dialog`).toBe("dialog");
      expect(probe.ariaModal, `${label}: aria-modal`).toBe("true");
      expect(probe.labelledBy, `${label}: labelledby`).toBeTruthy();
      expect(probe.titleText, `${label}: heading`).toBe("Trash · 5 cards");
      expect(probe.cardCount, `${label}: five real cards`).toBe(5);

      // Everything fits the viewport and the dialog without page scroll or clipping.
      expect(insideViewport(probe.dialog, probe.viewport), `${label}: dialog in viewport`).toBe(
        true,
      );
      expect(insideBox(probe.heading, probe.dialog), `${label}: heading in dialog`).toBe(true);
      expect(insideViewport(probe.close, probe.viewport), `${label}: close in viewport`).toBe(true);
      expect(insideBox(probe.close, probe.dialog), `${label}: close in dialog`).toBe(true);
      for (const [index, box] of probe.cards.entries()) {
        expect(insideBox(box, probe.dialog), `${label}: card ${index + 1} in dialog`).toBe(true);
        const visibleInBody =
          box.y >= probe.dialog.y - 0.5 &&
          box.y + box.height <= probe.dialog.y + probe.dialog.height + 0.5;
        if (!visibleInBody) {
          expect(probe.bodyScrollHeight, `${label}: card ${index + 1} scrollable`).toBeGreaterThan(
            probe.bodyClientHeight,
          );
          expect(["auto", "scroll"], `${label}: body scrolls`).toContain(probe.bodyOverflowY);
        }
      }
      expect(probe.closeClipped, `${label}: close text not clipped`).toBe(false);
      expect(probe.headingClipped, `${label}: heading not clipped`).toBe(false);
      expect(probe.dialogScrollWidth, `${label}: dialog horizontal overflow`).toBeLessThanOrEqual(
        probe.dialogClientWidth + 1,
      );
      expect(probe.bodyScrollWidth, `${label}: body horizontal overflow`).toBeLessThanOrEqual(
        probe.bodyClientWidth + 1,
      );
      const scroll = probe.documentScroll;
      expect(scroll.width, `${label}: document horizontal overflow`).toBeLessThanOrEqual(
        scroll.innerWidth + 1,
      );
      expect(scroll.height, `${label}: document vertical overflow`).toBeLessThanOrEqual(
        scroll.innerHeight + 1,
      );
      expect(scroll.scrollX, `${label}: scrollX`).toBe(0);
      expect(scroll.scrollY, `${label}: scrollY`).toBe(0);

      // Nothing from the header, menu, rail, icons, toasts or score markers 0-8
      // is above the Trash viewer or intercepts its title, close or cards.
      expect(probe.chromeAbove, `${label}: chrome above Trash`).toEqual([]);
      expect(
        probe.hits.every((hit) => hit.insideDialog),
        `${label}: hits inside dialog`,
      ).toBe(true);
      expect(
        probe.hits.every((hit) => hit.hitChrome === null),
        `${label}: no chrome hits: ${JSON.stringify(probe.hits.filter((hit) => hit.hitChrome !== null))}`,
      ).toBe(true);
      expect(probe.headingHitOwn, `${label}: title hit-test`).toBe(true);
      expect(probe.closeHitOwn, `${label}: close hit-test`).toBe(true);
      expect(probe.cardsHitOwn, `${label}: cards hit-test`).toEqual([true, true, true, true, true]);

      // Targets are at least 44px, with AA contrast.
      expect(probe.closeTarget.width, `${label}: close width`).toBeGreaterThanOrEqual(44);
      expect(probe.closeTarget.height, `${label}: close height`).toBeGreaterThanOrEqual(44);
      for (const [index, box] of probe.cards.entries()) {
        expect(box.width, `${label}: card ${index + 1} width`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${label}: card ${index + 1} height`).toBeGreaterThanOrEqual(44);
      }
      expect(probe.contrast.title, `${label}: title contrast`).toBeGreaterThanOrEqual(4.5);
      expect(probe.contrast.close, `${label}: close contrast`).toBeGreaterThanOrEqual(4.5);
      expect(probe.contrast.owner, `${label}: owner contrast`).toBeGreaterThanOrEqual(4.5);

      // Background is inert/aria-hidden, focus starts inside and stays trapped.
      expect(probe.backgroundInert, `${label}: board inert`).toBe(true);
      expect(probe.backgroundAriaHidden, `${label}: board aria-hidden`).toBe(true);
      expect(probe.chromeInert, `${label}: chrome inert/aria-hidden`).toEqual([]);
      expect(
        probe.backgroundInteractive,
        `${label}: background controls inspected`,
      ).toBeGreaterThan(0);
      expect(probe.backgroundReachable, `${label}: background reachable`).toEqual([]);
      expect(probe.activeInsideDialog, `${label}: initial focus inside`).toBe(true);
      for (let step = 0; step < 4; step += 1) {
        await page.keyboard.press("Tab");
        const inside = await dialog.evaluate(
          (el) => el.contains(document.activeElement) || el === document.activeElement,
        );
        expect(inside, `${label}: focus trap after Tab ${step + 1}`).toBe(true);
      }

      await testInfo.attach(`trash-after-${viewport.name}-${theme}.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });

      // Clicking the title keeps the viewer open; the Close button closes it.
      await page.mouse.click(
        probe.heading.x + probe.heading.width / 2,
        probe.heading.y + probe.heading.height / 2,
      );
      await expect(dialog, `${label}: title click keeps Trash open`).toBeVisible();

      if (theme === "dark" && viewport.name === viewports[0]!.name) {
        // A Trash card opens the nested large preview above the viewer; Escape
        // closes only the preview and returns to the Trash viewer.
        await dialog
          .getByRole("button", { name: /^View / })
          .first()
          .click();
        const preview = page.getByTestId("card-preview-backdrop");
        await expect(preview).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(preview).toHaveCount(0);
        await expect(dialog).toBeVisible();
      }

      await dialog.getByRole("button", { name: "Close Trash" }).click();
      await expect(dialog, `${label}: closed by Close Trash`).toHaveCount(0);

      // Board, chrome and focus are restored.
      const restored = await page.evaluate(
        ({ table, triggerSelector }) => {
          const main = document.querySelector<HTMLElement>(table)!;
          const pile = document.querySelector<HTMLElement>(triggerSelector)!;
          const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
          const headerBox = header.getBoundingClientRect();
          const pileBox = pile.getBoundingClientRect();
          const headerHit = document.elementFromPoint(
            headerBox.x + headerBox.width / 2,
            headerBox.y + headerBox.height / 2,
          );
          const pileHit = document.elementFromPoint(
            pileBox.x + pileBox.width / 2,
            pileBox.y + pileBox.height / 2,
          );
          return {
            mainInert: main.closest("[inert]") !== null,
            mainAriaHidden: main.closest('[aria-hidden="true"]') !== null,
            pileInert: pile.closest("[inert]") !== null,
            headerHit: headerHit !== null && (headerHit === header || header.contains(headerHit)),
            pileHit: pileHit !== null && (pileHit === pile || pile.contains(pileHit)),
          };
        },
        { table: TABLE, triggerSelector: TRASH_TRIGGER },
      );
      expect(restored.mainInert, `${label}: board inert removed`).toBe(false);
      expect(restored.mainAriaHidden, `${label}: board aria-hidden removed`).toBe(false);
      expect(restored.pileInert, `${label}: pile inert removed`).toBe(false);
      expect(restored.headerHit, `${label}: header clickable again`).toBe(true);
      expect(restored.pileHit, `${label}: pile clickable again`).toBe(true);
      await expect(trigger, `${label}: focus returned to Trash pile`).toBeFocused();

      // Also prove Escape closes and returns focus.
      await trigger.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});
