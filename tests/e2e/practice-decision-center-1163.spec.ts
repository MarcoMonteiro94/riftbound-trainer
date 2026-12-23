import { expect, test, type Page } from "@playwright/test";
import { expectDecisionNotModal } from "./support/decision-center";

// #1163: no practice, a decisão pendente também é um diálogo central (não mais
// no rail/anchor), com Minimize no header; minimizado vira uma barra compacta
// que deixa os alvos do board clicáveis e restaura o diálogo para Confirm.
const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "390x844", width: 390, height: 844 },
  { name: "360x740", width: 360, height: 740 },
  { name: "844x390", width: 844, height: 390 },
] as const;
const THEMES = ["dark", "light"] as const;
const COLLAPSED_VIEWPORTS = [...VIEWPORTS, { name: "932x430", width: 932, height: 430 }] as const;
const LANDSCAPE_VIEWPORTS = [
  { name: "844x390", width: 844, height: 390 },
  { name: "740x360", width: 740, height: 360 },
  { name: "667x375", width: 667, height: 375 },
  { name: "932x430", width: 932, height: 430 },
] as const;

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
  }, theme);
  await page.waitForTimeout(30);
}

// #1419: a minimized decision shows the card and the question whole in every
// viewport/theme, with 44px buttons and never over the board, hand or tools.
test("minimized decision shows card and question whole in four viewports and themes (#1419)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets all viewports itself");
  test.setTimeout(240_000);
  for (const viewport of COLLAPSED_VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/practice?scenario=annie-ready-runes-late");
    const dialog = page.getByTestId("decision");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Minimize" }).click();
    await expect(dialog).toHaveAttribute("data-collapsed", "true");
    for (const theme of THEMES) {
      await setTheme(page, theme);
      const metrics = await page.evaluate(() => {
        const round = (n: number) => Math.round(n * 10) / 10;
        const boxOf = (el: Element) => {
          const r = el.getBoundingClientRect();
          return {
            x: round(r.x),
            y: round(r.y),
            width: round(r.width),
            height: round(r.height),
            right: round(r.right),
            bottom: round(r.bottom),
          };
        };
        const inter = (a: DOMRect, b: DOMRect) =>
          Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
          Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const bar = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
        const barRect = bar.getBoundingClientRect();
        const title = bar.querySelector<HTMLElement>('[data-testid="decision-collapsed-title"]')!;
        const question = bar.querySelector<HTMLElement>(
          '[data-testid="decision-collapsed-question"]',
        )!;
        const setup = bar.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
        const show = bar.querySelector<HTMLButtonElement>('button[aria-label^="Show decision"]')!;
        const label = setup.querySelector<HTMLElement>("[data-label]");
        const styleOf = (el: HTMLElement) => {
          const style = getComputedStyle(el);
          return {
            textOverflow: style.textOverflow,
            lineClamp: style.getPropertyValue("-webkit-line-clamp"),
            lineHeight: parseFloat(style.lineHeight),
            height: el.getBoundingClientRect().height,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          };
        };
        const covered = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-area="hand"], [data-area="battlefield"], [data-testid="board-icons"], [data-testid="board-rail"], [data-testid="match-menu-toggle"]',
          ),
        ]
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => ({
            label: el.getAttribute("data-testid") ?? el.getAttribute("data-area") ?? el.tagName,
            overlap: round(inter(barRect, el.getBoundingClientRect())),
          }))
          .filter((entry) => entry.overlap > 0.5);
        return {
          viewport: { width: innerWidth, height: innerHeight },
          bar: boxOf(bar),
          title: { text: title.textContent ?? "", ...styleOf(title) },
          question: { text: question.textContent ?? "", ...styleOf(question) },
          setup: {
            name: setup.getAttribute("aria-label") ?? "",
            labelVisible: label !== null && getComputedStyle(label).display !== "none",
            ...boxOf(setup),
          },
          show: {
            name: show.getAttribute("aria-label") ?? "",
            ...boxOf(show),
          },
          covered,
        };
      });
      const label = `${viewport.name} ${theme}`;
      expect(metrics.title.text, `${label}: card name`).toBe("Annie - Dark Child");
      expect(metrics.question.text, `${label}: question`).toBe("Ready up to 2 runes");
      for (const part of [metrics.title, metrics.question]) {
        expect(part.textOverflow, `${label}: no ellipsis`).not.toBe("ellipsis");
        expect(part.lineClamp, `${label}: no line clamp`).toMatch(/^(?:|none)$/);
        expect(part.scrollWidth, `${label}: no horizontal clip`).toBeLessThanOrEqual(
          part.clientWidth + 1,
        );
        expect(part.scrollHeight, `${label}: no vertical clip`).toBeLessThanOrEqual(
          part.clientHeight + 1,
        );
      }
      expect(
        metrics.question.height / metrics.question.lineHeight,
        `${label}: question at most two lines`,
      ).toBeLessThanOrEqual(2.05);
      expect(metrics.bar.x, `${label}: left in viewport`).toBeGreaterThanOrEqual(-1);
      expect(metrics.bar.y, `${label}: top in viewport`).toBeGreaterThanOrEqual(-1);
      expect(metrics.bar.right, `${label}: right in viewport`).toBeLessThanOrEqual(
        metrics.viewport.width + 1,
      );
      expect(metrics.bar.bottom, `${label}: bottom in viewport`).toBeLessThanOrEqual(
        metrics.viewport.height + 1,
      );
      expect(metrics.covered, `${label}: nothing covered`).toEqual([]);
      expect(metrics.setup.name, `${label}: Setup name`).toBe("Setup");
      expect(metrics.show.name, `${label}: Show decision reads the question`).toContain(
        "Annie - Dark Child, Ready up to 2 runes",
      );
      expect(metrics.setup.labelVisible, `${label}: Setup icon only on narrow phones`).toBe(
        viewport.width > 480,
      );
      for (const button of [metrics.setup, metrics.show]) {
        expect(button.width, `${label}: button width`).toBeGreaterThanOrEqual(43.5);
        expect(button.height, `${label}: button height`).toBeGreaterThanOrEqual(43.5);
      }
    }
  }
});

// #1419: on a short screen the minimized strip hugs the menu column, leaves
// the opponent's Legend, Champion and Menu uncovered, and stays one compact row.
test("landscape minimized decision clears opponent Legend, Champion and Menu (#1419)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets all viewports itself");
  test.setTimeout(180_000);
  for (const viewport of LANDSCAPE_VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/practice?scenario=decision-choose-objects");
    const dialog = page.getByTestId("decision");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Minimize" }).click();
    await expect(dialog).toHaveAttribute("data-collapsed", "true");
    for (const theme of THEMES) {
      await setTheme(page, theme);
      const metrics = await page.evaluate(() => {
        const round = (n: number) => Math.round(n * 10) / 10;
        const bar = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
        const barRect = bar.getBoundingClientRect();
        const probe = (el: HTMLElement | null) => {
          if (el === null || el.getClientRects().length === 0) return null;
          const r = el.getBoundingClientRect();
          const x = r.x + r.width / 2;
          const y = r.y + r.height / 2;
          const hit = document.elementFromPoint(x, y);
          return {
            inBar: hit !== null && (hit === bar || bar.contains(hit)),
            self: hit !== null && (hit === el || el.contains(hit)),
            center: [round(x), round(y)],
          };
        };
        const opponent = document.querySelector<HTMLElement>('[data-area="opponent"]');
        const legend =
          opponent?.querySelector<HTMLElement>('section[aria-label$="Legend"]') ?? null;
        const champion =
          opponent?.querySelector<HTMLElement>('section[aria-label$="Champion Zone"]') ?? null;
        const legendCard = legend?.querySelector<HTMLElement>("[data-card-id]") ?? null;
        const championCard = champion?.querySelector<HTMLElement>("[data-card-id]") ?? null;
        const menu = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]');
        return {
          bar: {
            x: round(barRect.x),
            y: round(barRect.y),
            width: round(barRect.width),
            height: round(barRect.height),
            right: round(barRect.right),
            bottom: round(barRect.bottom),
          },
          viewport: { width: innerWidth, height: innerHeight },
          legend,
          legendCard,
          champion,
          championCard,
          probes: {
            legend: probe(legend),
            legendCard: probe(legendCard),
            champion: probe(champion),
            championCard: probe(championCard),
            menu: probe(menu),
          },
          menuVisible: menu !== null && menu.getClientRects().length > 0,
        };
      });
      const label = `${viewport.name} ${theme}`;
      expect(metrics.bar.width, `${label}: strip width`).toBeLessThanOrEqual(340.5);
      expect(metrics.bar.height, `${label}: one compact row`).toBeLessThanOrEqual(64);
      expect(metrics.bar.right, `${label}: strip against the menu column`).toBeLessThanOrEqual(
        metrics.viewport.width - 59,
      );
      expect(metrics.bar.x, `${label}: strip left`).toBeGreaterThanOrEqual(-1);
      expect(metrics.bar.y, `${label}: strip top`).toBeGreaterThanOrEqual(-1);
      expect(metrics.bar.bottom, `${label}: strip bottom`).toBeLessThanOrEqual(
        metrics.viewport.height + 1,
      );
      expect(metrics.legend, `${label}: opponent Legend`).not.toBeNull();
      expect(metrics.champion, `${label}: opponent Champion`).not.toBeNull();
      expect(metrics.probes.legend?.inBar, `${label}: Legend zone center clear`).toBe(false);
      expect(metrics.probes.legendCard?.inBar, `${label}: Legend center clear`).toBe(false);
      expect(metrics.probes.champion?.inBar, `${label}: Champion zone center clear`).toBe(false);
      expect(metrics.probes.championCard?.inBar, `${label}: Champion center clear`).toBe(false);
      expect(metrics.menuVisible, `${label}: Menu visible`).toBe(true);
      expect(metrics.probes.menu?.inBar, `${label}: Menu clear of the strip`).toBe(false);
      expect(metrics.probes.menu?.self, `${label}: Menu clickable`).toBe(true);
    }
  }
});

test("practice decision is centred in every viewport/theme with Minimize and board targets", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets all viewports itself");
  test.setTimeout(240_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/practice?scenario=annie-ready-runes-late");
    const dialog = page.getByTestId("decision");
    await expectDecisionNotModal(page, viewport.name);
    await expect(dialog).toHaveAttribute("data-modal", "true");
    await expect(dialog).toContainText("Annie - Dark Child: ready up to 2 runes");

    for (const theme of THEMES) {
      await setTheme(page, theme);
      const metrics = await page.evaluate(() => {
        const d = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
        const r = d.getBoundingClientRect();
        const round = (n: number) => Math.round(n * 10) / 10;
        const scroll = {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        };
        const targets = [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map((el) => {
          const b = el.getBoundingClientRect();
          const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return {
            label: el.getAttribute("aria-label") ?? "",
            covered:
              b.x + b.width / 2 >= r.left &&
              b.x + b.width / 2 <= r.right &&
              b.y + b.height / 2 >= r.top &&
              b.y + b.height / 2 <= r.bottom,
            hitSelf: hit !== null && (hit === el || el.contains(hit)),
          };
        });
        const buttons = [...d.querySelectorAll<HTMLButtonElement>("button")].filter(
          (el) =>
            el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.disabled,
        );
        const field = document
          .querySelector<HTMLElement>('[data-area="field"]')!
          .getBoundingClientRect();
        const desktop = window.innerWidth >= 900 && window.innerHeight > 500;
        return {
          targetBar: d.dataset.targetBar ?? "",
          dialog: {
            x: round(r.x),
            y: round(r.y),
            width: round(r.width),
            height: round(r.height),
            right: round(r.right),
            bottom: round(r.bottom),
          },
          center: desktop
            ? {
                x: round(field.x + field.width / 2),
                y: round(field.y + field.height / 2),
              }
            : { x: round(window.innerWidth / 2), y: round(window.innerHeight / 2) },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          scroll,
          targets,
          buttons: buttons.map((el) => {
            const box = el.getBoundingClientRect();
            return {
              name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
              width: round(box.width),
              height: round(box.height),
            };
          }),
        };
      });
      const label = `${viewport.name} ${theme}`;
      const landscape = viewport.width === 844 && viewport.height === 390;
      expect(metrics.targetBar, `${label}: bar opposite your runes`).toBe("top");
      if (landscape) {
        // #1309: on a landscape phone the bar goes to the top, opposite the
        // runes at the bottom, and stays clear of the right rail.
        expect(metrics.dialog.y, `${label}: bar at the top`).toBeLessThanOrEqual(1);
        expect(metrics.dialog.x, `${label}: bar left`).toBeGreaterThanOrEqual(-1);
        expect(metrics.dialog.x, `${label}: bar left edge`).toBeLessThanOrEqual(1);
        expect(metrics.dialog.right, `${label}: right clear of the rail`).toBeLessThanOrEqual(
          viewport.width - 44 + 1,
        );
      } else {
        expect(
          Math.abs(metrics.dialog.x + metrics.dialog.width / 2 - metrics.center.x),
          `${label}: centred x`,
        ).toBeLessThanOrEqual(1.5);
        expect(
          Math.abs(metrics.dialog.y + metrics.dialog.height / 2 - metrics.center.y),
          `${label}: centred y`,
        ).toBeLessThanOrEqual(1.5);
      }
      expect(metrics.dialog.x, `${label}: left`).toBeGreaterThanOrEqual(-1);
      expect(metrics.dialog.y, `${label}: top`).toBeGreaterThanOrEqual(-1);
      expect(metrics.dialog.right, `${label}: right`).toBeLessThanOrEqual(viewport.width + 1);
      expect(metrics.dialog.bottom, `${label}: bottom`).toBeLessThanOrEqual(viewport.height + 1);
      expect(metrics.scroll.width, `${label}: no horizontal scroll`).toBeLessThanOrEqual(
        viewport.width,
      );
      expect(metrics.scroll.height, `${label}: no vertical scroll`).toBeLessThanOrEqual(
        viewport.height,
      );
      expect(metrics.targets.length, `${label}: rune targets`).toBeGreaterThan(0);
      for (const target of metrics.targets) {
        expect(target.covered, `${label}: ${target.label} centre covered`).toBe(false);
        expect(target.hitSelf, `${label}: ${target.label} clickable`).toBe(true);
      }
      for (const button of metrics.buttons) {
        expect(button.width, `${label}: ${button.name} width`).toBeGreaterThanOrEqual(43.5);
        expect(button.height, `${label}: ${button.name} height`).toBeGreaterThanOrEqual(43.5);
      }
      const minimize = dialog.getByTestId("decision-minimize");
      await expect(minimize).toHaveAttribute("aria-label", "Minimize");
      await expect(minimize).toHaveAttribute("aria-expanded", "true");
      expect(
        await minimize.evaluate((el) => el.closest("header, [class*='head']") !== null),
        `${label}: Minimize in the dialog header`,
      ).toBe(true);
    }

    // Minimize exposes the board targets; restoring brings the centred dialog
    // back with the counter, and Confirm resolves the decision.
    const minimize = dialog.getByTestId("decision-minimize");
    await expect(minimize).toBeVisible();
    await minimize.click();
    await expect(dialog).toHaveAttribute("data-collapsed", "true");
    await expect(dialog).not.toHaveAttribute("role", "dialog");
    await expect(dialog).not.toHaveAttribute("data-modal", "true");
    await expect(page.locator("[inert]")).toHaveCount(0);
    const collapsed = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
      const r = bar.getBoundingClientRect();
      const round = (n: number) => Math.round(n * 10) / 10;
      const hand = document.querySelector<HTMLElement>('[data-area="hand"]');
      const hr = hand?.getBoundingClientRect();
      const inter = (a: DOMRect, b: DOMRect) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const targets = [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map((el) => {
        const b = el.getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return {
          label: el.getAttribute("aria-label") ?? "",
          overlap: round(inter(r, b)),
          hitSelf: hit !== null && (hit === el || el.contains(hit)),
        };
      });
      return {
        box: { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height) },
        handOverlap: hr === undefined ? 0 : round(inter(r, hr)),
        targets,
        viewport: { width: innerWidth, height: innerHeight },
      };
    });
    const collapsedLabel = `${viewport.name} minimized`;
    expect(collapsed.box.height, `${collapsedLabel}: compact height`).toBeGreaterThanOrEqual(44);
    expect(collapsed.box.x, `${collapsedLabel}: left`).toBeGreaterThanOrEqual(-1);
    expect(collapsed.box.y, `${collapsedLabel}: top`).toBeGreaterThanOrEqual(-1);
    expect(collapsed.box.x + collapsed.box.width, `${collapsedLabel}: right`).toBeLessThanOrEqual(
      viewport.width + 1,
    );
    expect(collapsed.box.y + collapsed.box.height, `${collapsedLabel}: bottom`).toBeLessThanOrEqual(
      viewport.height + 1,
    );
    expect(collapsed.handOverlap, `${collapsedLabel}: hand uncovered`).toBe(0);
    for (const target of collapsed.targets) {
      expect(target.overlap, `${collapsedLabel}: bar covers ${target.label}`).toBe(0);
      expect(target.hitSelf, `${collapsedLabel}: ${target.label} clickable`).toBe(true);
    }
    const pick = page.locator("button[data-pick-id]").first();
    const pickBox = (await pick.boundingBox())!;
    await page.mouse.click(pickBox.x + pickBox.width / 2, pickBox.y + pickBox.height / 2);
    await expect(page.locator('[data-pick="chosen"]')).toHaveCount(1);
    const show = page.getByRole("button", { name: "Show decision" });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await show.click();
    await expect(dialog).toHaveAttribute("role", "dialog");
    await expect(dialog).toHaveAttribute("data-modal", "true");
    await expect(dialog.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
    await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(dialog).not.toHaveAttribute("role", "dialog");
    await expect(dialog).toContainText("No decision pending.");
  }
});
