import { expect, test, type Page } from "@playwright/test";

// #1309: on a landscape phone (844x390, 740x360) the Decision bar for an
// on-table chooseObjects goes to the edge opposite its targets, or folds to a
// compact bottom row when both sides hold targets. Every legal target on the
// board must receive the touch at its centre; the decision phrase is never cut
// or shrunk by the open list.
const TABLE = '[data-testid="match-table"]';
const DECISION = '[data-testid="decision"]';
const VIEWPORTS = [
  { name: "844x390", width: 844, height: 390 },
  { name: "740x360", width: 740, height: 360 },
  { name: "915x412", width: 915, height: 412 },
  { name: "932x430", width: 932, height: 430 },
] as const;

// #1432: wide landscape phones keep the phone layout and every legal target tappable.
const WIDE_LANDSCAPE = [
  { name: "915x412", width: 915, height: 412 },
  { name: "932x430", width: 932, height: 430 },
  { name: "956x440", width: 956, height: 440 },
] as const;

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

async function targetReport(page: Page) {
  return page.locator("[data-pick-id]").evaluateAll((els) => {
    const rects = els.map((el) => el.getBoundingClientRect());
    return els.map((el, index) => {
      const r = rects[index]!;
      const hitSelf = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return (
          hit !== null && (hit === el || el.contains(hit) || hit.closest("label")?.contains(hit))
        );
      };
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const centerHit = hitSelf(cx, cy);
      const overlapped = rects.some((other, otherIndex) => {
        if (otherIndex === index) return false;
        const w = Math.min(r.right, other.right) - Math.max(r.left, other.left);
        const h = Math.min(r.bottom, other.bottom) - Math.max(r.top, other.top);
        return w > 1 && h > 1;
      });
      const N = 24;
      let hits = 0;
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const x = r.left + ((i + 0.5) / N) * r.width;
          const y = r.top + ((j + 0.5) / N) * r.height;
          if (!hitSelf(x, y)) continue;
          hits += 1;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
      const freeArea = (hits / (N * N)) * r.width * r.height;
      const visibleCenterHit = hits > 0 && hitSelf((minX + maxX) / 2, (minY + maxY) / 2);
      return {
        label: el.getAttribute("aria-label") ?? "",
        width: Math.round(r.width),
        height: Math.round(r.height),
        centerHit,
        overlapped,
        freeArea: Math.round(freeArea),
        visibleCenterHit,
      };
    });
  });
}

async function expectTargetsTouchable(page: Page, label: string): Promise<void> {
  const targets = await targetReport(page);
  expect(targets.length, `${label}: board targets`).toBeGreaterThan(0);
  for (const target of targets) {
    const ok =
      target.centerHit ||
      (target.overlapped && (target.visibleCenterHit || target.freeArea >= 44 * 32));
    expect(
      ok,
      `${label}: ${target.label} receives the touch at its centre (${JSON.stringify(target)})`,
    ).toBe(true);
  }
}

async function phraseMetrics(page: Page) {
  return page.locator('[data-testid="objects-lead"]').evaluate((node) => {
    const el = node as HTMLElement;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    let top = rect.top;
    let bottom = rect.bottom;
    for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
      if (parent === document.body) break;
      const pstyle = getComputedStyle(parent);
      if (pstyle.overflowX === "visible" && pstyle.overflowY === "visible") continue;
      const prect = parent.getBoundingClientRect();
      top = Math.max(top, prect.top);
      bottom = Math.min(bottom, prect.bottom);
    }
    top = Math.max(top, 0);
    bottom = Math.min(bottom, innerHeight);
    return {
      text: (el.textContent ?? "").replace(/\s+/g, " ").trim(),
      visibleHeight: bottom - top,
      lineHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  });
}

async function expectPhraseWhole(page: Page, label: string): Promise<void> {
  const metrics = await phraseMetrics(page);
  expect(metrics.text.length, `${label}: phrase text`).toBeGreaterThan(0);
  expect(metrics.visibleHeight, `${label}: visible phrase height >= line`).toBeGreaterThanOrEqual(
    metrics.lineHeight - 0.5,
  );
  expect(metrics.scrollHeight, `${label}: phrase not clipped vertically`).toBeLessThanOrEqual(
    metrics.clientHeight + 1,
  );
  expect(metrics.scrollWidth, `${label}: phrase not cut horizontally`).toBeLessThanOrEqual(
    metrics.clientWidth + 1,
  );
}

async function checkPhraseClosedAndOpen(page: Page, label: string): Promise<void> {
  const decision = page.locator(DECISION);
  await expect(decision).toBeVisible();
  await expectPhraseWhole(page, `${label}: list closed`);
  const list = decision.getByRole("button", { name: "List", exact: true });
  if (await list.isVisible().catch(() => false)) {
    await list.click();
    const hide = decision.getByRole("button", { name: "Hide list", exact: true });
    await expect(hide, `${label}: Hide list`).toBeVisible();
    await expectPhraseWhole(page, `${label}: list open`);
    expect(
      await hide.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit !== null && (hit === el || el.contains(hit));
      }),
      `${label}: Hide list one tap away`,
    ).toBe(true);
    await hide.click();
    await expect(decision.getByRole("button", { name: "List", exact: true }), label).toBeVisible();
    await expectPhraseWhole(page, `${label}: list closed again`);
  }
}

test("battlefield targets: bar top for yours, bottom for the opponent's, compact for both, and a battlefield choice", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set by hand");
  test.setTimeout(180_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const entry of [
      { scenario: "decision-targets-own-field", bar: "top" },
      { scenario: "decision-targets-opponent-field", bar: "bottom" },
      { scenario: "decision-targets-both-field", bar: "compact" },
      { scenario: "decision-targets-battlefield", bar: "compact" },
    ] as const) {
      const at = `${viewport.name} ${entry.scenario}`;
      await page.goto(`/practice?scenario=${entry.scenario}`);
      await expect(page.locator(TABLE), at).toBeVisible();
      const decision = page.locator(DECISION);
      await expect(decision, at).toBeVisible();
      await expect(decision, at).toHaveAttribute("role", "dialog");
      await expect(decision, at).toHaveAttribute("data-target-bar", entry.bar);
      const bar = (await decision.boundingBox())!;
      expect(bar.x, `${at}: bar left`).toBeGreaterThanOrEqual(-1);
      expect(bar.x + bar.width, `${at}: bar clear of the rail`).toBeLessThanOrEqual(
        viewport.width - 44 + 1,
      );
      if (entry.bar === "top") {
        expect(bar.y, `${at}: bar at the top`).toBeLessThanOrEqual(1);
      } else {
        expect(bar.y + bar.height, `${at}: bar at the bottom`).toBeGreaterThanOrEqual(
          viewport.height - 1,
        );
      }
      if (entry.bar === "compact") {
        expect(bar.height, `${at}: compact bar one row`).toBeLessThanOrEqual(64);
      }
      await expect(decision.locator("[data-on-table] > ul"), `${at}: list closed`).toBeHidden();
      await expectTargetsTouchable(page, `${at}: list closed`);
      await checkPhraseClosedAndOpen(page, at);
    }
  }
});

test("the decision phrase stays whole with the list open or closed, for the shortest and longest texts", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set by hand");
  test.setTimeout(180_000);
  // Shortest on-table choice available, then the Weaponmaster prompt (the longest decision text).
  const shortest = "a-discard: discard 1 card";
  await page.setViewportSize(VIEWPORTS[0]);
  await page.goto("/practice?scenario=decision-fallback");
  await expect(page.locator(DECISION)).toBeVisible();
  await expect(page.locator('[data-testid="objects-lead"]')).toContainText(shortest);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    await checkPhraseClosedAndOpen(page, `${viewport.name} shortest`);
  }

  // Longest text: Azir's Weaponmaster prompt, opened from the scenario's turn 5 hand.
  await page.setViewportSize(VIEWPORTS[0]);
  await page.goto("/practice?scenario=azir-weaponmaster");
  await page.getByRole("button", { name: /^Select Guardian Angel/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await page.getByRole("button", { name: /^Abilities of Azir/ }).click();
  await page
    .getByRole("button", { name: /^Activate: Play a 2 Might Sand Soldier unit token to your base/ })
    .click();
  const pass = page.getByTestId("chain-action");
  await pass.click();
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await pass.click();
  const decision = page.locator(DECISION);
  await expect(decision).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  await expect(decision).toHaveAttribute("data-target-bar", "top");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    await checkPhraseClosedAndOpen(page, `${viewport.name} longest`);
  }
});

test("#1432: decision-choose-objects targets receive the touch at their centre on wide landscape phones", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set by hand");
  test.setTimeout(120_000);
  for (const viewport of WIDE_LANDSCAPE) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/practice?scenario=decision-choose-objects");
    const decision = page.locator(DECISION);
    await expect(decision, viewport.name).toBeVisible();
    await expect(decision, viewport.name).toHaveAttribute("role", "dialog");
    await expect(decision, viewport.name).toHaveAttribute("data-layout", "objects");
    await expect(page.locator("[data-pick-id]"), viewport.name).toHaveCount(4);
    await expectTargetsTouchable(page, viewport.name);
  }
});
