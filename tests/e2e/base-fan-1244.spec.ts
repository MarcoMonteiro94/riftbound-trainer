import { expect, test, type Page } from "@playwright/test";

// #1244/#1260: a Base com 3 cartas (1 unidade pronta + 2 exaustas) em qualquer ordem e nos
// cinco viewports. O centro de cada carta precisa atingir o próprio botão (o Move da pronta e o
// View das exaustas), sem a arte da vizinha cobrindo a pronta, sem scroll; em desktop cada
// carta mostra nome e Might legíveis (a linha larga "three" com cartas inteiras).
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
  { width: 1280, height: 720 },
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

interface DesktopCard {
  readonly label: string | null;
  readonly slot: { x: number; y: number; width: number; height: number };
  readonly caption: { x: number; y: number; width: number; height: number } | null;
  readonly name: { text: string; scrollWidth: number; clientWidth: number } | null;
  readonly might: { text: string; x: number; y: number; width: number; height: number } | null;
}

async function desktopCards(page: Page): Promise<DesktopCard[]> {
  return page.evaluate(() => {
    const base = [...document.querySelectorAll("section")].find(
      (section) => section.getAttribute("aria-label") === "Your Base",
    );
    if (base === undefined) return [];
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return [...base.querySelectorAll("li")].map((li) => {
      const button = li.querySelector("button");
      const caption = li.querySelector("[data-exhausted-caption]");
      const name = caption?.firstElementChild ?? null;
      const might =
        caption?.querySelector("[data-caption-might]") ??
        [...li.querySelectorAll("[data-might]")].find(
          (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0,
        ) ??
        null;
      return {
        label: button?.getAttribute("aria-label") ?? null,
        slot: rect(li),
        caption: caption ? rect(caption) : null,
        name:
          name instanceof HTMLElement
            ? {
                text: name.textContent ?? "",
                scrollWidth: name.scrollWidth,
                clientWidth: name.clientWidth,
              }
            : null,
        might:
          might instanceof HTMLElement ? { text: might.textContent ?? "", ...rect(might) } : null,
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
      if (viewport.width >= 900 && viewport.height > 501) {
        const cards = await desktopCards(page);
        expect(cards, `${at} ${scenario}: cards`).toHaveLength(3);
        for (let i = 0; i < cards.length; i += 1) {
          for (let j = i + 1; j < cards.length; j += 1) {
            const a = cards[i]!.slot;
            const b = cards[j]!.slot;
            const apart =
              a.x + a.width <= b.x + 1 ||
              b.x + b.width <= a.x + 1 ||
              a.y + a.height <= b.y + 1 ||
              b.y + b.height <= a.y + 1;
            expect(apart, `${at} ${scenario}: cards ${i} and ${j} do not overlap`).toBe(true);
          }
        }
        for (const card of cards) {
          expect(card.label, `${at} ${scenario}: card label`).toMatch(
            /Traveling Merchant|Manufactor|Mystic Poro/,
          );
          expect(card.might?.text, `${at} ${scenario}: Might visible`).toBe("2");
          if (card.name !== null && card.caption !== null) {
            expect(
              card.name.scrollWidth,
              `${at} ${scenario}: ${card.name.text} is not truncated`,
            ).toBeLessThanOrEqual(card.name.clientWidth);
            expect(
              card.caption.width,
              `${at} ${scenario}: caption inside slot`,
            ).toBeLessThanOrEqual(card.slot.width + 1);
          }
        }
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
