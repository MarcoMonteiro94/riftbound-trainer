import { expect, test } from "@playwright/test";

/**
 * #747: com 11+ cartas na mão o leque nunca cobre um alvo do board (nem a faixa de folga em volta
 * das cartas), a mão comprime dentro da largura e a tela não rola. 390x844 e 844x390.
 */
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;
// O preview estático leva a mão a qualquer tamanho; o `large-hand` do /practice é o jogo de verdade,
// com botões reais (11 cartas).
const CASES = [
  ...([11, 16, 24] as const).map((count) => ({
    count,
    url: `/dev/table?scenario=full-board&youHand=${count}`,
    ready: "table-preview",
  })),
  { count: 11, url: "/practice?scenario=large-hand", ready: "match-table" },
] as const;

for (const viewport of VIEWPORTS) {
  for (const { count, url, ready } of CASES) {
    test(`a hand of ${count} (${url.split("?")[0]}) never covers the board at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(url);
      await expect(page.getByTestId(ready)).toBeVisible();
      const hand = page.getByRole("list", { name: "Cards in your hand" });
      await expect(hand.getByRole("listitem")).toHaveCount(count);

      const m = await page.evaluate(() => {
        const hand = document.querySelector<HTMLElement>('ul[aria-label="Cards in your hand"]')!;
        const zone = hand.closest<HTMLElement>('[class*="handZone"]')!;
        const menu = document.querySelector('nav[aria-label="Previews"]');
        const slots = [...hand.querySelectorAll("li")].map((li) => li.getBoundingClientRect());
        const covered: string[] = [];
        // Cada alvo do board, botão ou carta (fora da mão e do menu do preview): os pontos da borda de baixo e
        // das quinas, onde a folga da zona da mão ou um card levantado engoliria o toque.
        const targets = document.querySelectorAll<HTMLElement>(
          "button, [role='button'], [data-playable], [data-card-type], li[class*='cardSlot']",
        );
        for (const el of targets) {
          if (zone.contains(el) || el.contains(zone) || menu?.contains(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) continue;
          for (const [fx, fy] of [
            [0.5, 0.5],
            [0.1, 0.97],
            [0.5, 0.97],
            [0.9, 0.97],
          ] as const) {
            const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
            if (hit && zone.contains(hit)) {
              covered.push(el.getAttribute("aria-label") ?? el.className);
              break;
            }
          }
        }
        return {
          covered,
          left: Math.min(...slots.map((r) => r.left)),
          right: Math.max(...slots.map((r) => r.right)),
          vOverflow: document.documentElement.scrollHeight - innerHeight,
          hOverflow: document.documentElement.scrollWidth - innerWidth,
          handScrolls: hand.scrollWidth > hand.clientWidth + 1,
          // O ponto no meio da folga da zona, acima das cartas, deixa passar o toque.
          gap: (() => {
            const z = zone.getBoundingClientRect();
            const top = Math.min(...slots.map((r) => r.top));
            const hit = document.elementFromPoint(z.left + 2, (z.top + top) / 2);
            return { thickness: top - z.top, swallowed: hit !== null && zone.contains(hit) };
          })(),
        };
      });

      expect(m.covered, "board targets under the hand").toEqual([]);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(viewport.width);
      expect(m.vOverflow).toBeLessThanOrEqual(0);
      expect(m.hOverflow).toBeLessThanOrEqual(0);
      expect(m.handScrolls).toBe(false);
      if (m.gap.thickness > 1) expect(m.gap.swallowed).toBe(false);
    });
  }
}
