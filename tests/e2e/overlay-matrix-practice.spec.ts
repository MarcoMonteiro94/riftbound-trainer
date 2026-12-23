import { expect, test, type Page } from "@playwright/test";
import { endTurn, handCard, startMatch, turnNumber } from "../../scripts/play/driver";
import { clickHeaderButton, openSetup, passSetup } from "./helpers";
import {
  OVERLAY_THEMES,
  OVERLAY_VIEWPORTS,
  assertOverlay,
  clickCentre,
  resizeAndTheme,
} from "./support/overlay-matrix";
import {
  reachCombatDamageAssignment,
  reachLongOrderItems,
  reachTrashWithFiveCards,
} from "./support/overlay-fixtures";
import {
  LIVE_DECISION_BACKGROUND,
  expectDecisionChromeLive,
  expectDecisionFieldState,
  expectPanelControlsHit,
} from "./support/decision-center";

const PHONE_VIEWPORTS = OVERLAY_VIEWPORTS.filter((entry) => entry.width < 900);
const DESKTOP_VIEWPORTS = OVERLAY_VIEWPORTS.filter((entry) => entry.width >= 900);

/** Desktop project mede 1440x900; mobile (Pixel 7, ponteiro coarse) mede 390/360/paisagem. */
function viewportsFor(testInfo: {
  project: { name: string };
}): readonly (typeof OVERLAY_VIEWPORTS)[number][] {
  return testInfo.project.name === "mobile" ? PHONE_VIEWPORTS : DESKTOP_VIEWPORTS;
}

// #1051: matriz determinística de overlays/modais/pile viewers/sheets do board
// (/practice contra o bot, estado real de jogo, seed/deck fixos). As medições
// são feitas no DOM via elementFromPoint, rect, inert/aria-hidden, overflow,
// foco e ARIA — nunca dependem de leitura de PNG.

async function openHelp(page: Page): Promise<void> {
  const rail = page.getByRole("button", { name: "Board help" });
  if (await rail.isVisible().catch(() => false)) {
    await rail.click();
  } else {
    const headerHelp = page.getByTestId("match-header").getByRole("button", { name: "Help" });
    if (await headerHelp.isVisible().catch(() => false)) await headerHelp.click();
    else await clickHeaderButton(page, "Help");
  }
  await expect(page.getByTestId("help-overlay")).toBeVisible();
  await expect(page.getByTestId("help-overlay")).toHaveAttribute("data-state", "placed");
}

async function activeIsVisibleControl(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    return (
      active !== null &&
      active !== document.body &&
      active.getClientRects().length > 0 &&
      (active.tagName === "BUTTON" ||
        active.tagName === "A" ||
        active.getAttribute("role") === "button")
    );
  });
}

test("board: Setup é sheet modal acima do chrome (T2/Menu), inerte, com foco e Escape (#1041)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await endTurn(page);
  expect(await turnNumber(page)).toBeGreaterThanOrEqual(2);

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await openSetup(page);
      await expect(page.getByRole("dialog", { name: "Setup" })).toBeVisible();
      // #1294: desktop Setup is a side-panel drawer so the board stays visible;
      // phones keep the modal sheet above the chrome.
      const desktopSetup = viewport.width >= 900;
      const audit = await assertOverlay(page, {
        name: `Setup ${viewport.name} ${theme}`,
        root: "#practice-setup",
        panel: "#practice-setup",
        dialog: "#practice-setup",
        actions: ["Close setup"],
        modal: !desktopSetup,
        requireInert: !desktopSetup,
      });
      expect(audit.dialogRole, "Setup dialog role").toBe("dialog");
      expect(audit.ariaModal, "Setup aria-modal").toBe(desktopSetup ? null : "true");
      await testInfo.attach(`setup-${viewport.name}-${theme}.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      await page.keyboard.press("Escape");
      await expect(page.locator("#practice-setup")).toHaveCount(0);
      const restored = await page.evaluate(() => ({
        headerInert:
          document
            .querySelector<HTMLElement>('[data-testid="match-header"]')
            ?.hasAttribute("inert") ?? null,
        headerAriaHidden:
          document
            .querySelector<HTMLElement>('[data-testid="match-header"]')
            ?.getAttribute("aria-hidden") ?? null,
      }));
      expect(restored.headerInert).toBe(false);
      expect(restored.headerAriaHidden).toBeNull();
      await expect.poll(() => activeIsVisibleControl(page)).toBe(true);
      if (viewport.width < 900) {
        const toggle = page.getByTestId("match-menu-toggle");
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
      }
    }
  }
});

test("board: mulligan fica contido no contêiner, sem scroll de página e com alvos de 44px em 4 viewports × dark/light (#1185)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Setup interativo real (seed fixa, decks padrão), do pick do campo ao mulligan.
  await page.goto("/practice?seed=3&vs=bot");
  await passSetup(page);
  const mulligan = page.getByTestId("mulligan");
  await expect(mulligan).toBeVisible();
  const hand = mulligan.getByRole("list", { name: "Opening hand" });
  await expect(hand.locator("button:not([data-view-card])")).toHaveCount(4);

  for (const viewport of OVERLAY_VIEWPORTS) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await expect(mulligan).toBeVisible();
      const audit = await assertOverlay(page, {
        name: `Mulligan ${viewport.name} ${theme}`,
        root: '[data-testid="mulligan"]',
        panel: '[data-testid="mulligan"]',
        actions: ["Keep hand"],
        modal: false,
        // O mulligan não é modal: o header do board fica visível acima da camada.
        chromeSelectors: [],
        allowBackground: ['[data-testid="match-header"]'],
        maxOverflowX: 1,
        requireChildrenInsideRoot: true,
      });
      expect(
        audit.rootOverflowX,
        `Mulligan ${viewport.name} ${theme}: root overflow`,
      ).toBeLessThanOrEqual(1);
      const sizes = await mulligan.evaluate((root) => {
        const box = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        const list = root.querySelector<HTMLElement>('ul[aria-label="Opening hand"]');
        const cards = [
          ...(list?.querySelectorAll<HTMLElement>("button:not([data-view-card])") ?? []),
        ];
        const views = [...(list?.querySelectorAll<HTMLElement>("button[data-view-card]") ?? [])];
        const keep = [...root.querySelectorAll<HTMLElement>("button")].find((button) =>
          (button.textContent ?? "").includes("Keep hand"),
        );
        return {
          cards: cards.map(box),
          views: views.map(box),
          keep: keep ? box(keep) : null,
        };
      });
      expect(sizes.cards, `Mulligan ${viewport.name} ${theme}: 4 cards`).toHaveLength(4);
      expect(sizes.views, `Mulligan ${viewport.name} ${theme}: 4 View card targets`).toHaveLength(
        4,
      );
      expect(sizes.keep, `Mulligan ${viewport.name} ${theme}: Keep hand`).not.toBeNull();
      const targets = [
        ...sizes.cards.map((entry) => ({ name: "card", ...entry })),
        ...sizes.views.map((entry) => ({ name: "View card", ...entry })),
        { name: "Keep hand", ...sizes.keep! },
      ];
      for (const target of targets) {
        expect(
          target.width,
          `Mulligan ${viewport.name} ${theme}: ${target.name} width >= 44`,
        ).toBeGreaterThanOrEqual(43.5);
        expect(
          target.height,
          `Mulligan ${viewport.name} ${theme}: ${target.name} height >= 44`,
        ).toBeGreaterThanOrEqual(43.5);
      }
      for (let index = 0; index < sizes.cards.length; index += 1) {
        const card = sizes.cards[index]!;
        expect(
          Math.abs(card.y - sizes.cards[0]!.y),
          `Mulligan ${viewport.name} ${theme}: card ${index} on one row`,
        ).toBeLessThanOrEqual(1);
        if (index > 0) {
          const previous = sizes.cards[index - 1]!;
          expect(
            card.x,
            `Mulligan ${viewport.name} ${theme}: card ${index} after the previous one`,
          ).toBeGreaterThan(previous.x + previous.width - 1);
        }
      }
      const expected =
        viewport.width === 390
          ? { width: 77, height: 108 }
          : viewport.width === 360
            ? { width: 69, height: 98 }
            : null;
      if (expected !== null) {
        expect(
          Math.abs(sizes.cards[0]!.width - expected.width),
          `Mulligan ${viewport.name} ${theme}: card width`,
        ).toBeLessThanOrEqual(2);
        expect(
          Math.abs(sizes.cards[0]!.height - expected.height),
          `Mulligan ${viewport.name} ${theme}: card height`,
        ).toBeLessThanOrEqual(3);
      }
      await testInfo.attach(`mulligan-${viewport.name}-${theme}.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
  }
});

test("board: Trash com 5 cartas reais é o topo (modal/portal), inerte, rola interno e fecha em todos os viewports/temas (#1080)", async ({
  page,
}, testInfo) => {
  void testInfo;
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reachTrashWithFiveCards(page);
  const trigger = page.locator('[data-pile="trash"][aria-label^="You: Trash,"]');
  await expect(trigger).toHaveAttribute("aria-label", /5 cards/);

  for (const viewport of OVERLAY_VIEWPORTS) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await trigger.click();
      const viewer = page.locator('[data-testid="pile-viewer"]');
      await expect(viewer).toBeVisible();
      await expect(viewer).toHaveAttribute("role", "dialog");
      await expect(viewer).toContainText("Trash · 5 cards");
      await expect(viewer.getByRole("img")).toHaveCount(5);
      const audit = await assertOverlay(page, {
        name: `Trash ${viewport.name} ${theme}`,
        root: '[data-testid="pile-viewer"]',
        panel: '[data-testid="pile-viewer"]',
        dialog: '[data-testid="pile-viewer"]',
        actions: ["Close Trash"],
        modal: true,
        requireInert: true,
      });
      expect(
        audit.chromeViolations,
        `Trash ${viewport.name} ${theme}: chrome/markers above list`,
      ).toEqual([]);
      await viewer.getByRole("button", { name: "Close Trash" }).click();
      await expect(viewer).toHaveCount(0);
      const restored = await page.evaluate(() => {
        const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
        const box = header.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {
          inert: header.closest("[inert]") !== null,
          ariaHidden: header.closest('[aria-hidden="true"]') !== null,
          headerHit: hit !== null && (hit === header || header.contains(hit)),
        };
      });
      expect(restored, `Trash ${viewport.name} ${theme}: board restored`).toEqual({
        inert: false,
        ariaHidden: false,
        headerHit: true,
      });
      await expect(trigger, `Trash ${viewport.name} ${theme}: focus restored`).toBeFocused();
    }
  }
});

test("board: Trash em 390x844 fica acima do aviso do bot (#1076)", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reachTrashWithFiveCards(page);
  const trigger = page.locator('[data-pile="trash"][aria-label^="You: Trash,"]');
  await expect(trigger).toHaveAttribute("aria-label", /5 cards/);
  for (const theme of OVERLAY_THEMES) {
    await resizeAndTheme(page, { width: 390, height: 844 }, theme);
    // Portrait keeps the bot line in the bottom strip (#774): the toast is in
    // the DOM but hidden, so it cannot cover the board or the target toast.
    if ((await page.getByTestId("log-toast").count()) === 0) await endTurn(page);
    await expect(page.getByTestId("log-toast")).toBeHidden();
    await expect(page.getByTestId("bot-status")).toBeVisible();
    await trigger.click();
    const viewer = page.locator('[data-testid="pile-viewer"]');
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("Trash · 5 cards");
    await assertOverlay(page, {
      name: `Trash 390x844 ${theme} over bot status`,
      root: '[data-testid="pile-viewer"]',
      panel: '[data-testid="pile-viewer"]',
      dialog: '[data-testid="pile-viewer"]',
      actions: ["Close Trash"],
      modal: true,
      requireInert: true,
    });
    await viewer.getByRole("button", { name: "Close Trash" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

test("board: Trash em paisagem 844x390 fica acima do aviso do bot (#1076)", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reachTrashWithFiveCards(page);
  const trigger = page.locator('[data-pile="trash"][aria-label^="You: Trash,"]');
  await expect(trigger).toHaveAttribute("aria-label", /5 cards/);
  for (const theme of OVERLAY_THEMES) {
    await resizeAndTheme(page, { width: 844, height: 390 }, theme);
    // Landing the bot action leaves the log toast in the DOM, hidden in
    // landscape (the text is announced by the live region and stays in the Log).
    if ((await page.getByTestId("log-toast").count()) === 0) await endTurn(page);
    await expect(page.getByTestId("log-toast")).toBeHidden();
    await trigger.click();
    const viewer = page.locator('[data-testid="pile-viewer"]');
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("Trash · 5 cards");
    await assertOverlay(page, {
      name: `Trash 844x390 ${theme} over toast`,
      root: '[data-testid="pile-viewer"]',
      panel: '[data-testid="pile-viewer"]',
      dialog: '[data-testid="pile-viewer"]',
      actions: ["Close Trash"],
      modal: true,
      requireInert: true,
    });
    await viewer.getByRole("button", { name: "Close Trash" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

test("board: hot-seat Main Deck revelado é um pile viewer topmost e fecha (#1080)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await page.goto("/practice?scenario=main-phase");
      await expect(page.getByTestId("match-table")).toBeVisible();
      await openSetup(page);
      await page.getByLabel("Reveal the opponent's hand and deck").check();
      await page.keyboard.press("Escape");
      await expect(page.locator("#practice-setup")).toHaveCount(0);
      const trigger = page.locator('[data-pile="main-deck"][aria-label^="Opponent: Main Deck"]');
      await trigger.click();
      const viewer = page.locator('[data-testid="pile-viewer"]');
      await expect(viewer).toBeVisible();
      await expect(viewer).toContainText("Main Deck · 16 cards");
      const list = viewer.getByRole("list", { name: "Opponent: Main Deck, top first" });
      await expect(list.getByRole("listitem").first()).toBeVisible();
      await assertOverlay(page, {
        name: `Main Deck ${viewport.name} ${theme}`,
        root: '[data-testid="pile-viewer"]',
        panel: '[data-testid="pile-viewer"]',
        dialog: '[data-testid="pile-viewer"]',
        actions: ["Close Main Deck"],
        modal: true,
        requireInert: true,
      });
      const stacking = await page.evaluate(() => {
        const dialog = document.querySelector<HTMLElement>('[data-testid="pile-viewer"]');
        const backdrop = dialog?.parentElement ?? null;
        const field = document.querySelector<HTMLElement>('[data-area="field"]');
        if (dialog === null || field === null) return null;
        const dialogBox = dialog.getBoundingClientRect();
        const fieldBox = field.getBoundingClientRect();
        const center = document.elementFromPoint(
          dialogBox.x + dialogBox.width / 2,
          dialogBox.y + dialogBox.height / 2,
        );
        const fieldCenter = document.elementFromPoint(
          Math.max(0, Math.min(innerWidth - 1, fieldBox.x + fieldBox.width / 2)),
          Math.max(0, Math.min(innerHeight - 1, fieldBox.y + fieldBox.height / 2)),
        );
        return {
          viewerCenterTopmost: center !== null && (center === dialog || dialog.contains(center)),
          fieldInert: field.closest("[inert]") !== null,
          fieldAriaHidden: field.closest('[aria-hidden="true"]') !== null,
          fieldCenterCovered:
            fieldCenter !== null &&
            (fieldCenter === backdrop ||
              (backdrop?.contains(fieldCenter) ?? false) ||
              fieldCenter === dialog ||
              dialog.contains(fieldCenter)),
          overflowX: document.documentElement.scrollWidth - innerWidth,
          overflowY: document.documentElement.scrollHeight - innerHeight,
        };
      });
      expect(stacking, `Main Deck ${viewport.name} ${theme}: battlefield under viewer`).toEqual({
        viewerCenterTopmost: true,
        fieldInert: true,
        fieldAriaHidden: true,
        fieldCenterCovered: true,
        overflowX: 0,
        overflowY: 0,
      });
      await viewer.getByRole("button", { name: "Close Main Deck" }).click();
      await expect(viewer).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test("board: Menu, Log e Help ficam no topo, contidos no viewport e devolvem o foco", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      const mobile = viewport.width < 900;

      // Menu (só no celular/paisagem): todos os itens dentro do viewport, >=44px e clicáveis.
      if (mobile) {
        await page.getByTestId("match-menu-toggle").click();
        const menu = page.locator('#match-menu[data-open="true"]');
        await expect(menu).toBeVisible();
        const audit = await assertOverlay(page, {
          name: `Menu ${viewport.name} ${theme}`,
          root: '#match-menu[data-open="true"]',
          panel: '#match-menu[data-open="true"]',
          actions: ["Help", "Log", "Setup", "Concede"],
          modal: false,
        });
        expect(audit.actions.every((action) => action.inViewport && action.hit)).toBe(true);
        await page.getByTestId("match-menu-toggle").click();
        await expect(page.getByTestId("match-menu-toggle")).toHaveAttribute(
          "aria-expanded",
          "false",
        );
      }

      // Log: sheet/drawer do turno (só onde é sheet; no desktop é painel lateral fixo).
      if (mobile) {
        const logButton = page.getByRole("button", { name: "Board log" });
        if (await logButton.isVisible().catch(() => false)) await logButton.click();
        else await clickHeaderButton(page, "Log");
        const log = page.locator('[data-testid="log-section"][data-open="true"]');
        await expect(log).toBeVisible();
        const audit = await assertOverlay(page, {
          name: `Log ${viewport.name} ${theme}`,
          root: '[data-testid="log-section"][data-open="true"]',
          panel: '[data-testid="log-section"][data-open="true"]',
          actions: ["Close log"],
          modal: false,
        });
        expect(audit.actions[0]?.hit, `Log ${viewport.name} ${theme}: Close log hit`).toBe(true);
        await log.getByRole("button", { name: "Close log" }).click();
        await expect(page.locator('[data-testid="log-section"][data-open="true"]')).toHaveCount(0);
      }

      // Help: overlay modal com callouts, fundo coberto, foco preso, 44px e Escape.
      const opener = mobile
        ? page.getByRole("button", { name: "Board help" })
        : page.getByTestId("match-header").getByRole("button", { name: "Help" });
      await expect(opener).toBeVisible();
      await opener.focus();
      await openHelp(page);
      await assertOverlay(page, {
        name: `Help ${viewport.name} ${theme}`,
        root: '[data-testid="help-overlay"]',
        panel: '[data-testid="help-panel"]',
        actions: ["Close help", "Glossary", "Replay tips"],
        modal: true,
      });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("help-overlay")).toHaveCount(0);
      await expect.poll(() => activeIsVisibleControl(page)).toBe(true);
      await expect(opener).toBeFocused();
    }
  }
});

test("board: Concede confirm cabe no viewport em todos os viewports/temas e devolve o foco (#1187)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await clickHeaderButton(page, "Concede");
      const confirm = page.getByRole("dialog", { name: "Confirm concede" });
      await expect(confirm, `${viewport.name} ${theme}: confirm visible`).toBeVisible();
      const audit = await assertOverlay(page, {
        name: `Concede confirm ${viewport.name} ${theme}`,
        root: '[data-testid="concede-confirm"]',
        panel: '[data-testid="concede-confirm"]',
        actions: ["Keep playing", "Concede game"],
        modal: true,
        requireInert: true,
      });
      expect(audit.box, `${viewport.name} ${theme}: confirm box`).not.toBeNull();
      // The whole card, padding included, stays inside any scroll container
      // (the header menu on phones) instead of being cut at its edge.
      const clippedBy = await confirm.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const clipped: string[] = [];
        let ancestor = element.parentElement;
        while (ancestor !== null) {
          const style = getComputedStyle(ancestor);
          if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
            const box = ancestor.getBoundingClientRect();
            if (
              rect.top < box.top - 1 ||
              rect.bottom > box.bottom + 1 ||
              rect.left < box.left - 1 ||
              rect.right > box.right + 1
            ) {
              clipped.push(ancestor.id || ancestor.className || ancestor.tagName);
            }
          }
          ancestor = ancestor.parentElement;
        }
        return clipped;
      });
      expect(clippedBy, `${viewport.name} ${theme}: card cut by scroll container`).toEqual([]);
      // Phones keep the card clear of the fixed header and icon rail.
      if (viewport.width < 900) {
        const overlapping = await confirm.evaluate((element) => {
          const card = element.getBoundingClientRect();
          return ["match-header", "board-rail", "board-icons"].flatMap((testId) => {
            const other = document.querySelector(`[data-testid="${testId}"]`);
            if (other === null) return [];
            const box = other.getBoundingClientRect();
            const overlap =
              Math.min(card.right, box.right) - Math.max(card.left, box.left) > 0.5 &&
              Math.min(card.bottom, box.bottom) - Math.max(card.top, box.top) > 0.5;
            return overlap ? [testId] : [];
          });
        });
        expect(overlapping, `${viewport.name} ${theme}: card over header/rail`).toEqual([]);
      }
      await confirm.getByRole("button", { name: "Keep playing" }).click();
      await expect(confirm, `${viewport.name} ${theme}: Keep playing closes`).toHaveCount(0);
      await expect(
        page.getByTestId("match-header").getByRole("button", { name: "Concede", exact: true }),
        `${viewport.name} ${theme}: focus back on Concede`,
      ).toBeFocused();
    }
  }
});

test("board: action bar de Confirm play/View card abre, é topmost, >=44px e o zoom fecha com foco", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  const keeper = handCard(page, "Clockwork Keeper");
  await expect(keeper).toBeVisible();

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await page.keyboard.press("Escape");
      const card = handCard(page, "Clockwork Keeper");
      await card.click();
      const bar = page.getByTestId("play-action");
      await expect(bar).toBeVisible();
      await page.waitForTimeout(250);
      await assertOverlay(page, {
        name: `Play action ${viewport.name} ${theme}`,
        root: '[data-testid="play-action"]',
        panel: '[data-testid="play-action"]',
        actions: ["Confirm play", "Cancel"],
        modal: false,
      });

      // Zoom de carta pelo View card: dialog modal, Close 44px, foco preso e Esc devolve ao botão.
      const view = bar.getByRole("button", { name: "View card" });
      const hasView = await view.isVisible().catch(() => false);
      if (testInfo.project.name === "desktop") {
        expect(hasView, "desktop action bar keeps View card").toBe(true);
      }
      if (hasView) {
        await clickCentre(view);
        const dialog = page.getByTestId("card-preview-backdrop");
        await expect(dialog).toBeVisible();
        await assertOverlay(page, {
          name: `Card preview ${viewport.name} ${theme}`,
          root: '[data-testid="card-preview-backdrop"]',
          panel: '[data-testid="card-preview"]',
          dialog: '[data-testid="card-preview-backdrop"]',
          actions: ["Close preview"],
          allowOutsidePanel: ["Close preview"],
          modal: true,
        });
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await expect(view).toBeFocused();
      }
      await bar.getByRole("button", { name: "Cancel" }).click();
      await expect(bar).toHaveCount(0);
    }
  }
});

test("board: Play here do battlefield lotado é topmost, >=44px e conclui a jogada em todos os viewports/temas (#1078)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await page.goto("/practice?scenario=crowded-field-1078");
      await expect(page.getByTestId("match-table")).toBeVisible();
      await page
        .getByRole("list", { name: "Cards in your hand" })
        .getByRole("button", { name: /^Select Sneaky Deckhand/ })
        .click();
      const here = page.getByRole("button", { name: "Play here: Bandle Scouts' Academy" });
      await expect(here).toBeVisible();
      const layout = await here.evaluate((el) => {
        const button = el as HTMLButtonElement;
        const rect = button.getBoundingClientRect();
        const label = button.querySelector("span")!.getBoundingClientRect();
        const field = button.closest('[data-area="battlefield"]')!;
        const center = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        const labelHit = document.elementFromPoint(
          label.left + label.width / 2,
          label.top + label.height / 2,
        );
        return {
          width: rect.width,
          height: rect.height,
          centerSelf: center !== null && (center === button || button.contains(center)),
          labelSelf: labelHit !== null && (labelHit === button || button.contains(labelHit)),
          units: field.querySelectorAll("[data-card-id]").length,
          recruits: field.querySelectorAll('[role="img"][aria-label^="Recruit,"]').length,
        };
      });
      expect(layout.width, `${viewport.name} ${theme}: width`).toBeGreaterThanOrEqual(44);
      expect(layout.height, `${viewport.name} ${theme}: height`).toBeGreaterThanOrEqual(44);
      expect(layout.units, `${viewport.name} ${theme}: crowded battlefield`).toBeGreaterThanOrEqual(
        9,
      );
      expect(layout.recruits, `${viewport.name} ${theme}: Recruit x4`).toBe(4);
      expect(layout.centerSelf, `${viewport.name} ${theme}: centre topmost`).toBe(true);
      expect(layout.labelSelf, `${viewport.name} ${theme}: label topmost`).toBe(true);
      await clickCentre(here);
      await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(0);
      await expect(page.locator("[data-play]")).toHaveCount(0);
      await expect(
        page
          .getByRole("region", { name: "Battlefield Bandle Scouts' Academy" })
          .getByRole("img", { name: /^Sneaky Deckhand/ }),
      ).toHaveCount(3);
      const overflow = await page.evaluate(
        () => document.scrollingElement!.scrollWidth - innerWidth,
      );
      expect(overflow, `${viewport.name} ${theme}: horizontal overflow`).toBeLessThanOrEqual(0);
    }
  }
});

test("board: no touch a action bar mantém View card >=44px e abre o zoom (#1045)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "touch path");
  await page.setViewportSize({ width: 390, height: 844 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await handCard(page, "Clockwork Keeper").click();
  const bar = page.getByTestId("play-action");
  await expect(bar).toBeVisible();
  await page.waitForTimeout(300);
  const view = bar.getByRole("button", { name: "View card" });
  await expect(view).toBeVisible();
  const box = (await view.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await clickCentre(view);
  await expect(page.getByTestId("card-preview-backdrop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-preview-backdrop")).toHaveCount(0);
  await expect(view).toBeFocused();
});

test("board: assign damage 12 (combate real) fica contido, inerte, e Confirm aplica o dano", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reachCombatDamageAssignment(page);

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await expect(page.getByTestId("decision")).toHaveAttribute("data-modal", "true");
      await expect(page.getByTestId("decision")).not.toHaveAttribute("aria-modal", "true");
      const label = `Assign damage ${viewport.name} ${theme}`;
      await assertOverlay(page, {
        name: label,
        root: '[data-testid="decision"]',
        panel: '[data-testid="decision"]',
        dialog: '[data-testid="decision"]',
        actions: ["Auto-assign", "Confirm damage"],
        modal: false,
        requireDialogRole: false,
        allowBackground: [...LIVE_DECISION_BACKGROUND],
      });
      await expectDecisionFieldState(page, { live: false, label });
      await expectDecisionChromeLive(page, label);
      await expectPanelControlsHit(page, label);
    }
  }

  await resizeAndTheme(page, { width: 390, height: 844 }, "dark");
  const form = page.getByRole("form", { name: "Assign combat damage" });
  await clickCentre(form.getByTestId("auto-assign"));
  await expect(form.getByTestId("damage-assigned")).toHaveText("Assigned 12 of 12");
  await expect(form.getByTestId("damage-problem")).toContainText("Ready to confirm");
  await expect(form.getByRole("button", { name: "Confirm damage" })).toBeEnabled();
  const seq = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await clickCentre(form.getByRole("button", { name: "Confirm damage" }));
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId("decision")).not.toContainText("Assign 12 damage among");
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .toBeGreaterThan(seq);
});

test("board: orderItems com 5 itens reais mantém topo/rodapé visíveis, rola interno e ordena", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const count = await reachLongOrderItems(page);
  expect(count).toBeGreaterThanOrEqual(4);

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await expect(page.getByTestId("decision")).toHaveAttribute("data-modal", "true");
      await expect(page.getByTestId("decision")).not.toHaveAttribute("aria-modal", "true");
      const audit = await assertOverlay(page, {
        name: `Order items ${viewport.name} ${theme}`,
        root: '[data-testid="decision"]',
        panel: '[data-testid="decision"]',
        dialog: '[data-testid="decision"]',
        actions: ["Confirm order"],
        modal: false,
        requireDialogRole: false,
        allowBackground: [...LIVE_DECISION_BACKGROUND],
        skipTargets: true,
      });
      // Botões rotativos (↑/↓) e controle do topo continuam dentro do sheet/viewport.
      const controls = await page
        .getByTestId("decision")
        .locator("button")
        .evaluateAll((buttons) =>
          buttons
            .filter((button) => {
              const r = button.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            })
            .map((button) => {
              const r = button.getBoundingClientRect();
              return {
                label: (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
                w: r.width,
                h: r.height,
                inViewport:
                  r.x >= -1 &&
                  r.y >= -1 &&
                  r.right <= innerWidth + 1 &&
                  r.bottom <= innerHeight + 1,
              };
            }),
        );
      for (const control of controls) {
        if (/^Move .* (up|down)$/.test(control.label)) {
          // Os itens fora da área visível só precisam caber na lista que rola internamente.
          expect(
            control.w,
            `${viewport.name} ${theme}: ${control.label} width`,
          ).toBeGreaterThanOrEqual(44);
          expect(
            control.h,
            `${viewport.name} ${theme}: ${control.label} height`,
          ).toBeGreaterThanOrEqual(44);
        } else {
          expect(
            control.inViewport,
            `${viewport.name} ${theme}: ${control.label} in viewport`,
          ).toBe(true);
          expect(
            control.w,
            `${viewport.name} ${theme}: ${control.label} width`,
          ).toBeGreaterThanOrEqual(44);
          expect(
            control.h,
            `${viewport.name} ${theme}: ${control.label} height`,
          ).toBeGreaterThanOrEqual(44);
        }
      }
      const list = page.getByTestId("decision").getByRole("list", { name: "Items in order" });
      const scroll = await list.evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        overflowY: getComputedStyle(el).overflowY,
      }));
      if (scroll.scrollHeight > scroll.clientHeight + 1) {
        expect(
          audit.actionsVisibleAfterScroll,
          `${viewport.name} ${theme}: Confirm order after list scroll`,
        ).toBe(true);
        expect(
          ["auto", "scroll"].includes(scroll.overflowY),
          `${viewport.name} ${theme}: list scrolls internally`,
        ).toBe(true);
      }
    }
  }

  await resizeAndTheme(page, { width: 390, height: 844 }, "dark");
  const list = page.getByTestId("decision").getByRole("list", { name: "Items in order" });
  const rows = list.getByRole("listitem");
  const before = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  await rows
    .first()
    .getByRole("button", { name: / down$/ })
    .click();
  await expect
    .poll(async () => (await rows.first().innerText()).replace(/\s+/g, " ").trim())
    .not.toBe(before[0]);
  const seq = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await clickCentre(page.getByTestId("decision").getByRole("button", { name: "Confirm order" }));
  await expect(page.getByTestId("decision")).not.toContainText("Put the items in order.");
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .toBeGreaterThan(seq);
});

test("board: painéis de decisão distribute e chooseObjects cabem no modal (scenario determinístico)", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  for (const scenario of ["decision-distribute", "decision-choose-objects"] as const) {
    for (const viewport of viewportsFor(testInfo)) {
      for (const theme of OVERLAY_THEMES) {
        await resizeAndTheme(page, viewport, theme);
        await page.goto(`/practice?scenario=${scenario}`);
        const decision = page.getByTestId("decision");
        await expect(decision).toBeVisible();
        await expect(decision).toHaveAttribute("data-modal", "true");
        await expect(decision).not.toHaveAttribute("aria-modal", "true");
        const allowBackground = [
          ...LIVE_DECISION_BACKGROUND,
          ...(scenario === "decision-choose-objects" ? ['[data-area="field"]'] : []),
        ];
        const label = `${scenario} ${viewport.name} ${theme}`;
        await assertOverlay(page, {
          name: label,
          root: '[data-testid="decision"]',
          panel: '[data-testid="decision"]',
          dialog: '[data-testid="decision"]',
          actions: ["Confirm"],
          modal: false,
          requireDialogRole: false,
          allowBackground,
        });
        await expectDecisionFieldState(page, {
          live: scenario === "decision-choose-objects",
          label,
        });
        await expectDecisionChromeLive(page, label);
        await expectPanelControlsHit(page, label);
      }
    }
  }
});

test("board: resultado da partida é overlay topmost com ações >=44px e rematch muda a seed", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await clickHeaderButton(page, "Concede");
  const confirm = page.getByRole("button", { name: "Concede game" });
  await expect(confirm).toBeVisible();
  await confirm.click();
  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await expect(result).toBeVisible();
      const audit = await assertOverlay(page, {
        name: `Result ${viewport.name} ${theme}`,
        root: '[data-testid="game-result"]',
        panel: '[data-testid="game-result"]',
        actions: ["View board", "New game", "Replay same shuffle", "Change deck", "Back to Play"],
        modal: false,
        allowPageScroll: false,
      });
      expect(audit.box, `Result ${viewport.name} ${theme}: box`).not.toBeNull();
    }
  }

  await resizeAndTheme(page, { width: 390, height: 844 }, "dark");
  const before = new URL(page.url()).searchParams.get("seed");
  await clickCentre(result.getByRole("button", { name: "New game" }));
  await expect.poll(async () => new URL(page.url()).searchParams.get("seed")).not.toBe(before);
});

test("board: resultado expõe role dialog/aria-modal e mantém foco/board inerte (#1036)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();
  const audit = await assertOverlay(page, {
    name: `Result ARIA ${testInfo.project.name}`,
    root: '[data-testid="game-result"]',
    panel: '[data-testid="game-result"]',
    actions: ["View board", "New game"],
    modal: true,
    requireDialogRole: true,
    allowPageScroll: false,
  });
  expect(audit.ariaModal).toBe("true");
  await expect(page.locator('[data-area="field"]')).toHaveAttribute("inert", "");
});
