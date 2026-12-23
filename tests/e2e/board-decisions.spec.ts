import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectDecisionCentred, expectDecisionNotModal } from "./support/decision-center";
import { openMenu, openSetup, useClassicMainButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

// #474 (spec §7, §9): the chain card, the decisions next to the battlefields,
// the top sheet for cards off the board and the setup overlays, in the five
// viewports the game screen must fit with no page scroll.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 915, height: 412 },
  { width: 932, height: 430 },
] as const;

// #1432: wide landscape phones (900+ wide, <=500 tall) use the phone layout too.
const WIDE_LANDSCAPE = [
  { width: 915, height: 412 },
  { width: 932, height: 430 },
  { width: 956, height: 440 },
] as const;

const BOARD_WITHOUT_DECISION = ["large-hand", "showdown", "crowded-field-1078"] as const;

const PROMPT_SCENARIOS = [
  "decision-yes-no",
  "decision-choose-mode",
  "decision-choose-number",
  "decision-choose-name",
  "decision-order-items",
  "decision-distribute",
  "decision-top-or-bottom",
  "decision-choose-option",
  "decision-choose-player",
  "assign-damage",
] as const;

const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    h: window.innerHeight,
    w: window.innerWidth,
  }));
  expect(size.sh, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.h);
  expect(size.sw, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.w);
}

async function expectInViewport(page: Page, locator: Locator, label: string) {
  const box = (await locator.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box, `${label}: on screen`).not.toBeNull();
  expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label}: top edge`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${label}: bottom edge`).toBeLessThanOrEqual(viewport.height + 1);
}

test.describe("board decisions and setup overlays (#474)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(180_000);

  test("a chain of 3 items: side column on desktop, floating card on phones", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=chain-stack");
      const card = chain(page);
      await expect(card).toBeVisible();
      await expectNoPageScroll(page, label);
      await expectInViewport(page, card, `${label} chain`);
      // The state reads whole: no "Closed · …" cut short (PR #486 review, 844x390).
      // #537: the phone card shows the Priority line instead, the state is for screen readers.
      const phone = viewport.width < 900 || viewport.height <= 500;
      const state = page.getByTestId("chain-state");
      await expect(state).toHaveText("Closed · Neutral");
      const shown = phone ? card.getByTestId("chain-priority") : state;
      expect(
        await shown.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        `${label}: chain state truncated`,
      ).toBe(true);
      if (phone) {
        const box = (await card.boundingBox())!;
        // #537: landscape stacks the Pass/Resolve button under the name and state.
        const tall = viewport.height <= 500 ? 116 : 80;
        expect(box.height, `${label}: chain card height`).toBeLessThanOrEqual(tall);
        // Its own Pass/Resolve button, a full touch target, inside the card.
        const action = card.getByTestId("chain-action");
        await expect(action).toBeVisible();
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        // Never a modal: the table stays usable around it.
        await expect(card).not.toHaveAttribute("role", "dialog");
        await card.getByRole("button", { name: "Show chain" }).click();
      }
      const items = card.getByRole("list", { name: "Chain items" });
      await expect(items.getByRole("listitem")).toHaveCount(3);
      await expect(page.getByTestId("chain-action")).toHaveText("Resolve");
      await expectNoPageScroll(page, `${label} open`);
    }
  });

  test("each decision kind opens as a centred dialog on the table with a green action", async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const scenario of PROMPT_SCENARIOS) {
        const label = `${viewport.width}x${viewport.height} ${scenario}`;
        await page.goto(`/practice?scenario=${scenario}`);
        const sheet = page.getByTestId("decision");
        await expectDecisionNotModal(page, label);
        await expect(sheet).toHaveAttribute("data-layout", "prompt");
        await expectNoPageScroll(page, label);
        await expectInViewport(page, sheet, label);
        await expectDecisionCentred(page, label);
        await expect(sheet.getByRole("button").first(), `${label}: action`).toBeVisible();
      }
    }
  });

  test("a Move destination keeps the table open, with Move here on it", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=decision-choose-location");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("data-layout", "objects");
      await expectNoPageScroll(page, label);
      await expectInViewport(page, sheet, label);
      await expect(page.getByRole("button", { name: /^Move here: / }).first()).toBeVisible();
    }
  });

  test("a choice among cards off the board drops a top sheet of large cards", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=decision-look-top");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("data-layout", "top");
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute("role", "dialog");
      // The heading says what the effect did, not a generic "Choose 1 object.".
      await expect(sheet).toContainText("Stacked Deck: top 3 of your Main Deck · choose 1");
      await expectNoPageScroll(page, label);
      await expectInViewport(page, sheet, `${label} sheet`);
      const box = (await sheet.boundingBox())!;
      await expectDecisionCentred(page, label);
      expect(box.height, `${label}: fits the viewport`).toBeLessThanOrEqual(viewport.height - 8);
      const looked = sheet.getByRole("list", { name: "Looked cards" });
      const cards = looked.locator("button:not([data-view-card])");
      expect(await cards.count(), `${label}: looked cards`).toBe(3);
      for (let index = 0; index < 3; index++) {
        await expectInViewport(page, cards.nth(index), `${label} card ${index}`);
      }
      const confirm = sheet.getByRole("button", { name: "Confirm" });
      await expect(confirm).toBeDisabled();
      await cards.first().click();
      await expect(looked.getByRole("button", { pressed: true })).toHaveCount(1);
      await expect(confirm).toBeEnabled();
    }
  });

  test("#574: the top sheet's buttons are never under the side panel and Confirm clicks", async ({
    page,
  }) => {
    for (const viewport of [...VIEWPORTS, { width: 2560, height: 600 }]) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=decision-look-top");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("data-layout", "top");
      await sheet.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
      const buttons = sheet.getByRole("button");
      for (let index = 0; index < (await buttons.count()); index++) {
        const button = buttons.nth(index);
        const box = (await button.boundingBox())!;
        const onTop = await button.evaluate(
          (node, point) => {
            const hit = document.elementFromPoint(point.x, point.y);
            return hit === node || node.contains(hit);
          },
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        );
        expect(onTop, `${label}: button ${index} is what a click reaches`).toBe(true);
      }
      await sheet.getByRole("list", { name: "Looked cards" }).getByRole("button").first().click();
      await sheet.getByRole("button", { name: "Confirm" }).click();
      await expect(sheet).not.toHaveAttribute("data-layout", "top");
    }
  });

  test("a Showdown offers Pass Focus once, beside the battlefield on desktop and in a strip on phones", async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      const phone = viewport.width < 900 || viewport.height <= 500;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=showdown");
      // #537: the one Pass Focus sits on the showdown prompt, not in the action column.
      const pass = page.getByRole("button", { name: "Pass Focus" });
      await expect(pass).toHaveCount(1);
      const prompt = page.getByTestId("battlefield-prompt");
      await expect(prompt).toHaveAttribute("data-mode", "showdown");
      await expect(prompt).toHaveAttribute("data-anchored", "true");
      await expect(prompt.getByRole("button", { name: "Pass Focus" })).toHaveCount(1);
      await expect(page.getByTestId("chain-dock").first()).toBeAttached();
      await expect(prompt).toContainText("Focus: You");
      await expectInViewport(page, pass, `${label} pass`);
      await expectInViewport(page, prompt, `${label} prompt`);
      await expectNoPageScroll(page, label);
      if (phone) {
        expect((await pass.boundingBox())!.height, `${label}: pass touch`).toBeGreaterThanOrEqual(
          43.5,
        );
      } else {
        // Right of the contested battlefield's card.
        const art = (await page
          .locator(
            `[data-battlefield-id="${await prompt.getAttribute("data-battlefield")}"] [data-bf-art]`,
          )
          .boundingBox())!;
        const box = (await prompt.boundingBox())!;
        expect(box.x, `${label}: right of the battlefield card`).toBeGreaterThanOrEqual(
          art.x + art.width - 1,
        );
      }
    }
  });

  test("setup: the mulligan shows large cards in one row, then who starts", async ({ page }) => {
    // #544, spec §9: 77x108 at 390 and 69x98 at 360.
    const PHONE_CARD: Record<number, { width: number; height: number }> = {
      390: { width: 77, height: 108 },
      360: { width: 69, height: 98 },
    };
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      // #600: the same seed resumes the saved match, so each viewport starts from a clean save.
      await page.goto("/practice?seed=1&vs=hotseat");
      await page.evaluate(() => localStorage.removeItem("riftbound.practice.activeMatch"));
      await page.goto("/practice?seed=1&vs=hotseat");
      const mulligan = page.getByTestId("mulligan");
      await expect(mulligan).toBeVisible();
      await expectNoPageScroll(page, label);
      const cards = page
        .getByRole("list", { name: "Opening hand" })
        .locator("button:not([data-view-card])");
      await expect(cards).toHaveCount(4);
      const first = (await cards.nth(0).boundingBox())!;
      for (let index = 0; index < 4; index++) {
        const box = (await cards.nth(index).boundingBox())!;
        await expectInViewport(page, cards.nth(index), `${label} card ${index}`);
        expect(Math.abs(box.y - first.y), `${label}: card ${index} in the row`).toBeLessThanOrEqual(
          1,
        );
        if (index > 0) {
          const previous = (await cards.nth(index - 1).boundingBox())!;
          expect(box.x, `${label}: card ${index} after card ${index - 1}`).toBeGreaterThan(
            previous.x + previous.width - 1,
          );
        }
      }
      const size = PHONE_CARD[viewport.width];
      if (size && viewport.height > 500) {
        expect(Math.abs(first.width - size.width), `${label}: card width`).toBeLessThanOrEqual(2);
        expect(Math.abs(first.height - size.height), `${label}: card height`).toBeLessThanOrEqual(
          3,
        );
      }
      // A marked card shrinks and nudges toward the centre without covering the title box,
      // the instruction or the 1st/2nd badge.
      await cards.nth(1).click();
      await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true");
      await page.waitForTimeout(250);
      const marked = (await cards.nth(1).boundingBox())!;
      expect(marked.y, `${label}: marked card nudged up`).toBeLessThan(first.y);
      const above = [
        mulligan.getByRole("heading", { name: "Your mulligan" }),
        mulligan.locator("p", { hasText: "Choose up to" }),
        mulligan.locator('[data-side="you"] > span'),
      ];
      for (const locator of above) {
        const box = await locator.boundingBox();
        if (!box) continue;
        const overlapX =
          Math.min(box.x + box.width, marked.x + marked.width) > Math.max(box.x, marked.x);
        if (overlapX) {
          expect(marked.y, `${label}: marked card clear of the text above`).toBeGreaterThanOrEqual(
            box.y + box.height,
          );
        }
      }
      await cards.nth(1).click();
      await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "false");
      // The printed card has its name: no caption over the art.
      for (const name of await mulligan.locator('[data-testid="card-art-frame"] ~ span').all()) {
        await expect(name).toBeHidden();
      }
      await expectInViewport(page, page.getByRole("button", { name: "Keep hand" }), label);
      await page.getByRole("button", { name: "Keep hand" }).click();
      await page.getByRole("button", { name: "Keep hand" }).click();
      const ready = page.getByTestId("ready-to-start");
      await expect(ready).toBeVisible();
      await expect(ready.getByRole("heading", { name: "Ready to start" })).toBeVisible();
      await expect(ready.locator("[data-starts]")).toHaveCount(1);
      await expectNoPageScroll(page, `${label} ready`);
      await expectInViewport(page, page.getByRole("button", { name: "Start game" }), label);
    }
  });

  test("#1432: wide landscape phones hide the empty decision placeholder in the rail", async ({
    page,
  }) => {
    for (const viewport of WIDE_LANDSCAPE) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      for (const scenario of BOARD_WITHOUT_DECISION) {
        await page.goto(`/practice?scenario=${scenario}`);
        await expect(page.getByTestId("match-table")).toBeVisible();
        await expect(
          page.getByText("No decision pending."),
          `${label} ${scenario}: placeholder hidden`,
        ).toBeHidden();
        await expect(page.getByTestId("decision"), `${label} ${scenario}: empty rail`).toBeHidden();
        await expectNoPageScroll(page, `${label} ${scenario}`);
      }
    }
  });

  test("#1432: wide landscape phones keep every decision panel inside the viewport, dark and light", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const entries = [
      { scenario: "decision-choose-option", action: "Cards" },
      { scenario: "decision-look-top", action: "Confirm" },
      { scenario: "decision-yes-no", action: "Yes" },
      { scenario: "decision-fallback", action: "Confirm" },
      { scenario: "decision-distribute", action: "Confirm" },
      { scenario: "decision-order-items", action: "Confirm order" },
      { scenario: "decision-choose-mode", action: "Confirm" },
      { scenario: "decision-choose-objects", action: "Confirm" },
      { scenario: "assign-damage", action: "Confirm damage" },
    ] as const;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const viewport of [...WIDE_LANDSCAPE, { width: 390, height: 844 }]) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      for (const scenario of entries) {
        await page.goto(`/practice?scenario=${scenario.scenario}`);
        const sheet = page.getByTestId("decision");
        await expect(sheet, `${label} ${scenario.scenario}`).toBeVisible();
        for (const theme of ["dark", "light"] as const) {
          await page.evaluate((next) => {
            document.documentElement.setAttribute("data-theme", next);
          }, theme);
          await page.waitForTimeout(30);
          const at = `${label} ${scenario.scenario} ${theme}`;
          await expectNoPageScroll(page, at);
          await expectInViewport(page, sheet, at);
          const action = sheet.getByRole("button", { name: scenario.action, exact: true });
          await expect(action, `${at}: action`).toBeVisible();
          await expectInViewport(page, action, `${at}: action`);
          expect(
            await action.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return hit !== null && (hit === el || el.contains(hit));
            }),
            `${at}: action hit`,
          ).toBe(true);
        }
        expect(errors, `${label} ${scenario.scenario}: no page errors`).toEqual([]);
      }
    }
    expect(errors, "no page errors across the decision scenes").toEqual([]);
  });

  test("#1432: wide landscape phones keep Setup and the turn log inside the viewport, dark and light", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    for (const viewport of WIDE_LANDSCAPE) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=main-phase");
      await expect(page.getByTestId("match-table")).toBeVisible();
      for (const theme of ["dark", "light"] as const) {
        await page.evaluate((next) => {
          document.documentElement.setAttribute("data-theme", next);
        }, theme);
        const at = `${label} ${theme}`;
        // Setup
        await openSetup(page);
        const setup = page.getByRole("dialog", { name: "Setup" });
        await expect(setup, `${at}: Setup`).toBeVisible();
        const close = setup.getByRole("button", { name: "Close setup" });
        await expectInViewport(page, close, `${at}: Close setup`);
        expect(
          await close.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return hit !== null && (hit === el || el.contains(hit));
          }),
          `${at}: Close setup hit`,
        ).toBe(true);
        await expectNoPageScroll(page, `${at}: Setup`);
        await close.click();
        await expect(setup).toHaveCount(0);

        // Turn log
        await openMenu(page);
        await page.getByRole("button", { name: "Log", exact: true }).click();
        const log = page.locator('[data-testid="log-section"][data-open="true"]');
        await expect(log, `${at}: Log`).toBeVisible();
        const closeLog = log.getByRole("button", { name: "Close log" });
        await expectInViewport(page, closeLog, `${at}: Close log`);
        await expectNoPageScroll(page, `${at}: Log`);
        await closeLog.click();
        await expect(log).toHaveCount(0);
      }
    }
  });
});
