import { expect, type Locator, type Page } from "@playwright/test";
import { clickHeaderButton } from "../helpers";

const SETUP_CONTROLS = [
  "battlefield-pick",
  "turn-order-pick",
  "mulligan",
  "ready-to-start",
] as const;

export type TossChoice = "first" | "second" | "prefer-first" | "prefer-second";

export interface SetupPlayer {
  readonly page: Page;
  /** Uses tap instead of click. */
  readonly mobile?: boolean;
  /** Turn-order button this seat presses; defaults to the first seat "first" and the second "second". */
  readonly toss?: TossChoice;
}

export interface PassSetupOptions {
  readonly steps?: number;
  /** Stops when both seats reach the mulligan prompt instead of the playing table. */
  readonly target?: "in-play" | "mulligan";
  readonly message?: string;
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

const press = (locator: Locator, mobile: boolean) => (mobile ? locator.tap() : locator.click());

const inPlay = (page: Page) => visible(page.getByTestId("match-header").getByText(/^Turn \d/));

async function isSettled(page: Page): Promise<boolean> {
  for (const testId of SETUP_CONTROLS) {
    if (await visible(page.getByTestId(testId))) return false;
  }
  return true;
}

async function tossButton(toss: Locator, choice: TossChoice): Promise<Locator> {
  const first = toss.getByRole("button", { name: "Go first" });
  const second = toss.getByRole("button", { name: "Go second" });
  switch (choice) {
    case "first":
      return first;
    case "second":
      return second;
    case "prefer-first":
      return (await visible(first)) ? first : second;
    case "prefer-second":
      return (await visible(second)) ? second : first;
  }
}

/**
 * Plays the interactive setup over the real online table for every seat
 * (battlefield, turn order, mulligan, start). Each click waits for the server
 * state transition (the control disappearing) instead of re-checking a stale
 * visible control and clicking it while it is being removed.
 */
export async function passSetup(
  players: readonly SetupPlayer[],
  options: PassSetupOptions = {},
): Promise<void> {
  if (players.length === 0) throw new Error("passSetup needs at least one player");
  const target = options.target ?? "in-play";
  const steps = options.steps ?? 80;
  for (let step = 0; step < steps; step += 1) {
    if (target === "mulligan") {
      const ready = await Promise.all(
        players.map(({ page }) => visible(page.getByTestId("mulligan"))),
      );
      if (ready.every(Boolean)) return;
    } else {
      const playing = await Promise.all(players.map(({ page }) => inPlay(page)));
      const settled = await Promise.all(players.map(({ page }) => isSettled(page)));
      if (playing.every(Boolean) && settled.every(Boolean)) return;
    }
    for (const [index, player] of players.entries()) {
      const { page } = player;
      const mobile = player.mobile ?? false;
      const toss = player.toss ?? (index === 0 ? "first" : "second");
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await press(pick.locator("[data-battlefield-index]").first(), mobile);
        await expect(pick).toBeHidden();
        continue;
      }
      const tossPick = page.getByTestId("turn-order-pick");
      if (await visible(tossPick)) {
        await press(await tossButton(tossPick, toss), mobile);
        await expect(tossPick).toBeHidden();
        continue;
      }
      if (target === "mulligan") continue;
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await press(mulligan.getByRole("button", { name: "Keep hand" }), mobile);
        await expect(mulligan).toBeHidden();
        continue;
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) {
          await press(start, mobile);
          await expect(ready).toBeHidden();
        }
      }
    }
    await players[0]!.page.waitForTimeout(100);
  }
  throw new Error(options.message ?? "Interactive setup did not finish");
}

/**
 * Ranked é melhor de 3 (#1488): desistir da série encerra a disputa de uma vez, e é
 * no fim da série que o rating muda. Desktop: a confirmação pergunta jogo ou série.
 */
export async function concedeSeries(page: Page): Promise<void> {
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede series" }).click();
}
