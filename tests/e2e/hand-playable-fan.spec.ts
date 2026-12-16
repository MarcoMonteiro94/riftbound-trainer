import { expect, test } from "@playwright/test";

/** #543: playable = teal 2px ring + lift; selected = gold; unplayable = brightness .85, no ring; the hand is a fan. */
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`hand states and fan at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=main-three-runes");
    await expect(page.getByTestId("match-table")).toBeVisible();
    const playable = page.locator('button[data-playable="true"]').first();
    const unplayable = page.locator('button[data-playable="false"]').first();
    await expect(playable).toBeVisible();

    const style = (loc: typeof playable) =>
      loc.evaluate((el) => {
        const cs = getComputedStyle(el);
        const probe = document.createElement("i");
        probe.style.color = "var(--color-playable)";
        document.body.append(probe);
        const teal = getComputedStyle(probe).color;
        probe.remove();
        return {
          outlineColor: cs.outlineColor,
          outlineWidth: cs.outlineWidth,
          outlineStyle: cs.outlineStyle,
          filter: cs.filter,
          lift: new DOMMatrixReadOnly(cs.transform).m42,
          teal,
        };
      });

    const p = await style(playable);
    expect(p.outlineStyle).toBe("solid");
    expect(p.outlineColor).toBe(p.teal);
    expect(parseFloat(p.outlineWidth)).toBeGreaterThanOrEqual(1);
    if (viewport.width >= 900) expect(parseFloat(p.outlineWidth)).toBe(2);
    if (viewport.height > 450) expect(p.lift).toBeLessThan(0);

    const u = await style(unplayable);
    expect(u.outlineStyle).toBe("none");
    expect(u.filter).toBe("brightness(0.85)");
    expect(u.lift).toBe(0);

    await playable.click();
    await expect(playable).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(async () => (await style(playable)).outlineColor, { timeout: 2000 })
      .not.toBe(p.teal);
    expect(parseFloat((await style(playable)).outlineWidth)).toBe(2);

    // The hand is a fan: one degree per card from the centre, on one row, no scroll.
    const fan = await page.evaluate(() => {
      const slots = [...document.querySelectorAll<HTMLElement>("[data-fan-angle]")].filter(
        (el) => el.closest('[aria-label="Your hand"]') !== null,
      );
      const tops = slots.map((el) => Math.round(el.getBoundingClientRect().top));
      return {
        angles: slots.map((el) => Number(el.dataset.fanAngle)),
        rowSpread: Math.max(...tops) - Math.min(...tops),
        scrollH: document.documentElement.scrollHeight - window.innerHeight,
        scrollW: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(fan.angles.length).toBeGreaterThanOrEqual(3);
    const mid = (fan.angles.length - 1) / 2;
    fan.angles.forEach((angle, i) => expect(angle).toBeCloseTo(i - mid, 1));
    expect(fan.rowSpread).toBeLessThanOrEqual(30);
    expect(fan.scrollH).toBe(0);
    expect(fan.scrollW).toBe(0);
  });
}
