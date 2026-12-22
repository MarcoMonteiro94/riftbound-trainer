import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_PLAYER_ID } from "./support/auth-state";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import {
  STARTER_DECKS,
  cardArtChoices,
  findCatalogCard,
  getCardCatalog,
  validateDeck,
  type DeckList,
} from "@/lib/sim/cards";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function stubImages(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function db(): Promise<postgres.Sql | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return postgres(url, { max: 1, onnotice: () => {} });
}

const PREMIUM_ID = "22222222-2222-4222-8222-222222222222";
const GUEST_DECK_ID = "10191019-1019-4019-8019-101910191019";
const PREMIUM_DECK_ID = "20292029-2029-4029-8029-202920292029";

async function seedPremiumProfile(
  sql: postgres.Sql,
  playmat = "playmat-archive-gold",
  cardback = "cardback-archive-gold",
) {
  await sql`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${PREMIUM_ID}, 'premium@riftbound.gg', '{"display_name":"Premium Patron"}'::jsonb)
    on conflict (id) do nothing`;
  await sql`
    update profiles
    set premium = true, display_name = 'Premium Patron', playmat_id = ${playmat}, cardback_id = ${cardback}
    where id = ${PREMIUM_ID}`;
}

async function signInPremium(page: Page) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-email").fill("premium@riftbound.gg");
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function seedDeck(
  sql: postgres.Sql,
  options: {
    readonly id: string;
    readonly ownerId: string | null;
    readonly name: string;
    readonly list: DeckList;
    readonly cardArts?: Readonly<Record<string, string>>;
  },
) {
  await sql`delete from decks where id = ${options.id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${options.id}, ${options.ownerId}, ${options.name}, ${options.list.legend}, ${options.list.champion}, 'standard', ${validateDeck(options.list).length === 0})`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, name: string, count: number) => {
    const existing = rows.find((row) => row.slot === slot && row.name === name);
    if (existing) existing.count += count;
    else rows.push({ name, slot, count });
  };
  for (const entry of options.list.mainDeck) add("main", entry.name, entry.count);
  for (const entry of options.list.runes) add("rune", entry.name, entry.count);
  for (const entry of options.list.sideboard ?? []) add("sideboard", entry.name, entry.count);
  for (const name of options.list.battlefields) add("battlefield", name, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${options.id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
  for (const [cardName, printId] of Object.entries(options.cardArts ?? {})) {
    await sql`
      insert into deck_card_arts (deck_id, card_name, print_id)
      values (${options.id}, ${cardName}, ${printId})`;
  }
}

function legalArtDeck(): { list: DeckList; cardArts: Record<string, string> } {
  const catalog = getCardCatalog();
  const candidates = catalog
    .filter((card) => {
      if (!["unit", "gear", "spell"].includes(card.type)) return false;
      if (card.supertype === "signature" || card.supertype === "token") return false;
      if (!card.domains.every((domain) => domain === "fury" || domain === "chaos")) return false;
      return cardArtChoices(card).alternates.some((option) => option.artUrl !== null);
    })
    .slice(0, 13);
  const cardArts: Record<string, string> = {};
  for (const card of candidates) {
    const alt = cardArtChoices(card).alternates.find((option) => option.artUrl !== null)!;
    cardArts[card.name] = alt.printId;
  }
  const list: DeckList = {
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: candidates.map((card) => ({ name: card.name, count: 3 })),
    runes: [
      { name: "Fury Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ],
    battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
  };
  expect(validateDeck(list)).toEqual([]);
  for (const cardName of Object.keys(cardArts)) {
    expect(list.mainDeck.some((entry) => entry.name === cardName)).toBe(true);
  }
  return { list, cardArts };
}

function artAltDeckList(): DeckList {
  const starter = STARTER_DECKS[0]!;
  const main = starter.mainDeck.map((entry) => ({ ...entry }));
  const donor = main.find((entry) => entry.name !== "Vi - Destructive" && entry.count >= 2)!;
  donor.count -= 1;
  main.push({ name: "Vi - Destructive", count: 1 });
  return {
    legend: starter.legend,
    champion: starter.champion,
    mainDeck: main,
    runes: starter.runes.map((entry) => ({ ...entry })),
    battlefields: [...starter.battlefields],
  };
}

test.describe("cosmetics account gate and free", () => {
  test("guest is redirected from /cosmetics to login preserving next", async ({ page }) => {
    test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");

    await page.context().clearCookies();
    await page.goto("/cosmetics");
    await expect(page).toHaveURL(/\/login\?next=%2Fcosmetics$/);
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("cosmetics-screen")).toHaveCount(0);
  });

  test("free account explains Premium and Get Premium stays honest", async ({ page }) => {
    test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");

    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByTestId("login-email").fill("player@riftbound.gg");
    await page.getByTestId("login-password").fill("correcthorse");
    await page.getByTestId("login-submit").click();
    await expect(page).not.toHaveURL(/\/login$/);
    await page.goto("/cosmetics");
    await expect(page.getByText("Premium isn't active on this account")).toBeVisible();
    await expect(page.getByRole("radiogroup")).toHaveCount(0);
    await page.getByTestId("cosmetics-get-premium").click();
    const info = page.getByTestId("premium-info");
    await expect(info).toHaveAttribute("role", "status");
    await expect(info).toContainText("billing isn't available yet");
    await expect(page.getByTestId("premium-try-again")).toBeVisible();
    await expect(page.getByText(/checkout|buy now/i)).toHaveCount(0);
  });
});

test.describe.serial("cosmetics premium and alt art", () => {
  test("premium picker saves, persists on reload and resets with the confirm dialog", async ({
    page,
  }) => {
    test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");

    const sql = await db();
    test.skip(sql === null, "needs DATABASE_URL for premium profiles and saved cosmetics");
    await seedPremiumProfile(sql!, "playmat-archive-gold", "cardback-archive-gold");
    await signInPremium(page);
    await page.goto("/cosmetics");
    await expect(page.getByTestId("cosmetics-account-chip")).toHaveAttribute(
      "data-account",
      "premium",
    );
    await expect(page.getByTestId("cosmetic-tile-playmat")).toContainText("Archive Gold");
    await expect(page.getByTestId("on-the-table").getByRole("img")).toHaveAttribute(
      "aria-label",
      /Archive Gold playmat/,
    );

    await page.getByTestId("change-playmat").click();
    await expect(page.getByRole("heading", { level: 1, name: "Playmat" })).toBeVisible();
    const radios = page.getByRole("radiogroup", { name: "Playmat" }).getByRole("radio");
    await expect(radios).toHaveCount(7);
    await expect(page.getByTestId("cosmetic-option-playmat-archive-gold")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.getByTestId("cosmetic-option-playmat-fury").click();
    await expect(page.getByTestId("picker-dirty-chip")).toHaveText("Unsaved");
    await page.getByTestId("cosmetics-save").click();
    await expect(page.getByTestId("saved-status")).toHaveText("Cosmetics saved.");
    await expect(page.getByTestId("picker-preview")).toHaveAttribute("aria-label", /Fury Ember/);

    await page.reload();
    await expect(page.getByTestId("cosmetic-tile-playmat")).toContainText("Fury Ember");

    await page.getByTestId("change-cardback").click();
    await page.getByTestId("cosmetic-option-cardback-chaos").click();
    await page.getByTestId("cosmetics-save").click();
    await expect(page.getByTestId("saved-status")).toHaveText("Cosmetics saved.");
    await page.getByTestId("cosmetics-picker-back").click();
    await expect(page.getByTestId("cosmetic-tile-cardback")).toContainText("Chaos Prism");

    await page.getByTestId("reset-cosmetics").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Reset cosmetics to defaults?");
    await expect(page.getByTestId("cancel-reset-cosmetics")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // #1183: every way of closing hands focus back to the trigger.
    const trigger = page.getByTestId("reset-cosmetics");
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.getByTestId("cancel-reset-cosmetics").click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.getByTestId("confirm-reset-cosmetics").click();
    await expect(trigger).toBeFocused();
    await expect(page.getByTestId("saved-status")).toHaveText("Cosmetics reset to defaults.");
    await expect(page.getByTestId("cosmetic-tile-playmat")).toContainText("Archive Gold");
    await expect(page.getByTestId("cosmetic-tile-cardback")).toContainText("Archive Gold");
    await sql!.end();
  });

  test("deck editor picks official alt art, saves it with the deck and resets it", async ({
    page,
  }) => {
    test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");

    const sql = await db();
    test.skip(sql === null, "needs DATABASE_URL for the saved deck");
    const list = artAltDeckList();
    await seedDeck(sql!, {
      id: GUEST_DECK_ID,
      ownerId: E2E_PLAYER_ID,
      name: "Alt Art Proof",
      list,
    });
    await stubImages(page);
    await page.goto(`/decks/${GUEST_DECK_ID}`);
    await expect(page.getByRole("heading", { level: 1, name: "Edit deck" })).toBeVisible();
    const artButton = page.getByRole("button", { name: "Card art for Vi - Destructive" });
    await artButton.waitFor();
    await artButton.click();
    const panel = page.getByTestId("card-art-panel");
    await expect(panel).toBeVisible();
    await expect(
      panel.getByRole("radiogroup", { name: "Printings" }).getByRole("radio"),
    ).toHaveCount(3);
    await panel.locator('[data-print-id="pr-036a-298"]').click();
    await expect(panel).toHaveAttribute("data-selected-print", "pr-036a-298");
    const row = page.locator('[data-testid="deck-entry"][data-card-name="Vi - Destructive"]');
    await expect(row).toContainText("Alternate art");

    await panel.getByRole("button", { name: "Zoom" }).click();
    const zoom = page.getByRole("dialog");
    await expect(zoom).toContainText("Default · OGN 036");
    await expect(zoom).toContainText("Alternate art · PR 036a");
    await expect(page.getByTestId("zoom-level")).toHaveText("100%");
    await zoom.getByRole("button", { name: "Zoom in" }).click();
    await expect(page.getByTestId("zoom-level")).toHaveText("115%");
    await page.getByTestId("use-alternate-art").click();
    await expect(zoom).toHaveCount(0);
    await expect(page.getByTestId("art-status")).toContainText("Alternate art saved to deck.");

    await panel.getByRole("button", { name: "Done" }).click();
    await page.getByTestId("save-button").click();
    await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
    await expect
      .poll(
        async () =>
          (await sql!`select print_id from deck_card_arts where deck_id = ${GUEST_DECK_ID}`).length,
      )
      .toBe(1);

    await page.reload();
    await expect(page.getByTestId("card-art-panel")).toHaveCount(0);
    const savedRow = page.locator('[data-testid="deck-entry"][data-card-name="Vi - Destructive"]');
    await expect(savedRow).toContainText("Alternate art");

    await page.getByRole("button", { name: "Card art for Vi - Destructive" }).click();
    const altTrigger = page
      .getByTestId("card-art-panel")
      .getByRole("button", { name: "Reset alt arts" });
    await altTrigger.click();
    const resetDialog = page.getByRole("dialog");
    await expect(resetDialog).toContainText("Reset alternate arts?");
    await expect(page.getByTestId("cancel-reset-alt-arts")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(resetDialog).toHaveCount(0);
    await expect(altTrigger).toBeFocused();
    await altTrigger.click();
    await page.getByTestId("cancel-reset-alt-arts").click();
    await expect(altTrigger).toBeFocused();
    await altTrigger.click();
    await page.getByTestId("confirm-reset-alt-arts").click();
    await expect(altTrigger).toBeFocused();
    await expect(page.getByTestId("art-status")).toContainText(
      "Alt arts reset to default printing.",
    );
    await expect(savedRow).toContainText("Default printing");
    await page.getByTestId("card-art-panel").getByRole("button", { name: "Done" }).click();
    await page.getByTestId("save-button").click();
    await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
    await expect
      .poll(
        async () =>
          (
            await sql!`select count(*)::int as n from deck_card_arts where deck_id = ${GUEST_DECK_ID}`
          )[0]!.n,
      )
      .toBe(0);
    await sql!.end();
  });

  test("practice board shows account playmat/card back, alt art on visible cards and hides opponent cards", async ({
    page,
  }) => {
    const sql = await db();
    test.skip(sql === null, "needs DATABASE_URL for the premium account and deck");
    await seedPremiumProfile(sql!, "playmat-fury", "cardback-chaos");
    const { list, cardArts } = legalArtDeck();
    await seedDeck(sql!, {
      id: PREMIUM_DECK_ID,
      ownerId: PREMIUM_ID,
      name: "Every Card Alt Art",
      list,
      cardArts,
    });
    const expectedUrls = new Set(
      Object.entries(cardArts).map(([name, printId]) => {
        const card = findCatalogCard(name)!;
        const option = cardArtChoices(card).alternates.find((alt) => alt.printId === printId)!;
        return option.artUrl!;
      }),
    );
    await stubImages(page);
    await signInPremium(page);
    await page.goto(
      `/practice?seed=7&vs=bot&first=p1&setup=auto&level=facil&p1=${PREMIUM_DECK_ID}`,
    );
    await page.getByRole("button", { name: "Keep hand" }).click();
    const start = page.getByRole("button", { name: "Start game" });
    const turn = page.locator("header").getByText(/^Turn \d/);
    await expect(start.or(turn)).toBeVisible();
    if (await start.isVisible()) await start.click();
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect(turn).toBeVisible();

    const you = page.locator('[data-area="you"]').first();
    const opponent = page.locator('[data-area="opponent"]').first();
    await expect(you).toHaveAttribute("data-playmat", "playmat-fury");
    await expect(you).toHaveAttribute("data-cardback", "cardback-chaos");
    await expect(opponent).toHaveAttribute("data-playmat", "playmat-archive-gold");
    await expect(opponent).toHaveAttribute("data-cardback", "cardback-archive-gold");
    await expect(page.getByRole("img", { name: "Your playmat" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Bot playmat" })).toBeVisible();
    expect(
      await you.evaluate(
        (el) => getComputedStyle(el.querySelector('[role="img"][data-playmat]')!).backgroundImage,
      ),
    ).toContain("playmat-fury.svg");

    // Own piles use the account card back texture.
    const ownBack = you.locator('[data-pile="main-deck"] > span > span').first();
    expect(await ownBack.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(
      "cardback-chaos.svg",
    );
    const opponentBack = opponent.locator('[data-pile="main-deck"] > span > span').first();
    expect(await opponentBack.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(
      "cardback-archive-gold.svg",
    );

    // Visible hand cards use the deck's alternate art URLs.
    const handArtUrls = await page
      .getByRole("list", { name: "Cards in your hand" })
      .locator('img[data-testid="card-art"]')
      .evaluateAll((imgs) =>
        imgs.map((img) => {
          const src = (img as HTMLImageElement).getAttribute("src") ?? "";
          const url = new URL(src, "http://localhost").searchParams.get("url") ?? "";
          return decodeURIComponent(url);
        }),
      );
    expect(handArtUrls.length).toBeGreaterThan(0);
    for (const url of handArtUrls) expect(expectedUrls.has(url), url).toBe(true);

    // Opponent hidden hand cards keep the generic label and the opponent's back.
    const hidden = opponent.locator('[data-hidden="true"]');
    expect(await hidden.count()).toBeGreaterThan(0);
    for (let i = 0; i < (await hidden.count()); i++) {
      await expect(hidden.nth(i)).toHaveAttribute("aria-label", "Hidden card");
      await expect(hidden.nth(i)).toHaveAttribute("data-cardback", "cardback-archive-gold");
      await expect(hidden.nth(i).locator("img")).toHaveCount(0);
    }
    for (const url of expectedUrls) {
      await expect(opponent).not.toContainText(url);
    }

    const fit = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    }));
    expect(fit.x).toBeLessThanOrEqual(0);
    expect(fit.y).toBeLessThanOrEqual(0);
    await sql!.end();
  });
});
