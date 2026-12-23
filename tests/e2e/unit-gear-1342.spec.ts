import { expect, test, type Locator, type Page } from "@playwright/test";

// #1342: até 2 Equipment a unidade mantém as etiquetas de sempre; com 4+ uma
// única etiqueta "N Equipment" abre a lista, mantendo nome/Might/centro da
// unidade livres. Cada Equipment continua com prévia própria (toque e teclado)
// e continua alvo quando uma decisão pede. Na decisão a lista não abre sozinha:
// a etiqueta recebe a marca de alvo e o toque abre a lista, que nunca cobre o
// painel Decision nem os botões dele.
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

const GEAR = [
  "Hand Hammer",
  "Brutalizer",
  "B.F. Sword",
  "Sacred Shears",
  "Doran's Shield",
  "Soul Sword",
] as const;

function overlap(a: DOMRect, b: DOMRect) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0.5 && h > 0.5;
}

async function unitMetrics(page: Page) {
  return page.evaluate(() => {
    const out: {
      name: string;
      exhausted: boolean;
      card: DOMRect;
      centerOwn: boolean;
      summary: string | null;
      summaryRect: DOMRect | null;
      tags: DOMRect[];
      maybes: DOMRect[];
      caption: DOMRect | null;
    }[] = [];
    for (const att of document.querySelectorAll<HTMLElement>("[data-attachments]")) {
      const unit = document.querySelector<HTMLElement>(
        `[data-card-id="${att.dataset.attachments}"]`,
      );
      if (!unit) continue;
      const card = unit.getBoundingClientRect();
      if (card.width < 2) continue;
      const slot = att.closest("li");
      const summary = slot?.querySelector<HTMLElement>(
        "[data-attachments] > button[data-equipment-summary]",
      );
      const center = document.elementFromPoint(
        card.left + card.width / 2,
        card.top + card.height / 2,
      );
      const unitButton = unit.closest("button");
      const rect = (el: Element | null | undefined) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? (r.toJSON() as DOMRect) : null;
      };
      const label = unit.getAttribute("aria-label") ?? "";
      out.push({
        name: label.split(",")[0] ?? "",
        exhausted: label.includes("exhausted"),
        card: card.toJSON() as DOMRect,
        centerOwn:
          center !== null &&
          unitButton !== null &&
          (center === unitButton || unitButton.contains(center)),
        summary: summary?.getAttribute("aria-label") ?? null,
        summaryRect: rect(summary),
        tags: [...slot!.querySelectorAll<HTMLElement>("[data-attached-to]")].map(
          (tag) => tag.getBoundingClientRect().toJSON() as DOMRect,
        ),
        maybes: [...unit.querySelectorAll<HTMLElement>("[data-might]")]
          .map((m) => rect(m))
          .filter((r): r is DOMRect => r !== null),
        caption: rect(unit.querySelector("[data-exhausted-caption]")),
      });
    }
    return out;
  });
}

async function gridHits(locator: Locator): Promise<{ hits: number; rect: DOMRect }> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    let hits = 0;
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 7; j++) {
        const x = r.left + ((i + 0.5) / 7) * r.width;
        const y = r.top + ((j + 0.5) / 7) * r.height;
        const hit = document.elementFromPoint(x, y);
        if (hit !== null && (hit === element || element.contains(hit))) hits += 1;
      }
    }
    return { hits, rect: r.toJSON() as DOMRect };
  });
}

async function expectDecisionHit(page: Page, where: string, listName = "List") {
  const decision = page.getByTestId("decision");
  const controls = [
    ["Setup", decision.getByRole("button", { name: "Setup", exact: true })],
    ["Minimize", decision.getByRole("button", { name: "Minimize", exact: true })],
    [listName, decision.getByRole("button", { name: listName, exact: true })],
    ["Confirm", decision.getByRole("button", { name: "Confirm", exact: true })],
  ] as const;
  for (const [name, control] of controls) {
    if (name === "List" && (await control.count()) === 0) continue;
    await expect(control, `${where}: ${name} visible`).toBeVisible();
    await expect
      .poll(async () => (await gridHits(control)).hits, {
        timeout: 5_000,
        message: `${where}: ${name} reachable 49/49`,
      })
      .toBe(49);
  }
}

for (const count of [1, 2, 4, 6] as const) {
  test(`unit-gear-${count}: layout, name/Might and list across viewports`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports vêm do teste");
    test.setTimeout(180_000);
    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await page.goto(`/dev/table?scenario=unit-gear-${count}`);
    await expect(page.locator("[data-attachments]").first()).toBeVisible();
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await expect.poll(async () => (await unitMetrics(page)).length, { timeout: 5_000 }).toBe(2);
      const units = await unitMetrics(page);
      for (const unit of units) {
        const where = `${viewport.name} ${unit.name} (${unit.exhausted ? "exhausted" : "ready"})`;
        expect(unit.maybes.length, `${where}: Might element`).toBeGreaterThan(0);
        if (count >= 4) {
          expect(unit.summary, `${where}: single summary label`).toBe(`${count} Equipment`);
          expect(unit.centerOwn, `${where}: centre belongs to the unit`).toBe(true);
          expect(unit.summaryRect, `${where}: summary rect`).not.toBeNull();
          for (const rect of [unit.summaryRect, ...unit.tags]) {
            if (rect === null) continue;
            for (const might of unit.maybes) {
              expect(overlap(rect, might), `${where}: label covers Might`).toBe(false);
            }
            if (unit.caption !== null) {
              expect(overlap(rect, unit.caption), `${where}: label covers name/Might`).toBe(false);
            }
          }
        } else {
          expect(unit.summary, `${where}: no summary below 4`).toBeNull();
          expect(unit.tags.length, `${where}: individual tags unchanged`).toBe(count);
        }
      }
      if (count >= 4) {
        const summary = page
          .getByRole("button", { name: `${count} Equipment`, exact: true })
          .first();
        await expect(summary).toBeVisible();
        await summary.click();
        const list = page.locator("[data-attached-list]");
        await expect(list).toBeVisible();
        const metrics = await list.evaluate((dialog) => {
          const r = dialog.getBoundingClientRect();
          return {
            rows: [...dialog.querySelectorAll<HTMLButtonElement>("li button")].map((button) => ({
              label: button.getAttribute("aria-label") ?? "",
              rect: button.getBoundingClientRect().toJSON() as DOMRect,
            })),
            inViewport:
              r.left >= -1 &&
              r.top >= -1 &&
              r.right <= window.innerWidth + 1 &&
              r.bottom <= window.innerHeight + 1,
            pageScrolls:
              document.documentElement.scrollWidth > window.innerWidth + 1 ||
              document.documentElement.scrollHeight > window.innerHeight + 1,
          };
        });
        expect(metrics.rows.length, `${viewport.name}: rows`).toBe(count);
        expect(metrics.inViewport, `${viewport.name}: list inside viewport`).toBe(true);
        expect(metrics.pageScrolls, `${viewport.name}: no page scroll`).toBe(false);
        expect(
          metrics.rows.map((row) => row.label.split(",")[0]),
          `${viewport.name}: gear names in order`,
        ).toEqual([...GEAR.slice(0, count)].map((name) => `View ${name}`));
        const firstRow = list.locator("li button").first();
        await expect(firstRow).toBeFocused();
        await page.keyboard.press("Enter");
        const preview = page.locator('[role="dialog"][aria-label$="large preview"]');
        await expect(preview).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(preview).toHaveCount(0);
        await expect(list).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-attached-list]")).toHaveCount(0);
        await expect(summary).toBeFocused();
        await summary.click();
        await page.getByRole("button", { name: "Close Equipment list", exact: true }).click();
        await expect(page.locator("[data-attached-list]")).toHaveCount(0);
        await expect(summary).toBeFocused();
      } else {
        await expect(page.locator("[data-attached-list]")).toHaveCount(0);
        await expect(page.locator("button[data-equipment-summary]")).toHaveCount(0);
      }
    }
  });
}

test("unit-gear-1342: decision target, no auto-open and Decision panel always reachable", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports vêm do teste");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
  await page.goto("/practice?scenario=unit-gear-1342");
  const list = page.locator("[data-attached-list]");
  const summary = page.locator("[data-equipment-summary]").first();
  await expect(page.getByTestId("decision")).toBeVisible();
  await expect(summary).toBeVisible();
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await expect
      .poll(async () => {
        const r = await summary.boundingBox();
        return r !== null && r.x >= 0 && r.y >= 0 && r.x + r.width <= viewport.width + 1;
      })
      .toBe(true);
    await expect(list, `${viewport.name}: list does not open by itself`).toHaveCount(0);
    await expect(summary, `${viewport.name}: summary label`).toHaveAttribute(
      "aria-label",
      "6 Equipment",
    );
    await expect(summary, `${viewport.name}: target mark`).toHaveAttribute("data-target", "target");
    await expect(summary, `${viewport.name}: target pick`).toHaveAttribute("data-pick", "eligible");
    const compact = await summary.evaluate((button) => ({
      text: (button as HTMLElement).innerText.trim(),
      overflows: button.scrollWidth > button.clientWidth + 1,
    }));
    expect(compact.text, `${viewport.name}: compact label`).toBe("6");
    expect(compact.overflows, `${viewport.name}: label fits`).toBe(false);
    await expectDecisionHit(page, `${viewport.name} closed`);
    const openList = async () => {
      const reachable = await summary.evaluate((button) => {
        const r = button.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit !== null && (hit === button || button.contains(hit));
      });
      if (reachable) await summary.click();
      else await summary.evaluate((button) => (button as HTMLButtonElement).click());
      await expect(list, `${viewport.name}: list opens on tap`).toBeVisible();
    };
    await openList();
    const geometry = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>("[data-attached-list]")!;
      const decision = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
      const l = dialog.getBoundingClientRect();
      const d = decision.getBoundingClientRect();
      return {
        list: l.toJSON() as DOMRect,
        decision: d.toJSON() as DOMRect,
        inViewport:
          l.left >= -1 &&
          l.top >= -1 &&
          l.right <= window.innerWidth + 1 &&
          l.bottom <= window.innerHeight + 1,
        pageScrolls:
          document.documentElement.scrollWidth > window.innerWidth + 1 ||
          document.documentElement.scrollHeight > window.innerHeight + 1,
      };
    });
    expect(geometry.inViewport, `${viewport.name}: list inside viewport`).toBe(true);
    expect(geometry.pageScrolls, `${viewport.name}: no page scroll`).toBe(false);
    expect(
      overlap(geometry.list, geometry.decision),
      `${viewport.name}: list covers Decision`,
    ).toBe(false);
    const rows = list.locator("li button");
    await expect(rows).toHaveCount(6);
    for (let i = 0; i < 6; i++) {
      await expect(rows.nth(i), `${viewport.name}: row ${i} target`).toHaveAttribute(
        "data-pick",
        "eligible",
      );
      await expect(rows.nth(i), `${viewport.name}: row ${i} target mark`).toHaveAttribute(
        "data-target",
        "target",
      );
    }
    await expectDecisionHit(page, `${viewport.name} open`);
    await page.keyboard.press("Escape");
    await expect(list, `${viewport.name}: Escape closes`).toHaveCount(0);
    await expect(summary, `${viewport.name}: Escape returns focus`).toBeFocused();
    await openList();
    await page.getByRole("button", { name: "Close Equipment list", exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(summary, `${viewport.name}: Close returns focus`).toBeFocused();
    await openList();
    await page.mouse.click(2, 2);
    await expect(list, `${viewport.name}: outside click closes`).toHaveCount(0);
  }
  // A escolha na lista e no painel compartilham o mesmo estado. Em 390x844 o
  // painel abre as opções depois de "List" (o toque fora fecha a nossa lista) e
  // a lista aberta continua fora do painel e dos botões dele.
  await page.setViewportSize({ width: 390, height: 844 });
  await summary.click();
  const rows = list.locator("li button");
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute("data-pick", "chosen");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("1 of 1 chosen");
  await decision.getByRole("button", { name: "List", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expectDecisionHit(page, "painel com opções abertas", "Hide list");
  const soul = decision.getByRole("button", { name: /^Soul Sword$/ });
  const doran = decision.getByRole("button", { name: /^Doran's Shield$/ });
  await expect(soul).toHaveAttribute("aria-pressed", "true");
  await soul.click();
  await expect(soul).toHaveAttribute("aria-pressed", "false");
  await expect(doran).toBeEnabled();
  await doran.click();
  await expect(doran).toHaveAttribute("aria-pressed", "true");
  await expect(soul).toHaveAttribute("aria-pressed", "false");
  await summary.evaluate((button) => (button as HTMLButtonElement).click());
  await expect(list).toBeVisible();
  await expect
    .poll(
      async () => {
        const [l, d] = await Promise.all([
          list.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect),
          decision.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect),
        ]);
        return !overlap(l, d);
      },
      { timeout: 5_000 },
    )
    .toBe(true);
  await expectDecisionHit(page, "painel aberto com a lista aberta", "Hide list");
  await expect(list.locator("li button").nth(2)).toHaveAttribute("data-pick", "chosen");
  await expect(list.locator("li button").nth(1)).toHaveAttribute("data-pick", "eligible");
});

test("unit-gear-1342: touch target, compact label and previews on touch", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "toque no celular");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/table?scenario=unit-gear-6");
  await expect(page.locator("[data-attachments]").first()).toBeVisible();
  const summaries = page.locator("[data-equipment-summary]");
  const count = await summaries.count();
  expect(count).toBe(2);
  for (let i = 0; i < count; i++) {
    const summary = summaries.nth(i);
    const metrics = await summary.evaluate((button) => {
      const el = button as HTMLElement;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      let top: number | null = null;
      let bottom: number | null = null;
      for (let y = r.top - 20; y <= r.bottom + 30; y += 0.5) {
        const hit = document.elementFromPoint(x, y);
        const own = hit !== null && (hit === el || el.contains(hit));
        if (own) {
          if (top === null) top = y;
          bottom = y;
        } else if (top !== null && y > (bottom ?? 0) + 2) break;
      }
      const slot = el.closest("li")!;
      const card = slot.querySelector<HTMLElement>("[data-card-id]")!;
      const cardRect = card.getBoundingClientRect();
      const centerHit = document.elementFromPoint(
        cardRect.left + cardRect.width / 2,
        cardRect.top + cardRect.height / 2,
      );
      const unitButton = card.closest("button");
      const might = [...card.querySelectorAll<HTMLElement>("[data-might]")].find((m) => {
        const mr = m.getBoundingClientRect();
        return mr.width > 0 && mr.height > 0;
      });
      const mightHit = might
        ? (() => {
            const mr = might.getBoundingClientRect();
            return document.elementFromPoint(mr.left + mr.width / 2, mr.top + mr.height / 2);
          })()
        : null;
      return {
        height: top === null || bottom === null ? 0 : bottom - top + 0.5,
        centerOwn:
          centerHit !== null &&
          unitButton !== null &&
          (centerHit === unitButton || unitButton.contains(centerHit)),
        centerSummary: centerHit !== null && (centerHit === el || el.contains(centerHit)),
        mightSummary: mightHit !== null && (mightHit === el || el.contains(mightHit)),
        text: el.innerText.trim(),
        overflows: el.scrollWidth > el.clientWidth + 1,
        label: el.getAttribute("aria-label"),
      };
    });
    expect(metrics.height, `summary ${i}: touch height`).toBeGreaterThanOrEqual(24);
    expect(metrics.centerOwn, `summary ${i}: unit centre stays unit`).toBe(true);
    expect(metrics.centerSummary, `summary ${i}: tag does not take unit centre`).toBe(false);
    expect(metrics.mightSummary, `summary ${i}: tag does not take Might`).toBe(false);
    expect(metrics.text, `summary ${i}: compact label`).toBe("6");
    expect(metrics.overflows, `summary ${i}: label fits`).toBe(false);
    expect(metrics.label, `summary ${i}: aria-label`).toBe("6 Equipment");
  }
  const summary = summaries.first();
  const box = (await summary.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const list = page.locator("[data-attached-list]");
  await expect(list).toBeVisible();
  const row = list.locator("li button").nth(1);
  const rowBox = (await row.boundingBox())!;
  await page.touchscreen.tap(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
  const preview = page.locator('[role="dialog"][aria-label$="large preview"]');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("aria-label", /Brutalizer/);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await page.touchscreen.tap(4, 4);
  await expect(list).toHaveCount(0);
});
