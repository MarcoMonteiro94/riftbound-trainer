import { expect, type Locator, type Page } from "@playwright/test";

/** Passos da mesa do `/play` (#1301) que vários specs repetem. */

export type ModeName = "Online" | "Friend" | "Bot" | "Same device";

export const playTable = (page: Page) => page.getByTestId("play-hub");

export async function openPlay(page: Page, path = "/play"): Promise<void> {
  await page.goto(path);
  await expect(playTable(page)).toBeVisible();
}

export const modeTab = (page: Page, name: ModeName): Locator =>
  page.getByRole("group", { name: "Play against" }).getByRole("button", { name, exact: true });

export async function chooseMode(page: Page, name: ModeName): Promise<void> {
  await modeTab(page, name).click();
  await expect(modeTab(page, name)).toHaveAttribute("aria-pressed", "true");
}

export const deckTile = (page: Page, id: string): Locator => page.getByTestId(`deck-tile-${id}`);

export async function openDeckWindow(page: Page): Promise<Locator> {
  await page
    .getByTestId("play-you")
    .getByRole("button", { name: "Change deck", exact: true })
    .click();
  const window = page.getByTestId("deck-window");
  await expect(window).toBeVisible();
  return window;
}

export async function chooseDeck(page: Page, id: string): Promise<void> {
  await openDeckWindow(page);
  await deckTile(page, id).click();
  await expect(page.getByTestId("deck-window")).toHaveCount(0);
}

/** Desktop diz "Change bot’s deck" ou "Change deck"; o celular, sempre "Change deck". */
export async function openOpponentDeckWindow(page: Page): Promise<Locator> {
  await page
    .getByTestId("play-opponent")
    .getByRole("button", { name: /^Change (bot’s )?deck$/ })
    .click();
  const window = page.getByTestId("deck-window");
  await expect(window).toBeVisible();
  return window;
}

export async function chooseOpponentDeck(page: Page, id: string): Promise<void> {
  await openOpponentDeckWindow(page);
  await deckTile(page, id).click();
  await expect(page.getByTestId("deck-window")).toHaveCount(0);
}

/** No desktop nível e primeiro ficam ao lado; no celular, dentro de "Options". */
export async function chooseMatchOptions(
  page: Page,
  {
    level,
    first,
  }: {
    readonly level?: "Easy" | "Normal" | "Hard" | "Master";
    readonly first?: "Random" | "Me" | "Bot" | "You" | "Player 2";
  },
): Promise<void> {
  const side = page.getByTestId("play-opponent");
  const options = side.getByRole("button", { name: "Options", exact: true });
  const phone = await options.isVisible();
  if (phone) await options.click();
  const scope = phone ? page.getByRole("dialog") : side;
  const pick = async (group: string, name: string) => {
    const button = scope
      .getByRole("group", { name: group })
      .getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  };
  if (level) await pick("Bot level", level);
  if (first) await pick("Who goes first", first);
  if (phone) await scope.getByRole("button", { name: "Close" }).click();
}

export const goButton = (page: Page): Locator => page.getByTestId("play-go");

export async function goParams(page: Page): Promise<URLSearchParams> {
  const href = await goButton(page).getAttribute("href");
  return new URL(href ?? "", "http://local").searchParams;
}

export async function openHistory(page: Page): Promise<Locator> {
  await page.getByTestId("play-history").click();
  const window = page.getByRole("dialog", { name: "Match history" });
  await expect(window).toBeVisible();
  return window;
}

/** Quem nunca jogou vê o aviso do tutorial; "Not now" o guarda para sempre. */
export async function dismissFirstTimeNotice(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByTestId("guided-tutorial")).toHaveCount(0);
}
