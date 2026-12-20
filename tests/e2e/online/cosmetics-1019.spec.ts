/**
 * E2E online dos cosméticos (#1019): dois contextos reais + espectador.
 * p1 entra com conta premium (playmat Fury, card back Chaos) e deck salvo com
 * alt art em todas as cartas; p2 (conta logada) usa deck salvo do jogador com alt art. A mesa
 * de p1/p2 mostra o playmat/verso de cada assento e a alt art só das cartas
 * visíveis; o verso do oponente não vaza identidade; o espectador open-hand
 * (#929) vê as duas mãos, os dois playmats e as artes; frames de WS seguem sem
 * config/deckLists/segredo e sem alt art de mão oculta.
 */

import { createHmac } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { AUTH_STATE_PATH, E2E_PLAYER_ID } from "../support/auth-state";
import { cardArtChoices, getCardCatalog, validateDeck, type DeckList } from "@/lib/sim/cards";
import { newAuthedContext, startOnlineFixture, openPrivateRoom, selectLobbyDeck } from "./fixture";

const E2E_AUTH_SECRET = "e2e-cosmetics-local-secret";
const PREMIUM_ID = "22222222-2222-4222-8222-222222222222";
const PREMIUM_DECK_ID = "40494049-4049-4049-8049-404940494049";
const GUEST_DECK_ID = "50595059-5059-4059-8059-505950595059";
const SEED = 7;

let fixture: Awaited<ReturnType<typeof startOnlineFixture>>;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({ env: { ONLINE_TEST_AUTH_SECRET: E2E_AUTH_SECRET } });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on", trace: "on", screenshot: "on" });

function signToken(accountId: string): string {
  const encoded = Buffer.from(accountId, "utf8").toString("base64url");
  const signature = createHmac("sha256", E2E_AUTH_SECRET).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

async function initContext(context: BrowserContext, authToken?: string) {
  await context.addInitScript(
    ({ wsUrl, token }) => {
      const w = window as unknown as {
        __RIFTBOUND_ONLINE_WS_URL__?: string;
        __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string;
      };
      w.__RIFTBOUND_ONLINE_WS_URL__ = wsUrl;
      if (token !== undefined) w.__RIFTBOUND_ONLINE_AUTH_TOKEN__ = token;
    },
    { wsUrl: fixture.wsUrl, token: authToken },
  );
}

function altDeck(): { list: DeckList; cardArts: Record<string, string>; urls: string[] } {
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
  const urls: string[] = [];
  for (const card of candidates) {
    const alt = cardArtChoices(card).alternates.find((option) => option.artUrl !== null)!;
    cardArts[card.name] = alt.printId;
    urls.push(alt.artUrl!);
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
  return { list, cardArts, urls };
}

async function seed(
  sql: postgres.Sql,
  id: string,
  ownerId: string | null,
  name: string,
  list: DeckList,
  cardArts: Record<string, string>,
) {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${name}, ${list.legend}, ${list.champion}, 'standard', true)`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, cardName: string, count: number) => {
    const found = rows.find((row) => row.slot === slot && row.name === cardName);
    if (found) found.count += count;
    else rows.push({ name: cardName, slot, count });
  };
  for (const entry of list.mainDeck) add("main", entry.name, entry.count);
  for (const entry of list.runes) add("rune", entry.name, entry.count);
  for (const cardName of list.battlefields) add("battlefield", cardName, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
  for (const [cardName, printId] of Object.entries(cardArts)) {
    await sql`
      insert into deck_card_arts (deck_id, card_name, print_id)
      values (${id}, ${cardName}, ${printId})`;
  }
}

const visible = (locator: { isVisible(): Promise<boolean> }) =>
  locator.isVisible().catch(() => false);

async function passSetup(pages: readonly Page[]): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const done = await Promise.all(
      pages.map((page) => visible(page.getByTestId("match-header").getByText(/^Turn \d/))),
    );
    if (done.every(Boolean)) return;
    for (const page of pages) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) await pick.locator("[data-battlefield-index]").first().click();
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) await toss.getByRole("button", { name: "Go first" }).click();
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan))
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if ((await visible(start)) && (await start.isEnabled().catch(() => false))) {
          await start.click();
        }
      }
    }
    await pages[0]!.waitForTimeout(120);
  }
  throw new Error("interactive setup did not finish");
}

interface FrameRecorder {
  readonly frames: string[];
}
function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [] };
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

function frameAltArt(recorder: FrameRecorder): {
  readonly p1: Record<string, string>;
  readonly p2: Record<string, string>;
} {
  const result = { p1: {} as Record<string, string>, p2: {} as Record<string, string> };
  for (const raw of recorder.frames) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }
    const snapshot = (parsed.snapshot ?? parsed) as Record<string, unknown>;
    const alt = snapshot.altArt as
      { p1?: Record<string, string>; p2?: Record<string, string> } | undefined;
    if (alt?.p1 !== undefined) result.p1 = { ...result.p1, ...alt.p1 };
    if (alt?.p2 !== undefined) result.p2 = { ...result.p2, ...alt.p2 };
  }
  return result;
}

function expectFramesClean(recorder: FrameRecorder, forbidden: readonly string[]): void {
  expect(recorder.frames.length).toBeGreaterThan(0);
  for (const raw of recorder.frames) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }
    expect(parsed).not.toHaveProperty("config");
    expect(parsed).not.toHaveProperty("deckLists");
    for (const secret of forbidden) {
      expect(raw, `frame leaked ${secret}`).not.toContain(secret);
    }
  }
}

async function handArtUrls(page: Page, name: string): Promise<string[]> {
  return page
    .getByRole("list", { name })
    .locator('img[data-testid="card-art"]')
    .evaluateAll((imgs) =>
      imgs.map((img) => {
        const src = (img as HTMLImageElement).getAttribute("src") ?? "";
        const url = new URL(src, "http://localhost").searchParams.get("url") ?? "";
        return decodeURIComponent(url);
      }),
    );
}

test("online board and spectator show seat playmats/card backs and only visible alt art", async ({
  browser,
}) => {
  const url = process.env.DATABASE_URL;
  test.skip(
    url === undefined || url === "",
    "needs DATABASE_URL for saved decks and premium profile",
  );
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const { list, cardArts, urls } = altDeck();
  try {
    await sql`
      insert into auth.users (id, email, raw_user_meta_data)
      values (${PREMIUM_ID}, 'premium@riftbound.gg', '{"display_name":"Premium Patron"}'::jsonb)
      on conflict (id) do nothing`;
    await sql`
      update profiles
      set premium = true, display_name = 'Premium Patron', playmat_id = 'playmat-fury', cardback_id = 'cardback-chaos'
      where id = ${PREMIUM_ID}`;
    await seed(sql, PREMIUM_DECK_ID, PREMIUM_ID, "Premium Alt Art", list, cardArts);
    await seed(sql, GUEST_DECK_ID, E2E_PLAYER_ID, "Player Alt Art", list, cardArts);

    const contextA = await newAuthedContext(browser, {
      storageState: { cookies: [], origins: [] },
    });
    const contextB = await newAuthedContext(browser, { storageState: AUTH_STATE_PATH });
    const contextC = await newAuthedContext(browser);
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();
    await initContext(contextA, signToken(PREMIUM_ID));
    await initContext(contextB);
    await initContext(contextC);
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);
    const framesC = recordFrames(pageC);

    // p1 signs in (Premium) so the room page sends the account cosmetics in the DeckChoice.
    await pageA.goto("/login");
    await pageA.getByTestId("login-email").fill("premium@riftbound.gg");
    await pageA.getByTestId("login-password").fill("correcthorse");
    await pageA.getByTestId("login-submit").click();
    await expect(pageA).not.toHaveURL(/\/login$/);

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, `saved:${PREMIUM_DECK_ID}`);

    await pageB.goto(`/online/room/${code}`);
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, `saved:${GUEST_DECK_ID}`);

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await passSetup([pageA, pageB]);
    await expect(pageA.getByTestId("match-header").getByText(/^Turn \d/)).toBeVisible();

    // p1 board: own Fury/Chaos cosmetics, opponent defaults, visible hand alt art.
    const aYou = pageA.locator('[data-area="you"]').first();
    const aOpponent = pageA.locator('[data-area="opponent"]').first();
    await expect(aYou).toHaveAttribute("data-playmat", "playmat-fury");
    await expect(aYou).toHaveAttribute("data-cardback", "cardback-chaos");
    await expect(aOpponent).toHaveAttribute("data-playmat", "playmat-archive-gold");
    await expect(aOpponent).toHaveAttribute("data-cardback", "cardback-archive-gold");
    await expect(pageA.getByRole("img", { name: "Your playmat" })).toBeVisible();
    const aHand = await handArtUrls(pageA, "Cards in your hand");
    expect(aHand.length).toBeGreaterThan(0);
    for (const art of aHand) expect(urls).toContain(art);

    // p2 board: opponent side shows p1's playmat/back, hidden hand stays generic.
    const bYou = pageB.locator('[data-area="you"]').first();
    const bOpponent = pageB.locator('[data-area="opponent"]').first();
    await expect(bYou).toHaveAttribute("data-playmat", "playmat-archive-gold");
    await expect(bOpponent).toHaveAttribute("data-playmat", "playmat-fury");
    await expect(bOpponent).toHaveAttribute("data-cardback", "cardback-chaos");
    const bHidden = bOpponent.locator('[data-hidden="true"]');
    expect(await bHidden.count()).toBeGreaterThan(0);
    for (let index = 0; index < (await bHidden.count()); index++) {
      await expect(bHidden.nth(index)).toHaveAttribute("aria-label", "Hidden card");
      await expect(bHidden.nth(index)).toHaveAttribute("data-cardback", "cardback-chaos");
      await expect(bHidden.nth(index).locator("img")).toHaveCount(0);
    }
    const bHand = await handArtUrls(pageB, "Cards in your hand");
    expect(bHand.length).toBeGreaterThan(0);
    for (const art of bHand) expect(urls).toContain(art);
    // p2 never receives p1's hidden hand alt art while p1's hand is hidden.
    const altB = frameAltArt(framesB);
    expect(Object.keys(altB.p1)).toEqual([]);
    expect(JSON.stringify(altB.p1)).not.toContain("rifthunt.com");
    const altA = frameAltArt(framesA);
    expect(Object.keys(altA.p2)).toEqual([]);

    // Spectator open-hand (#929): both playmats, both open hands, both alt art maps.
    const c = pageC.getByTestId("spectator-table");
    const p1 = pageC.getByTestId("spectator-player-p1");
    const p2 = pageC.getByTestId("spectator-player-p2");
    await expect(p1).toHaveAttribute("data-playmat", "playmat-fury");
    await expect(p1).toHaveAttribute("data-cardback", "cardback-chaos");
    await expect(p2).toHaveAttribute("data-playmat", "playmat-archive-gold");
    await expect(p1.locator('[data-hidden="true"]')).toHaveCount(0);
    await expect(p2.locator('[data-hidden="true"]')).toHaveCount(0);
    const altC = frameAltArt(framesC);
    expect(Object.keys(altC.p1).length).toBeGreaterThan(0);
    expect(Object.keys(altC.p2).length).toBeGreaterThan(0);
    await expect(c.locator('[data-testid="table"]')).toBeVisible();
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", /.+/);

    // Frames clean: no config/deckLists, and p2's frames never carry p1's hidden art.
    expectFramesClean(framesA, ["config", "deckLists"]);
    expectFramesClean(framesB, ["config", "deckLists"]);
    expectFramesClean(framesC, ["config", "deckLists"]);
    const p2Frames = framesB.frames.join("\n");
    expect(p2Frames).not.toContain('"altArt":{"p1":{"');
    const p1Frames = framesA.frames.join("\n");
    expect(p1Frames).not.toContain('"altArt":{"p2":{"');

    await contextA.close();
    await contextB.close();
    await contextC.close();
  } finally {
    await sql.end();
  }
});
