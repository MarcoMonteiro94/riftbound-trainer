import { expect, test, type Page } from "@playwright/test";
import { endTurn, startMatch, turnNumber } from "../../scripts/play/driver";
import { openSetup } from "./helpers";

// #1041: on /practice the mobile Setup sheet must sit above the board chrome
// (the turn chip and Menu in the header column), with the heading and Close
// setup visible and hit-testable; the board behind it is inert until it closes.
// Real seeded bot match (no injected board state), at turn 2 like the report.

type Rgba = readonly [number, number, number, number];

function parseRgba(value: string): Rgba {
  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (!match) throw new Error(`Unsupported color format: ${value}`);
  const parts = match[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: Rgba, background: Rgba): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface SetupProbe {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly dialog: Box;
  readonly backdrop: Box;
  readonly close: Box;
  readonly heading: Box;
  readonly closeHitSelf: boolean;
  readonly closeHitInDialog: boolean;
  readonly headingHitInDialog: boolean;
  readonly headingHitText: string | null;
  readonly closeTopTag: string | null;
  readonly turnPointInChrome: boolean;
  readonly menuPointInChrome: boolean;
  readonly menuPointTop: string | null;
  readonly headerInert: boolean;
  readonly headerAriaHidden: string | null;
  readonly menuInert: boolean;
  readonly menuKeyboardFocusable: boolean;
  readonly activeIsClose: boolean;
  readonly closeTarget: { readonly width: number; readonly height: number };
  readonly closeClipped: boolean;
  readonly headingClipped: boolean;
  readonly dialogOverflowX: boolean;
  readonly scroll: {
    readonly scrollHeight: number;
    readonly scrollWidth: number;
    readonly innerHeight: number;
    readonly innerWidth: number;
    readonly scrollY: number;
  };
  readonly colors: {
    readonly closeText: string;
    readonly closeBackground: string;
    readonly headingText: string;
    readonly dialogBackground: string;
  };
  readonly role: string | null;
  readonly ariaModal: string | null;
  readonly labelledBy: string | null;
  readonly activeRole: string | null;
  readonly overlayIsTopLevel: boolean;
  readonly sheetScrollable: boolean;
}

async function probeSetup(page: Page): Promise<SetupProbe> {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>("#practice-setup")!;
    const backdrop = dialog.parentElement!;
    const close = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Close setup",
    )!;
    const heading = dialog.querySelector<HTMLElement>("#practice-setup-title")!;
    const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
    const turn = document.querySelector<HTMLElement>('[data-testid="turn-block"]')!;
    const menu = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const rect = (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const pointOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    };
    const closeTop = pointOf(close);
    const headingTop = pointOf(heading);
    const turnTop = pointOf(turn);
    const menuTop = pointOf(menu);
    const dialogBox = rect(dialog);
    const headingBox = rect(heading);
    const closeBox = rect(close);
    const activeBeforeMenuFocus = document.activeElement;
    menu.focus();
    const menuKeyboardFocusable = document.activeElement === menu;
    close.focus();
    const closeStyle = getComputedStyle(close);
    const headingStyle = getComputedStyle(heading);
    const dialogStyle = getComputedStyle(dialog);
    const doc = document.documentElement;
    const scrollable = dialog.querySelector<HTMLElement>("[class*='drawerScroll']");
    const inside = (
      box: { x: number; y: number; width: number; height: number },
      outer: typeof dialogBox,
    ) =>
      box.x >= outer.x - 0.5 &&
      box.y >= outer.y - 0.5 &&
      box.x + box.width <= outer.x + outer.width + 0.5 &&
      box.y + box.height <= outer.y + outer.height + 0.5;
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      dialog: dialogBox,
      backdrop: rect(backdrop),
      close: closeBox,
      heading: headingBox,
      closeHitSelf: closeTop === close || close.contains(closeTop),
      closeHitInDialog: closeTop !== null && dialog.contains(closeTop),
      headingHitInDialog: headingTop !== null && dialog.contains(headingTop),
      headingHitText: headingTop?.textContent?.trim().slice(0, 40) ?? null,
      closeTopTag:
        closeTop === null
          ? null
          : `${closeTop.tagName.toLowerCase()}:${closeTop.textContent?.trim().slice(0, 20) ?? ""}`,
      turnPointInChrome: turnTop !== null && header.contains(turnTop),
      menuPointInChrome: menuTop !== null && header.contains(menuTop),
      menuPointTop:
        menuTop === null
          ? null
          : `${menuTop.tagName.toLowerCase()}:${menuTop.textContent?.trim().slice(0, 20) ?? ""}`,
      headerInert: header.hasAttribute("inert"),
      headerAriaHidden: header.getAttribute("aria-hidden"),
      menuInert: menu.closest("[inert]") !== null,
      menuKeyboardFocusable,
      activeIsClose: activeBeforeMenuFocus === close,
      closeTarget: {
        width: closeBox.width,
        height: closeBox.height,
      },
      closeClipped:
        close.scrollWidth > close.clientWidth + 1 || close.scrollHeight > close.clientHeight + 1,
      headingClipped:
        heading.scrollWidth > heading.clientWidth + 1 ||
        heading.scrollHeight > heading.clientHeight + 1,
      dialogOverflowX: dialog.scrollWidth > dialog.clientWidth + 1,
      scroll: {
        scrollHeight: doc.scrollHeight,
        scrollWidth: doc.scrollWidth,
        innerHeight: window.innerHeight,
        innerWidth: window.innerWidth,
        scrollY: window.scrollY,
      },
      colors: {
        closeText: closeStyle.color,
        closeBackground: closeStyle.backgroundColor,
        headingText: headingStyle.color,
        dialogBackground: dialogStyle.backgroundColor,
      },
      role: dialog.getAttribute("role"),
      ariaModal: dialog.getAttribute("aria-modal"),
      labelledBy: dialog.getAttribute("aria-labelledby"),
      activeRole: document.activeElement?.getAttribute("role") ?? null,
      overlayIsTopLevel: backdrop.parentElement === main,
      sheetScrollable: scrollable !== null,
      insideClose: inside(closeBox, dialogBox),
      insideHeading: inside(headingBox, dialogBox),
    } as unknown as SetupProbe;
  });
}

const overlap = (a: Box, b: Box): boolean =>
  !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

const insideViewport = (box: Box, viewport: { width: number; height: number }): boolean =>
  box.x >= -0.5 &&
  box.y >= -0.5 &&
  box.x + box.width <= viewport.width + 0.5 &&
  box.y + box.height <= viewport.height + 0.5;

for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
]) {
  test(`mobile ${viewport.width}x${viewport.height}: Setup sheet above T2/Menu, hit-test, inert and focus`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
    await endTurn(page);
    expect(await turnNumber(page)).toBeGreaterThanOrEqual(2);

    for (const theme of ["dark", "light"] as const) {
      await page.evaluate((next) => {
        document.documentElement.setAttribute("data-theme", next);
      }, theme);
      await openSetup(page);
      await expect(page.getByRole("dialog", { name: "Setup" })).toBeVisible();
      const probe = await probeSetup(page);

      // (a) Close setup and the heading are inside the viewport, unclipped,
      // with no overlap, and the close button's center hits itself.
      expect(insideViewport(probe.close, probe.viewport), `${theme} close in viewport`).toBe(true);
      expect(insideViewport(probe.heading, probe.viewport), `${theme} heading in viewport`).toBe(
        true,
      );
      expect(insideViewport(probe.dialog, probe.viewport), `${theme} dialog in viewport`).toBe(
        true,
      );
      expect(overlap(probe.close, probe.heading), `${theme} close/heading do not overlap`).toBe(
        false,
      );
      expect(probe.closeHitInDialog, `${theme} close center inside dialog`).toBe(true);
      expect(
        probe.closeHitSelf,
        `${theme} close center hits Close setup, got ${probe.closeTopTag}`,
      ).toBe(true);
      expect(probe.headingHitInDialog, `${theme} heading center inside dialog`).toBe(true);
      expect(probe.closeClipped, `${theme} close text not clipped`).toBe(false);
      expect(probe.headingClipped, `${theme} heading text not clipped`).toBe(false);
      expect(probe.dialogOverflowX, `${theme} dialog no horizontal overflow`).toBe(false);
      expect(probe.closeTarget.width, `${theme} close width >= 44`).toBeGreaterThanOrEqual(44);
      expect(probe.closeTarget.height, `${theme} close height >= 44`).toBeGreaterThanOrEqual(44);
      expect(probe.backdrop.x, `${theme} backdrop covers viewport`).toBe(0);
      expect(probe.backdrop.y, `${theme} backdrop covers viewport`).toBe(0);
      expect(probe.backdrop.width, `${theme} backdrop width`).toBe(probe.viewport.width);
      expect(probe.backdrop.height, `${theme} backdrop height`).toBe(probe.viewport.height);

      // (b) T2/turn chip and Menu are not topmost on the sheet and are inert.
      expect(
        probe.turnPointInChrome,
        `${theme} turn chip point is covered (topmost: ${probe.menuPointTop})`,
      ).toBe(false);
      expect(
        probe.menuPointInChrome,
        `${theme} Menu point is covered (topmost: ${probe.menuPointTop})`,
      ).toBe(false);
      expect(probe.headerInert, `${theme} header inert`).toBe(true);
      expect(probe.headerAriaHidden, `${theme} header aria-hidden`).toBe("true");
      expect(probe.menuInert, `${theme} Menu inside inert chrome`).toBe(true);
      expect(probe.menuKeyboardFocusable, `${theme} Menu cannot take focus`).toBe(false);

      // Dialog semantics and focus on open.
      expect(probe.role).toBe("dialog");
      expect(probe.ariaModal).toBe("true");
      expect(probe.labelledBy).toBe("practice-setup-title");
      expect(probe.overlayIsTopLevel).toBe(true);
      expect(probe.activeIsClose).toBe(true);

      // (d) No page scroll/clipping while open.
      expect(probe.scroll.scrollHeight).toBeLessThanOrEqual(probe.scroll.innerHeight + 1);
      expect(probe.scroll.scrollWidth).toBeLessThanOrEqual(probe.scroll.innerWidth + 1);
      expect(probe.scroll.scrollY).toBe(0);

      // Contrast AA on both themes.
      const closeText = parseRgba(probe.colors.closeText);
      const closeBg = parseRgba(probe.colors.closeBackground);
      const headingText = parseRgba(probe.colors.headingText);
      const dialogBg = parseRgba(probe.colors.dialogBackground);
      expect(contrast(closeText, closeBg), `${theme} Close setup contrast`).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(headingText, dialogBg), `${theme} heading contrast`).toBeGreaterThanOrEqual(
        4.5,
      );

      await testInfo.attach(`setup-1041-${viewport.width}x${viewport.height}-${theme}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });

      // Escape closes and returns the board to normal; Menu answers again.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Setup" })).toHaveCount(0);
      const restored = await page.evaluate(() => {
        const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
        const menu = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]')!;
        const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
        return {
          headerInert: header.hasAttribute("inert"),
          headerAriaHidden: header.getAttribute("aria-hidden"),
          menuInert: menu.closest("[inert]") !== null,
          mainInert: main.hasAttribute("inert"),
          activeTag: document.activeElement?.tagName ?? null,
          activeVisible:
            document.activeElement instanceof HTMLElement &&
            document.activeElement.getClientRects().length > 0,
        };
      });
      expect(restored.headerInert, `${theme} header restored`).toBe(false);
      expect(restored.headerAriaHidden, `${theme} header aria-hidden removed`).toBeNull();
      expect(restored.menuInert, `${theme} Menu restored`).toBe(false);
      expect(restored.mainInert, `${theme} table restored`).toBe(false);
      expect(restored.activeTag, `${theme} focus returned to a control`).toBe("BUTTON");
      expect(restored.activeVisible, `${theme} restored control is visible`).toBe(true);
      await page.getByTestId("match-menu-toggle").click();
      await expect(page.getByTestId("match-menu-toggle")).toHaveAttribute("aria-expanded", "true");
      await page.getByTestId("match-menu-toggle").click();
      await expect(page.getByTestId("match-menu-toggle")).toHaveAttribute("aria-expanded", "false");
    }
  });
}

test("desktop 1440x900: Setup sheet above header chrome, inert, focus and no scroll (dark/light)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await endTurn(page);
  expect(await turnNumber(page)).toBeGreaterThanOrEqual(2);

  for (const theme of ["dark", "light"] as const) {
    await page.evaluate((next) => {
      document.documentElement.setAttribute("data-theme", next);
    }, theme);
    await openSetup(page);
    await expect(page.getByRole("dialog", { name: "Setup" })).toBeVisible();
    const probe = await probeSetup(page);
    expect(insideViewport(probe.close, probe.viewport), `${theme} close in viewport`).toBe(true);
    expect(insideViewport(probe.heading, probe.viewport), `${theme} heading in viewport`).toBe(
      true,
    );
    expect(insideViewport(probe.dialog, probe.viewport), `${theme} dialog in viewport`).toBe(true);
    expect(overlap(probe.close, probe.heading), `${theme} close/heading do not overlap`).toBe(
      false,
    );
    expect(probe.closeHitSelf, `${theme} close center hits itself`).toBe(true);
    expect(probe.headingHitInDialog, `${theme} heading center inside dialog`).toBe(true);
    expect(probe.closeTarget.width).toBeGreaterThanOrEqual(44);
    expect(probe.closeTarget.height).toBeGreaterThanOrEqual(44);
    expect(probe.closeClipped).toBe(false);
    expect(probe.headingClipped).toBe(false);
    expect(probe.dialogOverflowX).toBe(false);
    expect(probe.backdrop.x).toBe(0);
    expect(probe.backdrop.y).toBe(0);
    expect(probe.backdrop.width).toBe(1440);
    expect(probe.backdrop.height).toBe(900);
    // #1294: on desktop Setup covers only the side panel; the table stays visible.
    expect(probe.headerInert).toBe(false);
    expect(probe.headerAriaHidden).toBeNull();
    expect(probe.menuInert).toBe(false);
    expect(probe.role).toBe("dialog");
    expect(probe.ariaModal).toBeNull();
    expect(probe.activeIsClose).toBe(true);
    const boardVisible = await page.evaluate(() => {
      const table = document.querySelector('[data-testid="table"]')!;
      const sheet = document.querySelector("#practice-setup")!;
      const tableBox = table.getBoundingClientRect();
      const sheetBox = sheet.getBoundingClientRect();
      const point = {
        x: tableBox.left + tableBox.width / 2,
        y: tableBox.top + tableBox.height / 2,
      };
      const hit = document.elementFromPoint(point.x, point.y);
      return {
        clearOfSheet: sheetBox.left >= tableBox.right - 1,
        hitInTable: hit !== null && table.contains(hit),
      };
    });
    expect(boardVisible.clearOfSheet, `${theme} Setup clear of the board`).toBe(true);
    expect(boardVisible.hitInTable, `${theme} board stays visible and hit-testable`).toBe(true);
    expect(probe.scroll.scrollHeight).toBeLessThanOrEqual(probe.scroll.innerHeight + 1);
    expect(probe.scroll.scrollWidth).toBeLessThanOrEqual(probe.scroll.innerWidth + 1);
    expect(probe.scroll.scrollY).toBe(0);
    const closeText = parseRgba(probe.colors.closeText);
    const closeBg = parseRgba(probe.colors.closeBackground);
    const headingText = parseRgba(probe.colors.headingText);
    const dialogBg = parseRgba(probe.colors.dialogBackground);
    expect(contrast(closeText, closeBg), `${theme} Close setup contrast`).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrast(headingText, dialogBg), `${theme} heading contrast`).toBeGreaterThanOrEqual(
      4.5,
    );
    await testInfo.attach(`setup-1041-1440x900-${theme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(page.getByRole("dialog", { name: "Setup" })).toHaveCount(0);
    const restored = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
      return {
        headerInert: header.hasAttribute("inert"),
        headerAriaHidden: header.getAttribute("aria-hidden"),
        mainInert: document
          .querySelector<HTMLElement>('[data-testid="match-table"]')!
          .hasAttribute("inert"),
        activeTag: document.activeElement?.tagName ?? null,
      };
    });
    expect(restored.headerInert).toBe(false);
    expect(restored.headerAriaHidden).toBeNull();
    expect(restored.mainInert).toBe(false);
    expect(restored.activeTag, `${theme} focus returned to the opener`).toBe("BUTTON");
    await expect(page.getByTestId("setup-toggle")).toBeVisible();
  }
});
