import { expect, test, type Page } from "@playwright/test";

// #1341: no leque de unidades do battlefield (prontas e exaustas misturadas,
// cópias empilhadas e Facedown), toda unidade/pilha mantém uma faixa clicável à
// mostra de pelo menos 24px, em 844x390, 390x844, 360x740 e 1440x900, sem
// rolagem da tela e sem carta passando da borda. O CSS antigo só fica quando já
// dá 24px para todas; caso contrário o leque medido assume.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { name: "844x390", width: 844, height: 390 },
  { name: "390x844", width: 390, height: 844 },
  { name: "360x740", width: 360, height: 740 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

const SCENARIOS = [
  { id: "unit-fan-6", items: 12, pile: 1 },
  { id: "unit-fan-10", items: 20, pile: 1 },
  { id: "unit-fan-7-2", items: 9, pile: 1 },
  { id: "board-1440", items: 9, pile: 1 },
  { id: "crowded-battlefield", items: 12, pile: 1 },
  { id: "recruit-swarm", items: 8, pile: 5 },
] as const;

interface MeasureResult {
  readonly items: readonly {
    readonly label: string;
    readonly strip: number;
    readonly inside: boolean;
    readonly inZone: boolean;
  }[];
  readonly allCardsInside: boolean;
  readonly maxPile: number;
  readonly scroll: boolean;
  readonly mightOverlap: boolean;
}

/**
 * Mede cada item (unidade solta ou pilha, representada pela carta de cima):
 * a maior faixa horizontal contínua que recebe o próprio botão via
 * elementFromPoint. As cartas de dentro da pilha não precisam de 24px cada.
 */
async function measure(page: Page): Promise<MeasureResult> {
  return page.evaluate(() => {
    const items: { label: string; strip: number; inside: boolean; inZone: boolean }[] = [];
    let allCardsInside = true;
    let maxPile = 0;
    let mightOverlap = false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const zone of document.querySelectorAll<HTMLElement>('section[data-area="battlefield"]')) {
      const zoneRect = zone.getBoundingClientRect();
      const totals = [
        ...zone.querySelectorAll<HTMLElement>('[data-testid="battlefield-might"]'),
      ].map((badge) => badge.getBoundingClientRect());
      const unitMights = [...zone.querySelectorAll<HTMLElement>("[data-might]")]
        .filter(
          (badge) =>
            badge.closest('ul[aria-label*="units"]')?.hasAttribute("data-fan-laid") === true,
        )
        .map((badge) => badge.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);
      for (const total of totals) {
        for (const might of unitMights) {
          const w = Math.min(total.right, might.right) - Math.max(total.left, might.left);
          const h = Math.min(total.bottom, might.bottom) - Math.max(total.top, might.top);
          if (w > 0.5 && h > 0.5) mightOverlap = true;
        }
      }
      for (const list of zone.querySelectorAll<HTMLElement>('ul[aria-label*="units"]')) {
        const slots = [...list.children];
        const runs: Element[][] = [];
        for (const slot of slots) {
          if (slot.hasAttribute("data-stacked") && runs.length > 0)
            runs[runs.length - 1]!.push(slot);
          else runs.push([slot]);
        }
        maxPile = Math.max(maxPile, ...runs.map((run) => run.length));
        for (const slot of slots) {
          const card = slot.querySelector<HTMLElement>("[data-card-id]");
          if (!card) continue;
          const r = card.getBoundingClientRect();
          if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) {
            allCardsInside = false;
          }
        }
        for (const run of runs) {
          const topSlot = run[run.length - 1]!;
          const card = topSlot.querySelector<HTMLElement>("[data-card-id]");
          const button = topSlot.querySelector<HTMLButtonElement>("button");
          if (!card || !button) continue;
          const rect = card.getBoundingClientRect();
          let best = 0;
          for (const fy of [0.35, 0.5, 0.65]) {
            const y = rect.top + rect.height * fy;
            let current = 0;
            let longest = 0;
            for (let x = rect.left + 0.25; x < rect.right; x += 0.5) {
              const hit = document.elementFromPoint(x, y);
              if (hit !== null && (hit === button || button.contains(hit))) {
                current += 0.5;
                longest = Math.max(longest, current);
              } else {
                current = 0;
              }
            }
            best = Math.max(best, longest);
          }
          items.push({
            label: card.getAttribute("aria-label") ?? "",
            strip: best,
            inside:
              rect.left >= -0.5 &&
              rect.top >= -0.5 &&
              rect.right <= vw + 0.5 &&
              rect.bottom <= vh + 0.5,
            inZone:
              rect.left >= zoneRect.left - 1 &&
              rect.right <= zoneRect.right + 1 &&
              rect.top >= zoneRect.top - 1 &&
              rect.bottom <= zoneRect.bottom + 1,
          });
        }
      }
    }
    const doc = document.documentElement;
    return {
      items,
      allCardsInside,
      maxPile,
      scroll: doc.scrollWidth > vw + 1 || doc.scrollHeight > vh + 1,
      mightOverlap,
    };
  });
}

const ok = (result: MeasureResult) =>
  result.allCardsInside &&
  !result.scroll &&
  !result.mightOverlap &&
  result.items.length > 0 &&
  result.items.every((item) => item.inside && item.inZone && item.strip >= 24);

for (const scenario of SCENARIOS) {
  test(`#1341 ${scenario.id}: every unit/pile keeps 24px in all viewports`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports vêm do teste, na mesma página");
    test.setTimeout(180_000);
    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await page.goto(`/dev/table?scenario=${scenario.id}`);
    await expect(
      page
        .locator('section[data-area="battlefield"] [data-card-id][data-card-type="unit"]')
        .first(),
    ).toBeVisible();
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await expect
        .poll(async () => ok(await measure(page)), {
          timeout: 8_000,
          message: `${viewport.name} ${scenario.id}: every item keeps a 24px strip`,
        })
        .toBe(true);
      const result = await measure(page);
      expect(result.items.length, `${viewport.name}: item count`).toBe(scenario.items);
      if (scenario.pile > 1) {
        expect(result.maxPile, `${viewport.name}: stacked pile present`).toBe(scenario.pile);
      }
      expect(result.allCardsInside, `${viewport.name}: no card past the viewport`).toBe(true);
      expect(result.scroll, `${viewport.name}: no page scroll`).toBe(false);
      expect(result.mightOverlap, `${viewport.name}: Might total clear of unit Might`).toBe(false);
      for (const item of result.items) {
        expect(
          item.strip,
          `${viewport.name} ${scenario.id}: ${item.label} (${item.strip}px)`,
        ).toBeGreaterThanOrEqual(24);
        expect(item.inside, `${viewport.name} ${scenario.id}: ${item.label} inside viewport`).toBe(
          true,
        );
        expect(
          item.inZone,
          `${viewport.name} ${scenario.id}: ${item.label} inside battlefield`,
        ).toBe(true);
      }
    }
  });
}

test("#1341 844x390: 3 a 5 unidades cabem numa fileira larga de cartas de 38px+ com a arte clicável", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport fixo");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 844, height: 390 });
  for (const scenario of ["board-1440", "crowded-battlefield"] as const) {
    await page.goto(`/dev/table?scenario=${scenario}`);
    await expect(
      page
        .locator('section[data-area="battlefield"] [data-card-id][data-card-type="unit"]')
        .first(),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const rows = [...document.querySelectorAll<HTMLElement>("ul")].filter((ul) => {
              const units = ul.closest('[data-unit-row="you"]');
              return units !== null && ul.children.length >= 4;
            });
            if (rows.length === 0) return false;
            const ul = rows[0]!;
            const slots = [...ul.children] as HTMLElement[];
            const tops = new Set(slots.map((slot) => Math.round(slot.getBoundingClientRect().top)));
            if (tops.size !== 1) return false;
            const cards = slots.map((slot) => slot.querySelector<HTMLElement>("[data-card-id]")!);
            const sizes = cards.map((card) => {
              const rect = card.getBoundingClientRect();
              return Math.min(rect.width, rect.height);
            });
            if (Math.min(...sizes) < 38) return false;
            const zone = ul.closest<HTMLElement>('[data-area="battlefield"]')!;
            const art = zone.querySelector<HTMLElement>("[data-bf-art]");
            const preview = art?.closest<HTMLElement>("button");
            if (!art || !preview) return false;
            const ar = art.getBoundingClientRect();
            const rowRect = ul.getBoundingClientRect();
            const visible = Math.min(ar.right, rowRect.left) - ar.left;
            const hit = document.elementFromPoint(ar.left + visible / 2, ar.top + ar.height / 2);
            return visible >= 24 && hit !== null && (hit === preview || preview.contains(hit));
          }),
        { timeout: 8_000, message: `${scenario} 844x390: wide row and art` },
      )
      .toBe(true);
    const details = await page.evaluate(() => {
      const row = [...document.querySelectorAll<HTMLElement>("ul")].find((ul) => {
        const units = ul.closest('[data-unit-row="you"]');
        return units !== null && ul.children.length >= 4;
      })!;
      const zone = row.closest<HTMLElement>('[data-area="battlefield"]')!;
      const art = zone.querySelector<HTMLElement>("[data-bf-art]")!;
      const ar = art.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      return {
        art: Math.min(ar.right, rowRect.left) - ar.left,
        cards: [...row.children].map((slot) => {
          const r = slot.querySelector<HTMLElement>("[data-card-id]")!.getBoundingClientRect();
          return Math.min(r.width, r.height);
        }),
        tops: new Set([...row.children].map((slot) => Math.round(slot.getBoundingClientRect().top)))
          .size,
      };
    });
    expect(details.tops, `${scenario}: one row`).toBe(1);
    expect(Math.min(...details.cards), `${scenario}: card size`).toBeGreaterThanOrEqual(38);
    expect(details.art, `${scenario}: clickable art strip`).toBeGreaterThanOrEqual(24);
  }
});

const SOLO = [
  "unit-solo-9-open",
  "unit-solo-you-9",
  "unit-solo-you-10",
  "unit-solo-opp-9",
  "unit-solo-opp-10",
  "unit-solo-opp-9-open",
] as const;

for (const scenario of SOLO) {
  test(`#1341 ${scenario}: um lado só mantém a arte livre no centro e 24px por unidade`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports vêm do teste, na mesma página");
    test.setTimeout(120_000);
    const count = scenario.endsWith("10") ? 10 : 9;
    const viewports = VIEWPORTS.slice(0, 3);
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(`/dev/table?scenario=${scenario}`);
    await expect(
      page
        .locator('section[data-area="battlefield"] [data-card-id][data-card-type="unit"]')
        .first(),
    ).toBeVisible();
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      const artOnTop = () =>
        page.evaluate(() => {
          const art = document.querySelector<HTMLElement>(
            'section[data-area="battlefield"]:has([data-card-type="unit"]) [data-bf-art]',
          )!;
          const r = art.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit !== null && art.contains(hit);
        });
      await expect
        .poll(async () => ok(await measure(page)) && (await artOnTop()), {
          timeout: 8_000,
          message: `${viewport.name} ${scenario}: art centre free and 24px strips`,
        })
        .toBe(true);
      const result = await measure(page);
      expect(result.items.length, `${viewport.name}: item count`).toBe(count);
      expect(await artOnTop(), `${viewport.name}: art centre is the art`).toBe(true);
      const size = await page.evaluate(() => {
        const list = document.querySelector<HTMLElement>('ul[data-fan-laid="true"]')!;
        return {
          card: parseFloat(list.style.getPropertyValue("--fan-card-w")),
          rows: list.dataset.rows ?? "1",
        };
      });
      const strip = Math.min(...result.items.map((item) => item.strip));
      console.log(
        `#1341 ${scenario} ${viewport.name}: card ${size.card.toFixed(1)}px, strip ${strip}px, rows ${size.rows}`,
      );
      await page.screenshot({ path: testInfo.outputPath(`${scenario}-${viewport.name}.png`) });
      // #1396: o toque no centro da arte continua abrindo o battlefield.
      await page
        .locator('section[data-area="battlefield"]:has([data-card-type="unit"]) [data-bf-art]')
        .click();
      const preview = page.getByRole("dialog");
      await expect(preview, `${viewport.name}: art tap opens the preview`).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();
    }
  });
}

/** Conta mutações de layout no `ul` durante 400ms depois de o leque já estar estável. */
async function layoutMutations(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const list = document.querySelector<HTMLElement>('ul[data-fan-laid="true"]');
        if (!list) {
          resolve(-1);
          return;
        }
        let count = 0;
        const observer = new MutationObserver((records) => {
          count += records.length;
        });
        observer.observe(list, {
          attributes: true,
          attributeFilter: ["style", "data-fan-laid", "data-rows", "data-fan-wide"],
          subtree: true,
        });
        setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, 400);
      }),
  );
}

test("#1341: redimensionar com o leque medido não realimenta o ResizeObserver", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport fixo");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/dev/table?scenario=crowded-battlefield");
  await expect
    .poll(async () => ok(await measure(page)), {
      timeout: 8_000,
      message: "844x390: leque medido assume e fica estável",
    })
    .toBe(true);
  await page.waitForTimeout(250);
  expect(await layoutMutations(page), "parado depois do primeiro layout").toBe(0);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(async () => ok(await measure(page)), {
        timeout: 8_000,
        message: `${viewport.width}x${viewport.height}: leque medido estável`,
      })
      .toBe(true);
    await page.waitForTimeout(250);
    expect(
      await layoutMutations(page),
      `${viewport.width}x${viewport.height}: sem laço depois de redimensionar`,
    ).toBe(0);
  }
});
