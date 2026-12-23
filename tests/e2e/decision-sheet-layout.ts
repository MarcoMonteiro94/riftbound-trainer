import { expect, type Page } from "@playwright/test";

// #1050: shared measurements and containment checks for decision sheets (practice).
export const DECISION_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  // #1432: celulares largos deitados continuam no layout de celular.
  { width: 915, height: 412 },
  { width: 932, height: 430 },
  // iPhone Safari with its chrome/safe areas: the shorter usable height that
  // exposed the leaked Auto-assign / Confirm damage footer on the report.
  { width: 390, height: 640 },
] as const;

export const DECISION_THEMES = ["dark", "light"] as const;

export async function setTheme(page: Page, theme: (typeof DECISION_THEMES)[number]): Promise<void> {
  await page.evaluate((next) => document.documentElement.setAttribute("data-theme", next), theme);
  await page.waitForTimeout(30);
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

export interface SheetLayout {
  readonly viewport: { width: number; height: number };
  readonly sheet: Box;
  readonly head: Box;
  readonly panel: Box | null;
  readonly docScroll: boolean;
  readonly overflow: { sheetX: number; panelX: number; listX: number };
  readonly headButtons: readonly (Box & { name: string; hit: boolean; inView: boolean })[];
  readonly buttons: readonly (Box & {
    name: string;
    hit: boolean;
    inSheet: boolean;
    inPanel: boolean;
    inView: boolean;
    inHead: boolean;
  })[];
}

async function readLayout(page: Page, labels: readonly string[]): Promise<SheetLayout> {
  return page.evaluate((wanted) => {
    const round = (n: number) => Math.round(n * 10) / 10;
    const box = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return {
        x: round(r.x),
        y: round(r.y),
        width: round(r.width),
        height: round(r.height),
        right: round(r.right),
        bottom: round(r.bottom),
      };
    };
    const sheet = document.querySelector<HTMLElement>('[data-testid="decision"]');
    if (sheet === null) throw new Error("No decision sheet");
    const head = sheet.querySelector<HTMLElement>(":scope > div");
    const panel = (sheet.children[1] as HTMLElement | undefined) ?? null;
    const list = panel?.querySelector<HTMLElement>("ul, ol") ?? null;
    const inBox = (a: Box, b: Box) =>
      a.x >= b.x - 1 && a.y >= b.y - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
    const viewport = { width: innerWidth, height: innerHeight };
    const vp: Box = {
      x: 0,
      y: 0,
      width: innerWidth,
      height: innerHeight,
      right: innerWidth,
      bottom: innerHeight,
    };
    const hit = (el: Element) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top !== null && (top === el || el.contains(top));
    };
    const measure = (el: Element) => {
      const b = box(el);
      return {
        ...b,
        name: (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim(),
        hit: hit(el),
        inView: inBox(b, vp),
      };
    };
    const sheetBox = box(sheet);
    const headBox = head ? box(head) : sheetBox;
    const panelBox = panel ? box(panel) : null;
    const headButtons = head
      ? [...head.querySelectorAll<HTMLElement>("button, input")]
          .filter((el) => el.getClientRects().length > 0)
          .map(measure)
      : [];
    const buttons = wanted.flatMap((label) => {
      const el = [...sheet.querySelectorAll<HTMLElement>("button")].find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      if (el === undefined) return [];
      const b = box(el);
      return [
        {
          ...b,
          name: label,
          hit: hit(el),
          inSheet: inBox(b, sheetBox),
          inPanel: panelBox !== null && inBox(b, panelBox),
          inView: inBox(b, vp),
          inHead: headBox !== null && b.y < headBox.bottom - 0.5,
        },
      ];
    });
    const doc = document.documentElement;
    return {
      viewport,
      sheet: sheetBox,
      head: headBox,
      panel: panelBox,
      docScroll: doc.scrollWidth > doc.clientWidth + 1 || doc.scrollHeight > doc.clientHeight + 1,
      overflow: {
        sheetX: sheet.scrollWidth - sheet.clientWidth,
        panelX: (panel?.scrollWidth ?? 0) - (panel?.clientWidth ?? 0),
        listX: (list?.scrollWidth ?? 0) - (list?.clientWidth ?? 0),
      },
      headButtons,
      buttons,
    } as SheetLayout;
  }, labels);
}

/** The sheet, its fixed head and every requested action fit inside the modal/card and viewport. */
export async function expectSheetContained(
  page: Page,
  options: { readonly labels: readonly string[]; readonly label: string },
): Promise<SheetLayout> {
  const { labels, label } = options;
  await expect(page.getByTestId("decision")).toBeVisible();
  await page.waitForTimeout(80);
  const layout = await readLayout(page, labels);
  const { sheet, head, panel, viewport } = layout;
  expect(layout.docScroll, `${label}: page scroll`).toBe(false);
  expect(layout.overflow.sheetX, `${label}: sheet horizontal overflow`).toBeLessThanOrEqual(1);
  expect(layout.overflow.panelX, `${label}: panel horizontal overflow`).toBeLessThanOrEqual(1);
  expect(layout.overflow.listX, `${label}: list horizontal overflow`).toBeLessThanOrEqual(1);
  expect(sheet.x, `${label}: sheet left`).toBeGreaterThanOrEqual(-1);
  expect(sheet.y, `${label}: sheet top`).toBeGreaterThanOrEqual(-1);
  expect(sheet.right, `${label}: sheet right`).toBeLessThanOrEqual(viewport.width + 1);
  expect(sheet.bottom, `${label}: sheet bottom`).toBeLessThanOrEqual(viewport.height + 1);
  expect(head.x, `${label}: head left`).toBeGreaterThanOrEqual(sheet.x - 1);
  expect(head.y, `${label}: head top`).toBeGreaterThanOrEqual(sheet.y - 1);
  expect(head.right, `${label}: head right`).toBeLessThanOrEqual(sheet.right + 1);
  expect(head.bottom, `${label}: head bottom`).toBeLessThanOrEqual(sheet.bottom + 1);
  expect(head.y, `${label}: head in viewport`).toBeGreaterThanOrEqual(-1);
  expect(head.bottom, `${label}: head in viewport`).toBeLessThanOrEqual(viewport.height + 1);
  for (const button of layout.headButtons) {
    expect(button.inView, `${label}: top control ${button.name} in viewport`).toBe(true);
    expect(button.hit, `${label}: top control ${button.name} hit`).toBe(true);
    if (button.name !== "") {
      expect(button.width, `${label}: top control ${button.name} width`).toBeGreaterThanOrEqual(
        43.5,
      );
      expect(button.height, `${label}: top control ${button.name} height`).toBeGreaterThanOrEqual(
        43.5,
      );
    }
  }
  for (const labelName of labels) {
    const button = layout.buttons.find((candidate) => candidate.name === labelName);
    expect(button, `${label}: ${labelName} present`).toBeDefined();
    if (button === undefined) continue;
    expect(button.width, `${label}: ${labelName} width`).toBeGreaterThanOrEqual(43.5);
    expect(button.height, `${label}: ${labelName} height`).toBeGreaterThanOrEqual(43.5);
    expect(button.inSheet, `${label}: ${labelName} inside sheet`).toBe(true);
    expect(button.inPanel, `${label}: ${labelName} inside card`).toBe(true);
    expect(button.inView, `${label}: ${labelName} inside viewport`).toBe(true);
    expect(button.hit, `${label}: ${labelName} hit`).toBe(true);
    expect(button.inHead, `${label}: ${labelName} clear of header`).toBe(false);
  }
  if (viewport.width < 900 && viewport.height > 500) {
    // Portrait phone: the decision never sits under the bottom rail/nav.
    expect(sheet.bottom, `${label}: clear of bottom nav`).toBeLessThanOrEqual(viewport.height - 44);
  }
  if (panel !== null) {
    expect(panel.x, `${label}: panel left`).toBeGreaterThanOrEqual(sheet.x - 1);
    expect(panel.right, `${label}: panel right`).toBeLessThanOrEqual(sheet.right + 1);
    expect(panel.bottom, `${label}: panel bottom`).toBeLessThanOrEqual(sheet.bottom + 1);
  }
  return layout;
}

export const mouseCentre = async (page: Page, selector: string): Promise<void> => {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, `${selector} bounding box`).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
};
