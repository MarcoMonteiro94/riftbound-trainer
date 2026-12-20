import { expect, test, type Page } from "@playwright/test";

// #473: hand fan of 11 cards without scrolling, hover rise + large preview,
// contextual auto-pay and chain target, target mode toast/outline/curved arrow.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const overlap = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function noPageScroll(page: Page) {
  const metrics = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: window.innerHeight,
    iw: window.innerWidth,
  }));
  expect(metrics.sh, "vertical page scroll").toBeLessThanOrEqual(metrics.ih);
  expect(metrics.sw, "horizontal page scroll").toBeLessThanOrEqual(metrics.iw);
}

test("hand fan: 11 cards arc, overlap near 45% and never scroll in the 5 reference viewports", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  test.setTimeout(120_000);
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=large-hand");
    await expect(page.locator(TABLE)).toBeVisible();
    const hand = page.locator('[data-area="hand"]');
    const cards = hand.locator("ul > li");
    await expect(cards).toHaveCount(11);
    await noPageScroll(page);
    const metrics = await page.evaluate(() => {
      const hand = document.querySelector<HTMLElement>('[data-area="hand"]')!;
      const list = hand.querySelector<HTMLElement>("ul")!;
      const slots = [...list.children].map((el) => {
        const box = el.getBoundingClientRect();
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          bottom: box.bottom,
          angle: Number(el.getAttribute("data-fan-angle")),
          transform: getComputedStyle(el).transform,
        };
      });
      return {
        listScroll: list.scrollWidth,
        listWidth: list.clientWidth,
        slots,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    const label = `${viewport.width}x${viewport.height}`;
    expect(metrics.listScroll, `${label}: hand scrolls`).toBeLessThanOrEqual(metrics.listWidth + 1);
    const first = metrics.slots[0]!;
    const last = metrics.slots.at(-1)!;
    expect(first.angle, `${label}: left edge rotated`).toBeLessThan(0);
    expect(last.angle, `${label}: right edge rotated`).toBeGreaterThan(0);
    expect(first.transform, `${label}: fan transform applied`).not.toBe("none");
    expect(first.x, `${label}: first card in viewport`).toBeGreaterThanOrEqual(-1);
    expect(last.x + last.width, `${label}: last card in viewport`).toBeLessThanOrEqual(
      metrics.viewport.width + 1,
    );
    const step = metrics.slots[1]!.x - metrics.slots[0]!.x;
    const ratio = step / first.width;
    expect(ratio, `${label}: 11-card step near 45%`).toBeGreaterThanOrEqual(0.38);
    expect(ratio, `${label}: 11-card step near 45%`).toBeLessThanOrEqual(0.6);
    if (viewport.height <= 500 && viewport.width >= 640) {
      // Landscape phone: a compact fan, ~40% of the width (#473 review P2-4).
      const span = last.x + last.width - first.x;
      expect(span / viewport.width, `${label}: compact landscape fan`).toBeLessThanOrEqual(0.45);
    }
    const centerCard = metrics.slots[5]!;
    // #699: the desktop hand no longer bleeds; every viewport keeps it on screen.
    expect(centerCard.bottom, `${label}: hand stays on screen`).toBeLessThanOrEqual(
      viewport.height + 1,
    );
  }
});

test("table preview centers over the field", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover placement is desktop");
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const field = (await page.locator('[data-area="field"]').boundingBox())!;
  const unit = page.locator('[data-area="battlefield"] [class*="bfUnits"] [role="img"]').first();
  await unit.hover();
  const preview = page.getByTestId("card-preview");
  await expect(preview).toBeVisible();
  const box = (await preview.boundingBox())!;
  const centerX = box.x + box.width / 2;
  expect(Math.abs(centerX - (field.x + field.width / 2))).toBeLessThan(30);
  await page.mouse.move(2, 2);
});

test("desktop: hand cards rise 12px on hover, open the preview by the hand and show auto pay", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "hover and auto-pay chip are desktop");
  await page.goto("/practice?scenario=large-hand");
  await expect(page.locator(TABLE)).toBeVisible();
  const hand = page.locator('[data-area="hand"]');
  const center = hand.locator("ul > li").last().locator('[role="img"]');
  const before = (await center.boundingBox())!;
  // Move onto the upper part of the card without Playwright scrolling the board
  // container.
  await page.mouse.move(before.x + before.width / 2, before.y + 24);
  await page.waitForTimeout(400);
  const after = (await center.boundingBox())!;
  expect(after.y, "card rises 12px").toBeGreaterThanOrEqual(before.y - 14);
  expect(after.y, "card rises 12px").toBeLessThanOrEqual(before.y - 10);
  const preview = page.getByTestId("card-preview");
  await expect(preview).toBeVisible();
  const box = (await preview.boundingBox())!;
  const field = (await page.locator('[data-area="field"]').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(240);
  expect(box.width).toBeLessThanOrEqual(320);
  expect(box.x, "hand preview sits by the right of the field").toBeGreaterThan(
    field.x + field.width * 0.5,
  );
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
});

test("desktop: auto pay chip plays a card with a single legal location", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "auto-pay chip is checked in the desktop layout");
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.locator(TABLE)).toBeVisible();
  const playable = page.getByRole("button", { name: /^Select a-unit-2/ }).first();
  await playable.hover();
  const chip = page.getByRole("button", { name: "Auto pay for a-unit-2" });
  await expect(chip).toHaveCSS("opacity", "1");
  await chip.click();
  const base = page.getByRole("region", { name: "Your Base" });
  await expect(base.getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(page.getByRole("region", { name: /: Runes$/ }).last()).toContainText(
    "1 ready · 2 exhausted",
  );
});

test("target mode: toast with Cancel, cyan legal targets, then a chosen target keeps the curved arrow on the chain", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const hand = page.locator('[data-area="hand"]');
  const playIncinerate = async () => {
    await page.getByRole("button", { name: /^Select Incinerate/ }).click();
    await page.getByRole("button", { name: "Confirm play" }).click();
  };
  await playIncinerate();
  const toast = page.getByTestId("target-toast");
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("Choose target from Incinerate");
  await expect(toast.getByRole("button", { name: "Cancel" })).toBeVisible();
  const eligible = page.locator('[data-pick="eligible"]');
  await expect(eligible).toHaveCount(2);
  for (const index of [0, 1]) {
    await expect(eligible.nth(index)).toHaveAttribute("data-target", "target");
    const outline = await eligible.nth(index).evaluate((el) => getComputedStyle(el).outlineColor);
    expect(outline).not.toBe("rgb(214, 164, 70)");
  }
  const illegal = page.locator('[data-card-id][data-target="illegal"]').first();
  await expect(illegal).toHaveCSS("opacity", "0.45");

  // Cancel rolls the play back: the card stays in hand and nothing is on the chain.
  await toast.getByRole("button", { name: "Cancel" }).click();
  await expect(toast).toHaveCount(0);
  await expect(hand.getByRole("img", { name: /Incinerate/ })).toHaveCount(1);
  // On phones the empty chain is hidden, so read it with hidden elements included.
  await expect(
    page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
  ).toContainText("Nothing on the chain.");

  // Play again: one tap on a legal target confirms it (#579), no Confirm.
  await playIncinerate();
  await expect(page.locator('[data-pick="eligible"]')).toHaveCount(2);
  await page.locator('[data-pick="eligible"]').first().click();
  await expect(page.locator('[data-testid="target-toast"]')).toHaveCount(0);
  await expect(page.locator("[data-pick]")).toHaveCount(0);
  const chain = page.getByRole("region", { name: "Chain", exact: true });
  await expect(chain).toContainText("Incinerate");
  const arrow = page.getByTestId("target-arrow");
  await expect(arrow).toBeVisible();
  const arrowBox = (await arrow.boundingBox())!;
  expect(arrowBox.width).toBeGreaterThan(100);
  expect(arrowBox.height).toBeGreaterThan(50);
  // On phones the arrow starts at the floating chain card; the toggle lives in the item list.
  if (isMobile) await page.getByRole("button", { name: "Show chain" }).click();
  const toggle = page.getByRole("button", { name: /Show target arrow for Incinerate/ });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(arrow).toHaveCount(0);
  await toggle.click();
  await expect(arrow).toBeVisible();
});

// #579: a play's single target is one tap in every viewport. While it is being
// chosen no sheet covers the hand (the toast asks and cancels); the tap puts the
// play on the chain with its arrow, and the page never scrolls.
for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`${size.width}x${size.height}: one tap on the single target confirms it, no sheet over the hand`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto("/practice?scenario=incinerate");
    await expect(page.locator(TABLE)).toBeVisible();
    await page.getByRole("button", { name: /^Select Incinerate/ }).click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    await expect(page.getByTestId("target-toast")).toBeVisible();
    await expect(page.locator('[data-pick="eligible"]')).toHaveCount(2);
    // Nothing asks for a second Confirm, and nothing sits over the hand.
    await expect(page.getByRole("button", { name: "Confirm", exact: true })).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const hand = (await page.locator('[data-area="hand"]').boundingBox())!;
    const decision = await page.getByTestId("decision").boundingBox();
    if (decision !== null && decision.height > 0) {
      const overlaps =
        decision.y < hand.y + hand.height &&
        decision.y + decision.height > hand.y &&
        decision.x < hand.x + hand.width &&
        decision.x + decision.width > hand.x;
      expect(overlaps, "decision over the hand").toBe(false);
    }
    await noPageScroll(page);

    await page.locator('[data-pick="eligible"]').first().click();
    await expect(page.getByTestId("target-toast")).toHaveCount(0);
    await expect(page.getByTestId("target-arrow")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
    ).toContainText("Incinerate");
    await noPageScroll(page);
  });
}

test("1280x720: the battlefields never overlap either player's band", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "short laptop viewport");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  // The desktop board is first laid out unscaled and only then fitted to the free space
  // (use-board-canvas sets data-canvas): measure the settled layout, not the first frame.
  await expect(page.locator("[data-canvas]")).toHaveAttribute("data-canvas", "true");
  await page.evaluate(() => document.fonts.ready);
  await noPageScroll(page);
  const boxes = await page.evaluate(() => {
    const rect = (selector: string) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    };
    return {
      opponent: rect('[data-area="opponent"]'),
      battlefields: rect('[data-area="battlefields"]'),
      you: rect('[data-area="you"]'),
    };
  });
  expect(boxes.opponent.bottom).toBeLessThanOrEqual(boxes.battlefields.top + 1);
  expect(boxes.battlefields.bottom).toBeLessThanOrEqual(boxes.you.top + 1);
});

test("target mode keeps the board still: entering it moves neither the battlefields nor the hand", async ({
  page,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const positions = () =>
    page.evaluate(() => ({
      battlefields: document.querySelector('[data-area="battlefields"]')!.getBoundingClientRect()
        .top,
      hand: document
        .querySelector('[data-area="you"] [data-area="hand"] ul')!
        .getBoundingClientRect().top,
    }));
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  const before = await positions();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(page.getByTestId("target-toast")).toBeVisible();
  const after = await positions();
  expect(Math.abs(after.battlefields - before.battlefields)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.hand - before.hand)).toBeLessThanOrEqual(1);
});

test("the target arrow bends above the hand instead of crossing it", async ({ page }) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  // One tap on the single target confirms it (#579).
  await page.locator('[data-pick="eligible"]').first().click();
  const arrow = page.getByTestId("target-arrow");
  await expect(arrow).toBeVisible();
  const geometry = await page.evaluate(() => {
    const path = document.querySelector<SVGPathElement>(
      '[data-testid="target-arrow"] g[data-target-id] path',
    )!;
    const length = path.getTotalLength();
    let lowest = -Infinity;
    for (let i = 0; i <= 40; i++)
      lowest = Math.max(lowest, path.getPointAtLength((length * i) / 40).y);
    const hand = document.querySelector('[data-area="you"] [data-area="hand"] ul')!;
    return { lowest, handTop: hand.getBoundingClientRect().top };
  });
  expect(geometry.lowest).toBeLessThanOrEqual(geometry.handTop);
});

const touchTap = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const el = document.querySelector<HTMLElement>(selector)!;
    const box = el.getBoundingClientRect();
    const init = {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      isPrimary: true,
      pointerId: 7,
      clientX: box.x + box.width / 2,
      clientY: box.y + box.height / 2,
    };
    el.dispatchEvent(new PointerEvent("pointerdown", init));
    el.dispatchEvent(new PointerEvent("pointerup", init));
    el.click();
  }, selector);

test("phone: a tap on an inert board card peeks clear of it, the next tap closes it", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "tap peek is the touch preview");
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const target = 'div[data-card-id][aria-label^="Garen - Might of Demacia"]';
  await touchTap(page, target);
  const preview = page.getByTestId("card-preview");
  await expect(preview).toHaveAttribute("data-mode", "peek");
  const peek = (await preview.boundingBox())!;
  const tapped = (await page.locator(target).first().boundingBox())!;
  expect(overlap(peek, tapped), "peek covers the tapped card").toBe(false);
  await noPageScroll(page);
  await touchTap(page, '[data-testid="table"]');
  await expect(preview).toHaveCount(0);
});

test("phone: tapping the board while choosing a target leaves no preview over the toast", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone target mode");
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  const toast = page.getByTestId("target-toast");
  await expect(toast).toBeVisible();
  // A tap on a legal target now chooses it (#579): tap an illegal card instead.
  const target = 'div[data-card-id][data-target="illegal"][aria-label^="Garen - Commander"]';
  await touchTap(page, target);
  await expect(page.getByTestId("card-preview")).toHaveCount(0);
  await expect(toast).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm", exact: true });
  if (await confirm.isVisible()) {
    const box = (await confirm.boundingBox())!;
    const top = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim() ?? "",
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(top).toBe("Confirm");
  }
  await noPageScroll(page);
});

const CYAN = "rgb(135, 231, 255)";

/** Area of the intersection of two rects. */
function overlapArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return Math.max(0, w) * Math.max(0, h);
}

test("exhausted cards reserve their turned width and their ring turns with them", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=decision-choose-objects");
  await expect(page.locator(TABLE)).toBeVisible();
  // P1-1: no two cards of the base row intersect, the exhausted one included.
  const base = page.getByRole("region", { name: "Your Base" });
  const cards = base.locator("li [data-card-id]");
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  await expect(base.locator("li [data-exhausted]")).toHaveCount(1);
  const boxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  for (let i = 0; i + 1 < boxes.length; i++) {
    // Sub-pixel rounding of the turned card only.
    expect(
      overlapArea(boxes[i]!, boxes[i + 1]!),
      `base cards ${i} and ${i + 1}`,
    ).toBeLessThanOrEqual(1);
  }
  // P1-2: the ring of an exhausted candidate is drawn on the turned card, so it
  // wraps the visual rect; the upright button draws none. P2-3: it is cyan.
  const exhausted = page.locator("button[data-pick] > [data-exhausted]");
  expect(await exhausted.count()).toBeGreaterThanOrEqual(3);
  for (const card of await exhausted.all()) {
    const ring = await card.evaluate((el) => {
      const own = getComputedStyle(el);
      const host = getComputedStyle(el.parentElement!);
      const r = el.getBoundingClientRect();
      return {
        style: own.outlineStyle,
        color: own.outlineColor,
        hostStyle: host.outlineStyle,
        wide: r.width > r.height,
      };
    });
    expect(ring).toEqual({ style: "solid", color: CYAN, hostStyle: "none", wide: true });
  }
  // Chosen: gold, still on the turned card.
  const baseExhausted = base.locator("button[data-pick]:has(> [data-exhausted])");
  await baseExhausted.click();
  await expect(baseExhausted).toHaveAttribute("data-pick", "chosen");
  const chosen = await baseExhausted.evaluate((el) => {
    const own = getComputedStyle(el.firstElementChild!);
    return {
      color: own.outlineColor,
      shadow: own.boxShadow,
      host: getComputedStyle(el).outlineStyle,
    };
  });
  expect(chosen.color).not.toBe(CYAN);
  expect(chosen.shadow).not.toBe("none");
  expect(chosen.host).toBe("none");
  // An upright candidate is cyan too: one colour for "can be chosen".
  const upright = page.locator("button[data-pick='eligible']:not(:has(> [data-exhausted]))");
  if ((await upright.count()) > 0) {
    await expect(upright.first()).toHaveCSS("outline-color", CYAN);
  }
});

test("after paying, an exhausted rune stays under its neighbours instead of covering them", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  // One tap on the single target confirms it (#579).
  await page.locator('[data-pick="eligible"]').first().click();
  await expect(page.getByTestId("target-toast")).toHaveCount(0);
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  await expect(runes.locator("li[data-exhausted]").first()).toBeVisible();
  // Measure the settled turn, not a frame of the rotate transition.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished),
    ),
  );
  const report = await runes.locator("ul").evaluate((ul) => {
    const slots = [...ul.children] as HTMLElement[];
    const visual = (li: HTMLElement) =>
      li.querySelector<HTMLElement>('[role="img"]')!.getBoundingClientRect();
    const row = ul.getBoundingClientRect();
    const out: { i: number; covered: boolean; reach: number }[] = [];
    slots.forEach((li, i) => {
      if (!li.hasAttribute("data-exhausted")) return;
      const v = visual(li);
      // The turned rune stays inside its row: it never reaches the Rune Deck.
      const reach = Math.max(row.left - v.left, v.right - row.right);
      out.push({ i, covered: false, reach });
      for (const j of [i - 1, i + 1]) {
        const other = slots[j];
        if (!other || other.hasAttribute("data-exhausted")) continue;
        const o = visual(other);
        const left = Math.max(v.left, o.left);
        const right = Math.min(v.right, o.right);
        const top = Math.max(v.top, o.top);
        const bottom = Math.min(v.bottom, o.bottom);
        if (right - left < 2 || bottom - top < 2) continue;
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        out.push({ i, covered: li.contains(hit), reach });
      }
    });
    return out;
  });
  expect(report.length).toBeGreaterThan(0);
  for (const entry of report) {
    expect(entry.covered, `exhausted rune ${entry.i} covers a ready neighbour`).toBe(false);
    expect(entry.reach, `exhausted rune ${entry.i} reaches out of its row`).toBeLessThanOrEqual(1);
  }
});

test("the PLAY chip only shows on the card under the pointer", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=large-hand");
  await expect(page.locator(TABLE)).toBeVisible();
  const badges = page.locator('[data-area="hand"] [data-testid="play-badge"]');
  expect(await badges.count()).toBeGreaterThan(1);
  for (const badge of await badges.all()) await expect(badge).toHaveCSS("opacity", "0");
  const host = badges.first().locator("xpath=..");
  // The fan overlaps: point at the exposed left edge of the first card.
  await host
    .locator("button")
    .first()
    .hover({ position: { x: 12, y: 40 } });
  await expect(badges.first()).toHaveCSS("opacity", "1");
  await expect(badges.nth(1)).toHaveCSS("opacity", "0");
});
