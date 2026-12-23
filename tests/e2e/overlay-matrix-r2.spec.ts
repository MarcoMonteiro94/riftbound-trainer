import { expect, test, type Page } from "@playwright/test";
import { handCard, regionCards, startMatch } from "../../scripts/play/driver";
import { clickHeaderButton } from "./helpers";
import {
  OVERLAY_THEMES,
  assertAutoPayChip,
  assertAutoPayHidden,
  assertConfirmSurface,
  assertFloatingToast,
  assertOverlay,
  assertSetupStep,
  clickCentre,
  overlayViewportsFor,
  resizeAndTheme,
} from "./support/overlay-matrix";
import { reachGarenTargetToast, reachPredictChooseObjects } from "./support/overlay-fixtures";
import {
  LIVE_DECISION_BACKGROUND,
  expectDecisionChromeLive,
  expectDecisionFieldState,
} from "./support/decision-center";

const decision = (page: Page) => page.getByTestId("decision");
const chainAction = (page: Page) => page.getByTestId("chain-action");

/** Zero scroll de página (horizontal e vertical), como nos layouts do board. */
async function noPageScroll(page: Page, label: string): Promise<void> {
  const size = await page.evaluate(() => ({
    width: document.scrollingElement!.scrollWidth,
    height: document.scrollingElement!.scrollHeight,
    innerWidth: innerWidth,
    innerHeight: innerHeight,
  }));
  expect(size.width, `${label}: horizontal scroll`).toBeLessThanOrEqual(size.innerWidth + 1);
  expect(size.height, `${label}: vertical scroll`).toBeLessThanOrEqual(size.innerHeight + 1);
}

/** Encosta na mão e escolhe Punch First de novo depois do Cancel (jogada real). */
async function reopenPunchFirst(page: Page): Promise<void> {
  const card = handCard(page, "Punch First");
  await expect(card).toBeEnabled();
  await card.click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  const autoPay = page.getByRole("button", { name: /Auto pay for Punch First/ });
  if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
  await expect(page.getByTestId("target-toast")).toBeVisible();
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

test("board: target toast real do Punch First fica contido, 44px, hit e Cancel restaura mão/mesa", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // #1285: this test reads the target arrow and the held Punch First on the Chain; turn Auto
  // resolve off only here so the interface under test stays open.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "false"),
  );
  await reachGarenTargetToast(page);
  const hand = page.getByRole("list", { name: "Cards in your hand" });
  const boardBefore = await regionCards(page, "Battlefield Bandle Scouts' Academy");

  const combos = overlayViewportsFor(testInfo).flatMap((viewport) =>
    OVERLAY_THEMES.map((theme) => ({ viewport, theme })),
  );
  for (let index = 0; index < combos.length; index += 1) {
    const { viewport, theme } = combos[index]!;
    await resizeAndTheme(page, viewport, theme);
    const at = `${viewport.name} ${theme}`;
    await expect(page.getByTestId("target-toast"), at).toBeVisible();
    const audit = await assertFloatingToast(page, {
      name: `Target toast real ${at}`,
      actions: ["Cancel"],
      lineClamp: 2,
    });
    await expect(page.locator('[data-pick="eligible"]').first(), at).toBeVisible();
    const picks = await page.locator('[data-pick="eligible"]').evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return {
          width: rect.width,
          height: rect.height,
          hitSelf: hit !== null && (hit === element || element.contains(hit)),
        };
      }),
    );
    expect(picks.length, `${at}: legal targets`).toBeGreaterThan(0);
    for (const pick of picks) {
      expect(pick.width, `${at}: target width`).toBeGreaterThanOrEqual(40);
      expect(pick.height, `${at}: target height`).toBeGreaterThanOrEqual(40);
      expect(pick.hitSelf, `${at}: target clickable`).toBe(true);
    }
    await testInfo.attach(`target-toast-real-${viewport.name}-${theme}.json`, {
      body: JSON.stringify(audit, null, 2),
      contentType: "application/json",
    });

    await clickCentre(page.getByTestId("target-toast").getByRole("button", { name: "Cancel" }));
    await expect(page.getByTestId("target-toast"), `${at}: Cancel closes toast`).toHaveCount(0);
    await expect(
      hand.getByRole("img", { name: /Punch First/ }),
      `${at}: hand restored`,
    ).toHaveCount(1);
    expect(await regionCards(page, "Battlefield Bandle Scouts' Academy"), `${at}: board`).toEqual(
      boardBefore,
    );
    await expect(page.locator("[data-pick]"), `${at}: picks cleared`).toHaveCount(0);
    await noPageScroll(page, `${at}: after cancel`);
    if (index < combos.length - 1) await reopenPunchFirst(page);
  }

  // Depois do cancel, a jogada real termina: Punch First escolhe Garen e vai à Chain.
  await reopenPunchFirst(page);
  await page
    .getByRole("button", { name: /^Choose Garen - Rugged/ })
    .first()
    .click();
  await expect(page.getByTestId("target-toast")).toHaveCount(0);
  await expect(page.getByTestId("target-arrow")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
  ).toContainText("Punch First");
  await expect(chainAction(page)).not.toHaveText("End Turn");
});

test("board: target toast só-amigos usa layout do cenário e cobre warning/Confirm/Cancel em 4 viewports × dark/light", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  // A variante só-amigos usa `scenario=disintegrate-friendlies` apenas como layout
  // (não é prova de regra): o caminho real de Punch First prova o toast normal acima.
  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await page.goto("/practice?scenario=disintegrate-friendlies");
      await resizeAndTheme(page, viewport, theme);
      await expect(page.getByTestId("match-table"), at).toBeVisible();
      const hand = page.getByRole("list", { name: "Cards in your hand" });
      const disintegrateInHand = await hand.getByRole("img", { name: /Disintegrate/ }).count();
      await page
        .getByRole("button", { name: /^Select Disintegrate/ })
        .first()
        .click();
      await page.getByRole("button", { name: "Confirm play" }).click();
      const toast = page.getByTestId("target-toast");
      await expect(toast, at).toBeVisible();
      await expect(toast, at).toHaveAttribute("data-only-friendly", "true");
      await expect(page.getByTestId("target-toast-warning"), at).toHaveText(
        "No enemy targets: only friendly targets are legal.",
      );
      const audit = await assertFloatingToast(page, {
        name: `Target toast friendly ${at}`,
        actions: ["Confirm target", "Cancel"],
        lineClamp: 3,
      });
      const confirm = toast.getByRole("button", { name: "Confirm target" });
      await expect(confirm, at).toBeDisabled();
      await testInfo.attach(`target-toast-friendly-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(audit, null, 2),
        contentType: "application/json",
      });

      // Cancel restaura a mão e a mesa.
      await clickCentre(toast.getByRole("button", { name: "Cancel" }));
      await expect(toast, `${at}: Cancel closes toast`).toHaveCount(0);
      await expect(
        hand.getByRole("img", { name: /Disintegrate/ }),
        `${at}: hand restored`,
      ).toHaveCount(disintegrateInHand);
      await expect(page.locator("[data-pick]"), `${at}: picks cleared`).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
        `${at}: chain empty`,
      ).toContainText("Nothing on the chain.");
      await noPageScroll(page, `${at}: after cancel`);

      // Reabre, escolhe o alvo amigo e confirma (segundo clique).
      await page
        .getByRole("button", { name: /^Select Disintegrate/ })
        .first()
        .click();
      await page.getByRole("button", { name: "Confirm play" }).click();
      await expect(toast, `${at}: reopened`).toBeVisible();
      await page.locator('[data-pick="eligible"]').first().click();
      await expect(page.locator('[data-pick="chosen"]'), `${at}: chosen target`).toHaveCount(1);
      await expect(confirm, at).toBeEnabled();
      await clickCentre(confirm);
      await expect(toast, `${at}: Confirm target closes toast`).toHaveCount(0);
      await expect(page.locator("[data-pick]"), `${at}: picks cleared`).toHaveCount(0);
      await expect(page.getByTestId("target-arrow"), `${at}: arrow`).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
        `${at}: chain has Disintegrate`,
      ).toContainText("Disintegrate");
      await noPageScroll(page, `${at}: after confirm`);
    }
  }
});

test("board: Auto pay chip no desktop é 44px/hit/visível, conclui a jogada; some em <900px e no ponteiro coarse", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const mobileProject = testInfo.project.name === "mobile";
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  if (!mobileProject) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, { width: 1440, height: 900 }, theme);
      const card = handCard(page, "Clockwork Keeper");
      await card.hover();
      await expect(
        page.getByRole("button", { name: "Auto pay for Clockwork Keeper" }),
        `hover ${theme}: chip appears`,
      ).toHaveCSS("opacity", "1");
      const hoverAudit = await assertAutoPayChip(
        page,
        "Clockwork Keeper",
        `Auto pay hover ${theme}`,
      );
      await testInfo.attach(`autopay-hover-${theme}.json`, {
        body: JSON.stringify(hoverAudit, null, 2),
        contentType: "application/json",
      });

      // Seleção: a action bar abre e o chip continua no topo/hit-testável.
      await card.click();
      const bar = page.getByTestId("play-action");
      await expect(bar, `selected ${theme}: action bar`).toBeVisible();
      const selectedAudit = await assertAutoPayChip(
        page,
        "Clockwork Keeper",
        `Auto pay selected ${theme}`,
      );
      await testInfo.attach(`autopay-selected-${theme}.json`, {
        body: JSON.stringify(selectedAudit, null, 2),
        contentType: "application/json",
      });
      await bar.getByRole("button", { name: "Cancel" }).click();
      await expect(bar).toHaveCount(0);
      await page.mouse.move(10, 10);
    }

    // Clique real no chip conclui a jogada: a carta sai da mão.
    await resizeAndTheme(page, { width: 1440, height: 900 }, "dark");
    const card = handCard(page, "Clockwork Keeper");
    await card.hover();
    const chip = page.getByRole("button", { name: "Auto pay for Clockwork Keeper" });
    await expect(chip).toBeVisible();
    await clickCentre(chip);
    const optionalDecision = decision(page);
    await expect(optionalDecision).toContainText("Pay 2 Energy and 1 Calm Power");
    await optionalDecision.getByRole("button", { name: "No", exact: true }).click();
    await expect(
      page.locator('[data-area="hand"] [aria-label^="Select Clockwork Keeper"]'),
      "Clockwork Keeper left the hand",
    ).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Your Base" })).toContainText("Clockwork Keeper");

    // <900px no desktop (hover:hover): o chip some e a ação é Confirm play.
    await page.evaluate(() => localStorage.removeItem("riftbound.practice.activeMatch"));
    await page.setViewportSize({ width: 390, height: 844 });
    await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
    await resizeAndTheme(page, { width: 390, height: 844 }, "dark");
    const shield = handCard(page, "Clockwork Keeper");
    await shield.hover();
    await assertAutoPayHidden(page, "Clockwork Keeper");
    await shield.click();
    const bar = page.getByTestId("play-action");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "Confirm play" })).toBeVisible();
    await bar.getByRole("button", { name: "Cancel" }).click();
    return;
  }

  // Projeto mobile (ponteiro coarse): inclusive em viewport largo o chip some.
  for (const viewport of [
    { width: 1440, height: 900, name: "1440x900" },
    { width: 390, height: 844, name: "390x844" },
    { width: 360, height: 740, name: "360x740" },
    { width: 844, height: 390, name: "844x390" },
  ] as const) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);
      const card = handCard(page, "Clockwork Keeper");
      await card.scrollIntoViewIfNeeded().catch(() => {});
      await assertAutoPayHidden(page, "Clockwork Keeper");
      await card.click();
      const bar = page.getByTestId("play-action");
      await expect(bar, `${at}: action bar`).toBeVisible();
      await expect(
        bar.getByRole("button", { name: "Confirm play" }),
        `${at}: Confirm play`,
      ).toBeVisible();
      await assertAutoPayHidden(page, "Clockwork Keeper");
      await bar.getByRole("button", { name: "Cancel" }).click();
      await expect(bar, `${at}: bar closed`).toHaveCount(0);
    }
  }

  // No mobile o Confirm play conclui a jogada.
  await resizeAndTheme(page, { width: 390, height: 844 }, "dark");
  const card = handCard(page, "Clockwork Keeper");
  await card.click();
  await page.getByTestId("play-action").getByRole("button", { name: "Confirm play" }).click();
  const optionalDecision = decision(page);
  await expect(optionalDecision).toContainText("Pay 2 Energy and 1 Calm Power");
  await optionalDecision.getByRole("button", { name: "No", exact: true }).click();
  await expect(
    page.locator('[data-area="hand"] [aria-label^="Select Clockwork Keeper"]'),
  ).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your Base" })).toContainText("Clockwork Keeper");
});

test("board: etapas do setup interativo (seed 3) cabem sem scroll e com controles 44px/hit em 4 viewports × dark/light", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await page.goto("/practice?seed=3&vs=bot");
      await resizeAndTheme(page, viewport, theme);

      const battlefield = page.getByTestId("battlefield-pick");
      await expect(battlefield, `${at}: battlefield-pick`).toBeVisible();
      await expect(
        battlefield.locator("[data-battlefield-index]"),
        `${at}: 3 battlefields`,
      ).toHaveCount(3);
      const battlefieldAudit = await assertSetupStep(page, {
        name: `Setup battlefield-pick ${at}`,
        root: '[data-testid="battlefield-pick"]',
      });
      await testInfo.attach(`setup-battlefield-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(battlefieldAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(battlefield.locator("[data-battlefield-index]").first());

      const toss = page.getByTestId("turn-order-pick");
      await expect(toss, `${at}: turn-order-pick`).toBeVisible();
      const tossAudit = await assertSetupStep(page, {
        name: `Setup turn-order-pick ${at}`,
        root: '[data-testid="turn-order-pick"]',
        actions: ["Go first", "Go second"],
      });
      await testInfo.attach(`setup-turn-order-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(tossAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(toss.getByRole("button", { name: "Go first" }));

      const mulligan = page.getByTestId("mulligan");
      await expect(mulligan, `${at}: mulligan`).toBeVisible();
      const mulliganAudit = await assertSetupStep(page, {
        name: `Setup mulligan ${at}`,
        root: '[data-testid="mulligan"]',
        actions: ["Keep hand"],
      });
      // Regressão #1185: scrollWidth <= clientWidth no root/painel.
      const mulliganOverflow = await mulligan.evaluate((root) => {
        const panel = root.querySelector<HTMLElement>(".setupCenter") ?? root;
        return {
          root: root.scrollWidth - root.clientWidth,
          panel: panel.scrollWidth - panel.clientWidth,
        };
      });
      expect(mulliganOverflow.root, `${at}: mulligan root overflow (#1185)`).toBeLessThanOrEqual(1);
      expect(mulliganOverflow.panel, `${at}: mulligan panel overflow (#1185)`).toBeLessThanOrEqual(
        1,
      );
      await testInfo.attach(`setup-mulligan-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(mulliganAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(mulligan.getByRole("button", { name: "Keep hand" }));

      const ready = page.getByTestId("ready-to-start");
      await expect(ready, `${at}: ready-to-start`).toBeVisible();
      const readyAudit = await assertSetupStep(page, {
        name: `Setup ready-to-start ${at}`,
        root: '[data-testid="ready-to-start"]',
        actions: ["Start game"],
      });
      await testInfo.attach(`setup-ready-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(readyAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(ready.getByRole("button", { name: "Start game" }));
      await expect(ready, `${at}: Start game closes ready step`).toHaveCount(0);
      // A próxima volta começa um setup novo, não retoma esta partida salva (#600).
      await page.evaluate(() => localStorage.removeItem("riftbound.practice.activeMatch"));
    }
  }
});

test("board: Concede confirm e Leave/Abandon confirm ficam contidos, 44px, foco inicial e retorno (4 viewports × dark/light)", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);

      await clickHeaderButton(page, "Concede");
      const concede = page.locator('[aria-label="Confirm concede"]');
      await expect(concede, `${at}: Concede confirm`).toBeVisible();
      const concedeAudit = await assertConfirmSurface(page, {
        name: `Concede confirm ${at}`,
        root: '[aria-label="Confirm concede"]',
        actions: ["Keep playing", "Concede game"],
        initialFocus: "Keep playing",
      });
      await testInfo.attach(`confirm-concede-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(concedeAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(concede.getByRole("button", { name: "Keep playing" }));
      await expect(concede, `${at}: Keep playing closes`).toHaveCount(0);
      await expect
        .poll(() => activeIsVisibleControl(page), { message: `${at}: focus returns to a control` })
        .toBe(true);
      await expect(
        page.getByTestId("match-header").getByRole("button", { name: "Concede", exact: true }),
        `${at}: focus back on Concede`,
      ).toBeFocused();

      const leave = page
        .getByRole("link", { name: /^(Play|Leave)$/ })
        .filter({ visible: true })
        .first();
      await expect(leave, `${at}: Leave link`).toBeVisible();
      await leave.click();
      const abandon = page.locator('[data-testid="abandon-confirm"]');
      await expect(abandon, `${at}: Abandon confirm`).toBeVisible();
      const abandonAudit = await assertConfirmSurface(page, {
        name: `Abandon confirm ${at}`,
        root: '[data-testid="abandon-confirm"]',
        actions: ["Keep playing", "Leave match"],
        initialFocus: "Keep playing",
      });
      await testInfo.attach(`confirm-abandon-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(abandonAudit, null, 2),
        contentType: "application/json",
      });
      await clickCentre(abandon.getByRole("button", { name: "Keep playing" }));
      await expect(abandon, `${at}: Keep playing closes`).toHaveCount(0);
      await expect
        .poll(() => activeIsVisibleControl(page), { message: `${at}: focus returns` })
        .toBe(true);
      await expect(page, `${at}: stay on practice`).toHaveURL(/\/practice\?/);
    }
  }
});

test("board: Predict 2 real (Scryer's Bloom, Irelia seed 4) abre chooseObjects off-board e orderItems como modal", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reachPredictChooseObjects(page);

  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);
      await expect(decision(page), `${at}: chooseObjects`).toBeVisible();
      await expect(decision(page)).not.toHaveAttribute("aria-modal", "true");
      const audit = await assertOverlay(page, {
        name: `Predict chooseObjects ${at}`,
        root: '[data-testid="decision"]',
        panel: '[data-testid="decision"]',
        dialog: '[data-testid="decision"]',
        actions: ["Confirm"],
        modal: false,
        requireDialogRole: false,
        allowBackground: [...LIVE_DECISION_BACKGROUND],
      });
      await expectDecisionFieldState(page, { live: false, label: `Predict chooseObjects ${at}` });
      await expectDecisionChromeLive(page, `Predict chooseObjects ${at}`);
      await testInfo.attach(`predict-choose-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(audit, null, 2),
        contentType: "application/json",
      });
    }
  }

  await resizeAndTheme(page, overlayViewportsFor(testInfo).at(-1)!, "dark");
  const peekCards = decision(page)
    .getByRole("list", { name: "Looked cards" })
    .locator("li > button[aria-pressed]");
  await expect(peekCards).toHaveCount(2);
  await clickCentre(peekCards.nth(0));
  await clickCentre(peekCards.nth(1));
  await expect(decision(page).getByTestId("objects-counter")).toHaveText("2 of up to 2 chosen");
  await clickCentre(decision(page).getByRole("button", { name: "Confirm", exact: true }));
  await expect(decision(page)).toHaveAttribute("data-decision-kind", "orderItems");

  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);
      await expect(decision(page), `${at}: orderItems`).toBeVisible();
      await expect(decision(page)).not.toHaveAttribute("aria-modal", "true");
      const audit = await assertOverlay(page, {
        name: `Predict orderItems ${at}`,
        root: '[data-testid="decision"]',
        panel: '[data-testid="decision"]',
        dialog: '[data-testid="decision"]',
        actions: ["Confirm order"],
        modal: false,
        requireDialogRole: false,
        allowBackground: [...LIVE_DECISION_BACKGROUND],
      });
      await expectDecisionFieldState(page, { live: false, label: `Predict orderItems ${at}` });
      await expectDecisionChromeLive(page, `Predict orderItems ${at}`);
      await testInfo.attach(`predict-order-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(audit, null, 2),
        contentType: "application/json",
      });
    }
  }

  const rows = decision(page).getByRole("list", { name: "Items in order" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const before = await rows.allInnerTexts();
  await clickCentre(rows.first().getByRole("button", { name: / down$/ }));
  await expect
    .poll(async () => (await rows.allInnerTexts()).join(" | "))
    .not.toBe(before.join(" | "));
  const seq = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await clickCentre(decision(page).getByRole("button", { name: "Confirm order" }));
  await expect(decision(page)).not.toContainText("Put the items in order.");
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .toBeGreaterThan(seq);
  // A mesa foi restaurada depois do modal.
  const restored = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    return {
      inert: main?.hasAttribute("inert") ?? null,
      ariaHidden: main?.getAttribute("aria-hidden") ?? null,
    };
  });
  expect(restored).toEqual({ inert: false, ariaHidden: null });
});

test("board: distribute segue limitado ao cenário de layout (2 alvos, total 3)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "limitação registrada uma vez");
  // #1188: não há receita real de distribute nesta issue; o cenário
  // decision-distribute cobre apenas o layout (2 alvos, total 3). Registrar a
  // limitação explicitamente é o critério de aceite.
  await page.goto("/practice?scenario=decision-distribute");
  await resizeAndTheme(page, { width: 1440, height: 900 }, "dark");
  const sheet = decision(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Split 3 among the targets.");
  await expect(sheet.locator('input[type="number"]')).toHaveCount(2);
  await expect(sheet).not.toHaveAttribute("aria-modal", "true");
  const audit = await assertOverlay(page, {
    name: "Distribute layout (scenario, limitation)",
    root: '[data-testid="decision"]',
    panel: '[data-testid="decision"]',
    dialog: '[data-testid="decision"]',
    actions: ["Confirm"],
    modal: false,
    requireDialogRole: false,
    allowBackground: [...LIVE_DECISION_BACKGROUND],
  });
  await expectDecisionFieldState(page, { live: false, label: "Distribute layout" });
  await expectDecisionChromeLive(page, "Distribute layout");
  expect(audit.box).not.toBeNull();
});

/** #1432: a seta de alvo (fora da mesa) não pode passar por cima de painéis nem do menu. */
async function expectArrowUnderPanel(
  page: Page,
  panelSelector: string,
  label: string,
): Promise<void> {
  const report = await page.evaluate((selector) => {
    const arrow = document.querySelector<SVGSVGElement>('[data-testid="target-arrow"]');
    const panel = document.querySelector<HTMLElement>(selector);
    if (arrow === null || panel === null) return { points: 0, misses: ["missing arrow or panel"] };
    const paths = [...arrow.querySelectorAll<SVGPathElement>("path[marker-end]")];
    for (const path of paths) path.style.pointerEvents = "auto";
    const rect = panel.getBoundingClientRect();
    const hits: { x: number; y: number; tag: string }[] = [];
    let points = 0;
    for (const path of paths) {
      const length = path.getTotalLength();
      for (let i = 1; i < 200; i += 1) {
        const point = path.getPointAtLength((length * i) / 200);
        if (
          point.x < rect.left ||
          point.x > rect.right ||
          point.y < rect.top ||
          point.y > rect.bottom
        ) {
          continue;
        }
        points += 1;
        const hit = document.elementFromPoint(point.x, point.y);
        if (hit === null || !(hit === panel || panel.contains(hit))) {
          hits.push({
            x: Math.round(point.x),
            y: Math.round(point.y),
            tag: hit === null ? "null" : `${hit.tagName}:${hit.getAttribute("class") ?? ""}`,
          });
        }
      }
    }
    return { points, misses: hits };
  }, panelSelector);
  expect(report.points, `${label}: the arrow crosses the panel`).toBeGreaterThan(0);
  expect(report.misses, `${label}: topmost over the arrow inside the panel`).toEqual([]);
}

test("#1432: target arrow stays behind the decision panel in every layout", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets each viewport itself");
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 932, height: 430 },
    { width: 1440, height: 900 },
  ] as const) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=decision-distribute");
    await expect(decision(page), label).toBeVisible();
    await expect(page.getByTestId("target-arrow"), label).toBeVisible();
    await expectArrowUnderPanel(page, '[data-testid="decision"]', `${label} Decision`);
  }
});

test("#1432: target arrow stays behind the phone menu in landscape", async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [{ width: 932, height: 430 }] as const) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=disintegrate-friendlies");
    await expect(page.getByTestId("match-table"), label).toBeVisible();
    await page
      .getByRole("button", { name: /^Select Disintegrate/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    const toast = page.getByTestId("target-toast");
    await expect(toast, label).toBeVisible();
    await page.locator('[data-pick="eligible"]').first().click();
    await clickCentre(toast.getByRole("button", { name: "Confirm target" }));
    await expect(toast, label).toHaveCount(0);
    await expect(page.getByTestId("target-arrow"), label).toBeVisible();
    await page.getByTestId("match-menu-toggle").click();
    const menu = page.locator('#match-menu[data-open="true"]');
    await expect(menu, label).toBeVisible();
    await expectArrowUnderPanel(page, '#match-menu[data-open="true"]', `${label} Menu`);
  }
});
