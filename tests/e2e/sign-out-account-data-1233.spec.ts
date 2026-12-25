import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";
import { passSetup, pinOneGame } from "./helpers";
import { chooseDeck, chooseMode, openDeckWindow, openHistory } from "./support/play";

test.beforeEach(({ page }) => pinOneGame(page));

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const PLAYER_EMAIL = "player@riftbound.gg";
const NEW_EMAIL = "new@riftbound.gg";

const annie = STARTER_DECKS[0]!;
const annieList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.filter((entry) => entry.name !== annie.champion),
  runes: annie.runes,
  battlefields: annie.battlefields,
};

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

async function mockArtOrigin(context: BrowserContext) {
  await context.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function saveDeck(page: Page, name: string): Promise<string> {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annieList));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

async function storedAccountData(page: Page) {
  return page.evaluate(() => ({
    active: window.localStorage.getItem("riftbound.practice.activeMatch"),
    drafts: Object.keys(window.localStorage).filter((key) =>
      key.startsWith("riftbound.deck-draft."),
    ),
    onlineLocal: Object.keys(window.localStorage).filter((key) =>
      key.startsWith("riftbound.online."),
    ),
    onlineSession: Object.keys(window.sessionStorage).filter((key) =>
      key.startsWith("riftbound.online."),
    ),
  }));
}

test("sign out clears the active practice match, deck drafts and online residues (#1233)", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
  await mockArtOrigin(context);
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const deckName = `R3 Evidence Secret Deck ${suffix}`;
  const draftName = `R3 Evidence Draft ${suffix}`;

  // Account A: save a distinct deck, start an interactive practice match and leave a draft.
  await signIn(page, PLAYER_EMAIL);
  const deckId = await saveDeck(page, deckName);
  await page.goto("/play", { waitUntil: "networkidle" });
  await expect(page.getByTestId("play-hub")).toBeVisible();
  await chooseDeck(page, deckId);
  await chooseMode(page, "Bot");
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/\/practice\?/);
  await passSetup(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = window.localStorage.getItem("riftbound.practice.activeMatch");
        if (raw === null) return null;
        try {
          return (JSON.parse(raw) as { deck?: string }).deck ?? null;
        } catch {
          return null;
        }
      }),
    )
    .toBe(deckName);

  await page.goto("/play", { waitUntil: "networkidle" });
  await openHistory(page);
  await expect(page.getByTestId("continue-match")).toContainText(deckName);
  await expect(page.getByTestId("continue-cta")).toBeVisible();

  await page.goto("/decks/new", { waitUntil: "networkidle" });
  await expect(page.getByTestId("deck-editor")).toBeVisible();
  await page.getByLabel("Deck name").fill(draftName);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = window.localStorage.getItem("riftbound.deck-draft.new");
        if (raw === null) return null;
        try {
          return (JSON.parse(raw) as { name?: string }).name ?? null;
        } catch {
          return null;
        }
      }),
    )
    .toBe(draftName);

  // Round 3 residues: an online seat token and the previous account's display name.
  await page.evaluate(() => {
    window.localStorage.setItem(
      "riftbound.online.session.ROOM2345",
      JSON.stringify({ token: "seat-token-a", seat: "p1" }),
    );
    window.sessionStorage.setItem("riftbound.online.name", "Account A");
  });
  const before = await storedAccountData(page);
  expect(before.active).not.toBeNull();
  expect(before.drafts).toContain("riftbound.deck-draft.new");
  expect(before.onlineLocal).toContain("riftbound.online.session.ROOM2345");
  expect(before.onlineSession).toContain("riftbound.online.name");

  // Sign out using whichever surface the viewport shows.
  if (isMobile(page)) {
    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await page.getByTestId("account-sign-out").click();
  } else {
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByTestId("play-hub")).toBeVisible();
    await page.getByTestId("shell-sign-out").click();
  }
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => storedAccountData(page))
    .toEqual({
      active: null,
      drafts: [],
      onlineLocal: [],
      onlineSession: [],
    });

  // Account B: no continue match, no deck or draft from account A.
  await signIn(page, NEW_EMAIL);
  await page.goto("/play", { waitUntil: "networkidle" });
  await expect(page.getByTestId("play-hub")).toBeVisible();
  await openHistory(page);
  await expect(page.getByTestId("continue-match")).toHaveCount(0);
  await expect(page.getByTestId("continue-cta")).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const deckWindow = await openDeckWindow(page);
  await expect(deckWindow).not.toContainText(deckName);
  await expect(page.locator("body")).not.toContainText(deckName);

  await page.goto("/decks/new", { waitUntil: "networkidle" });
  await expect(page.getByTestId("deck-editor")).toBeVisible();
  await expect(page.getByTestId("draft-banner")).toHaveCount(0);
  await expect(page.getByLabel("Deck name")).toHaveValue("");
  await expect(page.locator("body")).not.toContainText(draftName);

  testInfo.annotations.push({
    type: "account-data-proof",
    description: `A deck ${deckName} (${deckId}) and draft ${draftName} cleared on sign out; B sees no continue-match and no draft-banner`,
  });
  expect(errors).toEqual([]);
});
