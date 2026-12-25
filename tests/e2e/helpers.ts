import { expect, type Locator, type Page, type BrowserContext } from "@playwright/test";

/** Phone: the header controls (Undo, Help, Log, Setup, Concede) live behind Menu. */
export async function openMenu(page: Page): Promise<void> {
  // Right after a navigation the header may not be painted yet: wait for it so
  // the toggle's visibility (CSS, phone only) is read on the real layout.
  await page.getByTestId("match-header").waitFor({ state: "visible" });
  const toggle = page.getByTestId("match-menu-toggle");
  if (!(await toggle.isVisible().catch(() => false))) return;
  // A click before hydration would be lost; retry until React opens the menu.
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await toggle.getAttribute("aria-expanded")) === "true") return;
    await toggle.click({ timeout: 2_000 }).catch(() => {});
    await page.waitForTimeout(40);
  }
}

/** Phone: close the header menu when it is open. */
export async function closeMenu(page: Page): Promise<void> {
  const toggle = page.getByTestId("match-menu-toggle");
  if (!(await toggle.isVisible().catch(() => false))) return;
  if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
}

/** Close the Setup sheet (#1041): it is a modal dialog with its own Close setup button. */
export async function closeSetup(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "Close setup" });
  if (!(await close.isVisible().catch(() => false))) return;
  await close.click();
  await expect(page.locator("#practice-setup")).toHaveCount(0);
}

/** Phone: the practice controls collapse behind the Setup toggle (#272). */
export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId("match-table").waitFor({ state: "visible" });
  const setup = page.locator("#practice-setup");
  if (await setup.isVisible().catch(() => false)) return;

  // The board starts as a modal decision sheet before hydration, then moves
  // Setup into that sheet and marks the header/board tools inert. Re-check
  // actionability per attempt and retry short clicks instead of losing a race
  // against that transition or a slow hydration.
  const usable = async (target: Locator): Promise<boolean> => {
    if ((await target.count().catch(() => 0)) === 0) return false;
    if (
      !(await target
        .first()
        .isVisible()
        .catch(() => false))
    )
      return false;
    return target
      .first()
      .evaluate((element) => {
        if (element.closest("[inert]") !== null) return false;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return top !== null && (top === element || element.contains(top));
      })
      .catch(() => false);
  };
  const clickAndWait = async (target: Locator): Promise<boolean> => {
    if (!(await usable(target))) return false;
    await target
      .first()
      .click({ timeout: 1_000 })
      .catch(() => {});
    try {
      await setup.waitFor({ state: "visible", timeout: 1_500 });
      return true;
    } catch {
      return false;
    }
  };

  for (let attempt = 0; attempt < 40; attempt++) {
    if (await setup.isVisible().catch(() => false)) return;
    // A modal decision sheet carries its own Setup button and is the only
    // usable trigger while the header and board tools are inert.
    if (await clickAndWait(page.locator('[data-testid="decision"] [data-testid="setup-toggle"]')))
      return;
    // Phones keep the Setup icon in the board column (also usable after the game
    // result, where the header Menu closes itself); desktop uses the header button.
    if (await clickAndWait(page.getByRole("button", { name: "Board setup" }))) return;
    if (await clickAndWait(page.getByTestId("setup-toggle"))) return;
    const menu = page.getByTestId("match-menu-toggle");
    if (await usable(menu)) {
      await openMenu(page);
      if (await clickAndWait(page.getByTestId("setup-toggle"))) return;
    }
    await page.waitForTimeout(100);
  }
  await expect(setup).toBeVisible();
}

/** Phone: toggle the Setup sheet from the header menu (#1041: modal, closes with its button). */
export async function toggleSetup(page: Page): Promise<void> {
  if ((await page.locator("#practice-setup").count()) > 0) {
    await closeSetup(page);
    return;
  }
  await openSetup(page);
}

/** Phone: click a control inside the header menu; desktop clicks it directly. */
export async function clickHeaderButton(page: Page, name: string, exact = true): Promise<void> {
  await openMenu(page);
  await page.getByTestId("match-header").getByRole("button", { name, exact }).click();
}

const chainRegion = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });

/** On a phone the chain list sits behind the chain card's toggle (#474); open it first. */
export async function openChainList(page: Page): Promise<void> {
  await expect(chainRegion(page).getByTestId("chain-state")).toBeVisible();
  const show = chainRegion(page).getByRole("button", { name: "Show chain" });
  if (await show.isVisible()) await show.click();
}

/** An empty chain says so in the desktop column; on a phone the floating card goes away (#474). */
export async function expectChainEmpty(page: Page): Promise<void> {
  const size = page.viewportSize();
  const phone = size !== null && (size.width < 900 || size.height <= 500);
  if (phone) await expect(chainRegion(page)).toBeHidden();
  else await expect(chainRegion(page)).toContainText("Nothing on the chain.");
}

/** A click before hydration is lost: retry until the pick prompt gives way. */
export async function pickBattlefield(page: Page, index: number): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  // Past the pick: the waiting note, or already the next step (a fast bot).
  const next = page.getByTestId("setup-waiting").or(page.getByTestId("turn-order-pick"));
  await expect(async () => {
    if ((await pick.count()) > 0)
      await pick.locator("[data-battlefield-index]").nth(index).click({ timeout: 1_000 });
    await expect(next.or(page.getByTestId("turn-order-waiting"))).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

/** The interactive setup (#606), whoever wins the toss: pick the first battlefield, go first. */
export async function passSetup(page: Page): Promise<void> {
  await pickBattlefield(page, 0);
  const toss = page.getByTestId("turn-order-pick");
  await expect(toss.or(page.getByTestId("mulligan"))).toBeVisible({ timeout: 10_000 });
  if ((await toss.count()) > 0) await toss.getByRole("button", { name: "Go first" }).click();
}

/**
 * #717/#1213: the board's geometry settles after hydration. On a desktop
 * use-board-canvas sets the scale (#642, #701); on a phone PlayTable's effect
 * measures the hand dock and sets --hand-dock-height, which the field reserves
 * (#1073). `toBeVisible` passes on the server HTML before both, so a measurement
 * right after it reads the unscaled desktop layout (a 1280x720 battlefield 373px
 * wide instead of 451px, bands over each other) or the 81px phone fallback
 * instead of the measured 71px dock (a 360x740 battlefield 10px shorter).
 * Waits for the fonts and for the measurements that match the current layout.
 */
export async function waitForBoard(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const canvas = await page.evaluate(
    () => window.matchMedia("(min-width: 900px) and (min-height: 501px)").matches,
  );
  if (canvas) await expect(page.locator("[data-canvas]")).toHaveAttribute("data-canvas", "true");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.querySelector<HTMLElement>('[data-testid="match-table"]');
        if (root === null) return true;
        const hand = root.querySelector<HTMLElement>('[data-area="hand"]');
        if (hand === null) return true;
        const measured = `${Math.round(hand.getBoundingClientRect().height)}px`;
        return root.style.getPropertyValue("--hand-dock-height") === measured;
      }),
    )
    .toBe(true);
}

/**
 * #1294: run an existing position/layout spec against the Classic main button
 * (the desktop default is now Center). Must be called before the first goto.
 */
export async function useClassicMainButton(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("riftbound.mainButtonPosition", "classic");
    } catch {
      // storage blocked: the spec still starts on the default
    }
  });
}

/** #1296: choose Off, On or Hold in the Setup group, then close Setup. */
export async function chooseAutoResolve(page: Page, name: "Off" | "On" | "Hold"): Promise<void> {
  await openMenu(page);
  await openSetup(page);
  const radio = page.getByTestId("auto-resolve-control").getByRole("radio", { name });
  await radio.check();
  await expect(radio).toBeChecked();
  await closeSetup(page);
  await closeMenu(page);
}

/**
 * Contra o bot a melhor de 3 é o padrão (#1498). Os fluxos de um jogo só fixam
 * "One game", a não ser que o teste já tenha escolhido outro formato.
 */
export async function pinOneGame(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window.localStorage.getItem("riftbound.play.format") === null) {
      window.localStorage.setItem("riftbound.play.format", "bo1");
    }
  });
}

/**
 * Há Chromium local que entrega o documento novo com `navigator.onLine = true`
 * depois de `setOffline(true)`: daqui em diante toda página se vê sem rede.
 */
export async function stayOffline(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
  });
}
