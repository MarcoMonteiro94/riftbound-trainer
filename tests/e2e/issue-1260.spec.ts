import { expect, test } from "@playwright/test";
import { waitForBoard } from "./helpers";

// #1260: the side panel controls fit up to "999 / 999" at 1440x900 and 1280x720, and
// a stunned unit has a readable, not-color-only indicator on the board.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test('side panel controls fit the widest undo counter "999 / 999" without overlap', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop side panel");
  test.setTimeout(90_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await page.goto("/practice?scenario=occupied-battlefield");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await waitForBoard(page);
    // The counter is the only variable-length control; stress its longest value.
    // Writing and measuring in one synchronous evaluate keeps a React re-render
    // (hydration, tip or canvas measurement) from restoring "0 / 0" mid-check (#1324).
    const measured = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="match-header"]');
      const panel = document.querySelector<HTMLElement>('[data-area="panel"]');
      const position = document.querySelector<HTMLElement>('[data-testid="history-position"]');
      if (header === null) throw new Error("missing match header");
      if (panel === null) throw new Error("missing side panel");
      if (position === null) throw new Error("missing history counter");
      const control = (selector: string, label: string): HTMLElement => {
        const element = header.querySelector<HTMLElement>(selector);
        if (element === null) throw new Error(`missing ${label}`);
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) throw new Error(`${label} is not visible`);
        return element;
      };
      const boxOf = (element: HTMLElement, label: string): Box => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) throw new Error(`${label} has no box`);
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      position.textContent = "999 / 999";
      const controls = [
        boxOf(control('button[aria-label="Undo"]', "Undo"), "Undo"),
        boxOf(control('[data-testid="history-toggle"]', "History"), "History"),
        boxOf(control('button[aria-label="Redo"]', "Redo"), "Redo"),
        boxOf(control('button[aria-label="Help"]', "Help"), "Help"),
        boxOf(control('[data-testid="setup-toggle"]', "Setup"), "Setup"),
        boxOf(control('button[aria-label="Concede"]', "Concede"), "Concede"),
      ];
      const headerBox = boxOf(header, "header");
      const panelBox = boxOf(panel, "panel");
      const counter = {
        text: position.textContent,
        scrollWidth: position.scrollWidth,
        clientWidth: position.clientWidth,
      };
      const scroll = {
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        ih: innerHeight,
        iw: innerWidth,
      };
      return { controls, headerBox, panelBox, counter, scroll };
    });

    for (let i = 0; i < measured.controls.length; i += 1) {
      for (let j = i + 1; j < measured.controls.length; j += 1) {
        expect(
          overlaps(measured.controls[i]!, measured.controls[j]!),
          `${at}: controls ${i} and ${j} do not overlap`,
        ).toBe(false);
      }
    }
    for (const control of measured.controls) {
      expect(control.x, `${at}: control inside header left`).toBeGreaterThanOrEqual(
        measured.headerBox.x - 1,
      );
      expect(control.x + control.width, `${at}: control inside header right`).toBeLessThanOrEqual(
        measured.headerBox.x + measured.headerBox.width + 1,
      );
      expect(control.y, `${at}: control inside panel`).toBeGreaterThanOrEqual(
        measured.panelBox.y - 1,
      );
      expect(control.y + control.height).toBeLessThanOrEqual(
        measured.panelBox.y + measured.panelBox.height + 1,
      );
    }
    expect(measured.counter.text, `${at}: counter text`).toBe("999 / 999");
    expect(measured.counter.scrollWidth, `${at}: counter not clipped`).toBeLessThanOrEqual(
      measured.counter.clientWidth,
    );
    expect(measured.scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(measured.scroll.ih);
    expect(measured.scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(
      measured.scroll.iw,
    );
  }
});

test("a stunned unit shows its Stunned badge clear of name and Might on the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/dev/table?scenario=full-board");
    await expect(page.getByTestId("table")).toBeVisible();
    await page.waitForTimeout(150);
    const info = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const overlaps = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      const badges = [...document.querySelectorAll<HTMLElement>("[data-stunned-badge]")].map(
        (badge) => {
          const card = badge.closest<HTMLElement>("[role=img]")!;
          const cardBox = rect(card)!;
          const badgeBox = rect(badge)!;
          const caption = card.querySelector<HTMLElement>("[data-exhausted-caption]");
          const name =
            card.querySelector<HTMLElement>("[class*=exhaustedName]") ??
            card.querySelector<HTMLElement>("[class*=cardName]");
          const might =
            [...card.querySelectorAll<HTMLElement>("[data-might]")].find(
              (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0,
            ) ?? null;
          return {
            label: card.getAttribute("aria-label"),
            text: badge.textContent,
            icons: badge.querySelectorAll("svg").length,
            pointerEvents: getComputedStyle(badge).pointerEvents,
            scrollWidth: badge.scrollWidth,
            clientWidth: badge.clientWidth,
            box: badgeBox,
            card: cardBox,
            inside:
              badgeBox.x >= cardBox.x - 0.5 &&
              badgeBox.y >= cardBox.y - 0.5 &&
              badgeBox.x + badgeBox.width <= cardBox.x + cardBox.width + 0.5 &&
              badgeBox.y + badgeBox.height <= cardBox.y + cardBox.height + 0.5,
            overlapName: name ? overlaps(badgeBox, rect(name)!) : false,
            overlapMight: might ? overlaps(badgeBox, rect(might)!) : false,
            overlapCaption: caption ? overlaps(badgeBox, rect(caption)!) : false,
          };
        },
      );
      const scroll = {
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        ih: innerHeight,
        iw: innerWidth,
      };
      return { badges, scroll };
    });
    expect(info.badges, `${at}: two stunned units (both players, ready + exhausted)`).toHaveLength(
      2,
    );
    for (const badge of info.badges) {
      expect(badge.label, `${at}: accessible name`).toMatch(/stunned/);
      expect(badge.text, `${at}: badge label`).toBe("Stunned");
      expect(badge.icons, `${at}: not color-only`).toBe(1);
      expect(badge.pointerEvents, `${at}: never blocks the card`).toBe("none");
      expect(badge.scrollWidth, `${at}: badge text not clipped`).toBeLessThanOrEqual(
        badge.clientWidth,
      );
      expect(badge.inside, `${at}: ${badge.label} badge inside its card`).toBe(true);
      expect(badge.overlapName, `${at}: ${badge.label} badge clear of name`).toBe(false);
      expect(badge.overlapMight, `${at}: ${badge.label} badge clear of Might`).toBe(false);
      expect(badge.overlapCaption, `${at}: ${badge.label} badge clear of caption`).toBe(false);
    }
    expect(info.badges.some((badge) => /^Petty Officer, .*ready, stunned/.test(badge.label!))).toBe(
      true,
    );
    expect(
      info.badges.some((badge) => /^Traveling Merchant, .*exhausted, stunned/.test(badge.label!)),
    ).toBe(true);
    expect(info.scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(info.scroll.ih);
    expect(info.scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(info.scroll.iw);

    // A non-stunned card in the same board has no badge.
    const drake = page.getByRole("img", { name: /^Dune Drake/ }).first();
    await expect(drake).toBeVisible();
    await expect(drake.locator("[data-stunned-badge]")).toHaveCount(0);
  }
});
