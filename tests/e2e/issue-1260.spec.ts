import { expect, test, type Locator } from "@playwright/test";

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

async function boxOf(locator: Locator, label: string): Promise<Box> {
  await expect(locator, label).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} box`).not.toBeNull();
  return box!;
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
    const header = page.getByTestId("match-header");
    // The counter is the only variable-length control; stress its longest value.
    await page.evaluate(() => {
      const position = document.querySelector<HTMLElement>('[data-testid="history-position"]');
      if (position !== null) position.textContent = "999 / 999";
    });
    await page.waitForTimeout(150);

    const controls = [
      await boxOf(header.getByRole("button", { name: "Undo", exact: true }), `${at} Undo`),
      await boxOf(header.getByRole("button", { name: /^History/ }), `${at} History`),
      await boxOf(header.getByRole("button", { name: "Redo", exact: true }), `${at} Redo`),
      await boxOf(header.getByRole("button", { name: "Help", exact: true }), `${at} Help`),
      await boxOf(header.getByRole("button", { name: "Setup", exact: true }), `${at} Setup`),
      await boxOf(header.getByRole("button", { name: "Concede", exact: true }), `${at} Concede`),
    ];
    for (let i = 0; i < controls.length; i += 1) {
      for (let j = i + 1; j < controls.length; j += 1) {
        expect(
          overlaps(controls[i]!, controls[j]!),
          `${at}: controls ${i} and ${j} do not overlap`,
        ).toBe(false);
      }
    }
    const headerBox = await boxOf(header, `${at} header`);
    const panelBox = await boxOf(page.locator('[data-area="panel"]'), `${at} panel`);
    for (const control of controls) {
      expect(control.x, `${at}: control inside header left`).toBeGreaterThanOrEqual(
        headerBox.x - 1,
      );
      expect(control.x + control.width, `${at}: control inside header right`).toBeLessThanOrEqual(
        headerBox.x + headerBox.width + 1,
      );
      expect(control.y, `${at}: control inside panel`).toBeGreaterThanOrEqual(panelBox.y - 1);
      expect(control.y + control.height).toBeLessThanOrEqual(panelBox.y + panelBox.height + 1);
    }
    const counter = await page.getByTestId("history-position").evaluate((el) => ({
      text: el.textContent,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(counter.text, `${at}: counter text`).toBe("999 / 999");
    expect(counter.scrollWidth, `${at}: counter not clipped`).toBeLessThanOrEqual(
      counter.clientWidth,
    );
    const scroll = await page.evaluate(() => ({
      sh: document.documentElement.scrollHeight,
      sw: document.documentElement.scrollWidth,
      ih: innerHeight,
      iw: innerWidth,
    }));
    expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
    expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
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
          const control = badge.parentElement!;
          const card = control.querySelector<HTMLElement>("[role=img]")!;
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
    await expect(drake.locator("xpath=..").locator("[data-stunned-badge]")).toHaveCount(0);
  }
});
