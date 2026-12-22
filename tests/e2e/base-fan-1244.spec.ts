import { expect, test, type Page } from "@playwright/test";

// #1244: a Base com 3 cartas (1 unidade pronta + 2 exaustas) em qualquer ordem e nos quatro
// viewports. O centro de cada carta precisa atingir o próprio botão (o Move da pronta e o View
// das exaustas), sem a arte da vizinha exausta cobrindo a pronta, e sem scroll no documento.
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
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;
const SCENARIOS = ["base-fan-1244", "base-fan-1244-middle", "base-fan-1244-last"] as const;

async function centers(page: Page) {
  return page.evaluate(() => {
    const base = [...document.querySelectorAll("section")].find(
      (section) => section.getAttribute("aria-label") === "Your Base",
    );
    if (base === undefined) return [];
    return [...base.querySelectorAll("li > button")].map((button) => {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const top = document.elementFromPoint(x, y);
      const hit = top?.closest("button") ?? null;
      return {
        label: button.getAttribute("aria-label"),
        hitLabel: hit?.getAttribute("aria-label") ?? null,
        self: hit === button || button.contains(top),
        x,
        y,
      };
    });
  });
}

test("the ready Base unit center hits its own Move button with exhausted neighbors in any position", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    for (const scenario of SCENARIOS) {
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.locator(TABLE)).toBeVisible();
      await page.locator(`${TABLE} [aria-label="Your Base"] li`).first().waitFor();
      const hits = await centers(page);
      expect(hits, `${at} ${scenario}: three Base cards`).toHaveLength(3);
      const ready = hits.find((hit) => hit.label?.startsWith("Move Traveling Merchant"));
      expect(ready, `${at} ${scenario}: ready Traveling Merchant has a Move button`).toBeDefined();
      for (const hit of hits) {
        expect(hit.hitLabel, `${at} ${scenario}: center of ${hit.label} hits its own button`).toBe(
          hit.label,
        );
        expect(hit.self, `${at} ${scenario}: center of ${hit.label} hits itself`).toBe(true);
      }
      const scroll = await page.evaluate(() => ({
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        ih: innerHeight,
        iw: innerWidth,
      }));
      expect(scroll.sh, `${at} ${scenario}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
      expect(scroll.sw, `${at} ${scenario}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
    }
  }
});
