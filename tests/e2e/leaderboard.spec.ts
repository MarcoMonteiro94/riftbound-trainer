/**
 * E2E do `/leaderboard` (#1048, #1300): o pódio contra a API real (Postgres
 * local de teste, nunca produção), os estados de tela com a resposta da API
 * simulada, e o layout em 1440x900, 1024x768, 390x844, 360x740 e 844x390, nos
 * temas escuro e claro. Screenshots do aceite: `LEADERBOARD_SHOTS_DIR=<pasta>`.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import type { LeaderboardEntry, LeaderboardPayload } from "../../src/lib/leaderboard";
import {
  board,
  fewPlayers,
  fullSeason,
  json,
  LONG_NAME,
  ME,
  mockLeaderboard,
  payload,
  PAST_SEASON,
  SEASON,
  stubCardArt,
  twoPlayers,
} from "./support/leaderboard-fixtures";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;
const THEMES = ["dark", "light"] as const;

function monthName(season: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(
    new Date(`${season}-01T00:00:00Z`),
  );
}

const monthLabel = (season: string) => `${monthName(season)} ${season.slice(0, 4)}`;

const screen = (page: Page) => page.getByTestId("leaderboard");
const rows = (page: Page) => page.getByTestId("leaderboard-row");
const slots = (page: Page) => page.getByTestId("podium-slot");
const myCard = (page: Page) => page.getByTestId("leaderboard-me");
const legendSelect = (page: Page) => page.getByRole("combobox", { name: "Legend" });
const seasonSelect = (page: Page) => page.getByRole("combobox", { name: "Season" });
const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search player" });

async function openLeaderboard(page: Page, path = "/leaderboard"): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(screen(page)).toHaveAttribute("data-state", "ready");
}

/** Temporada atual com os jogadores pedidos; a passada é a mesma com um campeão só. */
async function serve(page: Page, entries = fullSeason(), me?: string | null): Promise<void> {
  await stubCardArt(page);
  await mockLeaderboard(page, (season, _call, route) =>
    season === PAST_SEASON
      ? json(
          route,
          payload(board([{ name: "Past Champion", rating: 1810, wins: 20, losses: 10 }]), {
            season,
            me: null,
          }),
        )
      : json(route, payload(entries, { me })),
  );
}

test("guests are redirected from /leaderboard and get 401 from the API", async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await browser.newContext({ baseURL });
  await guest.clearCookies();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("/leaderboard");
    await expect(guestPage).toHaveURL(/\/login\?next=%2Fleaderboard|\/login\?next=\/leaderboard/);
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();

    const response = await guest.request.get("/api/leaderboard");
    expect(response.status()).toBe(401);
    expect(await response.json()).toMatchObject({ error: "unauthorized" });
    expect(response.headers()["cache-control"]).toBe("no-store");
  } finally {
    await guest.close();
  }
});

/** Só um Postgres local de teste; qualquer host remoto (Supabase/prod) fica de fora. */
function localDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1" ? raw : null;
  } catch {
    return null;
  }
}

test.describe("against the real API", () => {
  const PLAYER_A = "11111111-1111-4111-8111-111111111111";
  const RIVAL_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const FALLBACK_C = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const NO_PROFILE_D = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const LOW_E = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const PAST_F = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const OLD_SEASON = "2024-01";
  const HISTORY = [
    "30000000-0000-4000-8000-000000001300",
    "30000000-0000-4000-8000-000000001301",
  ] as const;
  const dbUrl = localDatabaseUrl();
  test.skip(dbUrl === null, "Needs a local test Postgres in DATABASE_URL (never production).");

  let sql: postgres.Sql | null = null;

  test.beforeAll(async () => {
    if (dbUrl === null) return;
    sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
    await sql`
      insert into auth.users (id, email, raw_user_meta_data) values
        (${PLAYER_A}, 'player@riftbound.gg', '{"display_name":"Player One"}'::jsonb),
        (${RIVAL_B}, 'rival@test.local', '{"display_name":"Rival Two"}'::jsonb),
        (${FALLBACK_C}, null, '{}'::jsonb),
        (${LOW_E}, 'low@test.local', '{"display_name":"Low Rated"}'::jsonb),
        (${PAST_F}, 'past@test.local', '{"display_name":"Past Champion"}'::jsonb)
      on conflict (id) do nothing`;
    await sql`
      insert into profiles (id, display_name) values
        (${PLAYER_A}, 'Player One'),
        (${RIVAL_B}, 'Rival Two'),
        (${FALLBACK_C}, null),
        (${LOW_E}, 'Low Rated'),
        (${PAST_F}, 'Past Champion')
      on conflict (id) do update set display_name = excluded.display_name`;
    await sql`
      insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses) values
        (${PLAYER_A}, ${SEASON}, 1350, 1380, 12, 8, 4),
        (${RIVAL_B}, ${SEASON}, 1500, 1520, 15, 10, 5),
        (${FALLBACK_C}, ${SEASON}, 1350, 1360, 12, 6, 6),
        (${NO_PROFILE_D}, ${SEASON}, 1250, 1260, 3, 1, 2),
        (${LOW_E}, ${SEASON}, 1100, 1200, 20, 5, 15),
        (${PAST_F}, ${OLD_SEASON}, 1800, 1810, 30, 20, 10)
      on conflict (account_id, season) do update set
        rating = excluded.rating,
        peak_rating = excluded.peak_rating,
        games = excluded.games,
        wins = excluded.wins,
        losses = excluded.losses`;
    for (const matchId of HISTORY) {
      await sql`
        insert into match_history (
          match_id, room_id, mode, season, started_at, finished_at, duration_ms,
          end_reason, winner_seat, p1_account_id, p2_account_id, winner_account_id,
          p1_deck_source, p1_deck_name, p1_legend, p1_champion,
          p2_deck_source, p2_deck_name, p2_legend, p2_champion
        ) values (
          ${matchId}, ${matchId}, 'ranked', ${SEASON}, now() - interval '1 hour',
          now(), 1000, 'victory', 'p1', ${RIVAL_B}, ${PLAYER_A}, ${RIVAL_B},
          'starter', 'Deck', 'Irelia - Blade Dancer', 'Irelia',
          'starter', 'Deck', 'Annie - Dark Child', 'Annie'
        ) on conflict (match_id) do update set finished_at = excluded.finished_at`;
    }
  });

  test.afterAll(async () => {
    if (sql === null) return;
    await sql`delete from match_history where match_id in ${sql([...HISTORY])}`;
    await sql.end();
  });

  test("shows the podium, your card and the list, and keeps private data out", async ({ page }) => {
    await stubCardArt(page);
    await openLeaderboard(page);

    await expect(screen(page).locator("header p")).toContainText(
      `Ranked, ${monthLabel(SEASON)} · 5 players · ends in`,
    );
    await expect(slots(page)).toHaveCount(3);
    await expect(slots(page).nth(1)).toContainText("Rival Two");
    await expect(slots(page).nth(1)).toContainText("Irelia");
    // Empate em pontos: os dois ficam em 2º.
    await expect(screen(page).getByRole("img", { name: "Second place" })).toHaveCount(2);
    await expect(myCard(page)).toContainText("Your position");
    await expect(myCard(page)).toContainText("#2");
    await expect(myCard(page)).toContainText("150 points behind Rival Two");
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toContainText("Player");
    await expect(rows(page).nth(0)).toContainText("–");
    await expect(rows(page).nth(1)).toContainText("Low Rated");

    await rows(page).nth(1).getByRole("button").click();
    await expect(rows(page).nth(1).getByRole("button")).toHaveAttribute("aria-expanded", "true");
    await expect(rows(page).nth(1).locator("dl")).toContainText("1,200");
    await expect(rows(page).nth(1).locator("dl")).toContainText("—");

    const text = await screen(page).innerText();
    expect(text).not.toContain("player@riftbound.gg");
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

    const api = await page.request.get(`/api/leaderboard?season=${SEASON}&accountId=${RIVAL_B}`);
    expect(api.status()).toBe(200);
    expect(api.headers()["cache-control"]).toContain("private");
    expect(api.headers()["cache-control"]).not.toContain("public");
    expect(api.headers()["vary"] ?? "").toContain("Cookie");
    const raw = JSON.stringify(await api.json());
    for (const account of [PLAYER_A, RIVAL_B, FALLBACK_C, NO_PROFILE_D, LOW_E, PAST_F]) {
      expect(raw).not.toContain(account);
    }
    expect(raw).not.toContain("@");
    for (const bad of ["season=2026-13", "season=0000-01", "limit=0"]) {
      expect((await page.request.get(`/api/leaderboard?${bad}`)).status()).toBe(400);
    }
  });

  test("searches, filters by Legend, changes season and plays Ranked", async ({ page }) => {
    await stubCardArt(page);
    await openLeaderboard(page);

    await searchBox(page).fill("low");
    await expect(page.getByTestId("leaderboard-podium")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("5");
    await searchBox(page).fill("");

    await legendSelect(page).selectOption("annie-dark-child");
    await expect(page).toHaveURL(/\/leaderboard\?legend=annie-dark-child$/);
    await expect(slots(page).nth(1)).toContainText("Player One");
    await expect(screen(page).getByText("Open spot")).toHaveCount(2);
    await page.reload();
    await expect(legendSelect(page)).toHaveValue("annie-dark-child");
    await page.goBack();
    await expect(page).toHaveURL(/\/leaderboard$/);
    await expect(legendSelect(page)).toHaveValue("");
    await expect(slots(page).nth(1)).toContainText("Rival Two");

    await seasonSelect(page).selectOption(OLD_SEASON);
    await expect(page).toHaveURL(new RegExp(`\\?season=${OLD_SEASON}$`));
    await expect(screen(page).locator("header p")).toContainText("final result");
    await expect(slots(page).nth(1)).toContainText("Past Champion");
    await expect(myCard(page)).toContainText("You didn’t play Ranked that season");
    await page.goBack();
    await expect(seasonSelect(page)).toHaveValue(SEASON);
    await expect(slots(page).nth(1)).toContainText("Rival Two");

    await page.getByTestId("leaderboard-play").click();
    await expect(page).toHaveURL(/\/online\?mode=ranked$/);
    await expect(page.getByTestId("mode-ranked")).toHaveAttribute("aria-checked", "true");

    // O atalho discreto da sala Ranked continua levando ao ranking.
    await page.getByTestId("leaderboard-link").click();
    await expect(page).toHaveURL(/\/leaderboard$/);
  });
});

test.describe("screen states", () => {
  test("loads with a skeleton, warns when slow and then shows the ranking", async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await stubCardArt(page);
    await mockLeaderboard(page, async (_season, _call, route) => {
      await gate;
      await json(route, payload(fullSeason()));
    });
    await page.goto("/leaderboard");

    const loading = page.getByTestId("leaderboard-loading");
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("status", { name: "Loading leaderboard" })).toBeVisible();
    await expect(screen(page)).toContainText("Still loading. This is taking longer than usual.");
    release();
    await expect(screen(page)).toHaveAttribute("data-state", "ready");
    await expect(screen(page)).not.toContainText("Still loading");
    await expect(screen(page)).toContainText("Showing the top 100 of 143. Search finds everyone.");
    await expect(rows(page)).toHaveCount(97);
  });

  test("keeps the filters when the server fails and retries", async ({ page }) => {
    await stubCardArt(page);
    await mockLeaderboard(page, (_season, call, route) =>
      call === 1
        ? json(route, { error: "internal_error" }, 500)
        : json(route, payload(fewPlayers())),
    );
    await page.goto("/leaderboard?legend=irelia-blade-dancer");
    const failed = page.getByTestId("leaderboard-error");
    await expect(failed).toHaveAttribute("role", "alert");
    await expect(failed).toContainText("Couldn’t load the leaderboard");
    await expect(screen(page)).not.toContainText("internal_error");
    await page.getByTestId("leaderboard-retry").click();
    await expect(screen(page)).toHaveAttribute("data-state", "ready");
    await expect(legendSelect(page)).toHaveValue("irelia-blade-dancer");
  });

  test("keeps the last ranking offline and turns Play Ranked off", async ({ page, context }) => {
    await serve(page);
    await openLeaderboard(page);
    await context.setOffline(true);
    await expect(screen(page)).toContainText(
      "You’re offline. This is the last ranking, from today",
    );
    await expect(myCard(page).getByRole("button", { name: "Play Ranked" })).toBeDisabled();
    await expect(rows(page).first()).toBeVisible();
    await context.setOffline(false);
    await expect(screen(page)).not.toContainText("You’re offline");
  });

  test("asks to sign in again when the session expired", async ({ page }) => {
    await mockLeaderboard(page, (_season, _call, route) =>
      json(route, { error: "unauthorized" }, 401),
    );
    // 204 mantém a página: o redirecionamento automático (#1169) não a troca no teste.
    await page.route("**/login**", (route) => route.fulfill({ status: 204 }));
    await page.goto(`/leaderboard?season=${PAST_SEASON}`);
    await expect(page.getByTestId("leaderboard-session-expired")).toContainText(
      "Your session expired",
    );
    await expect(page.getByTestId("leaderboard-sign-in")).toHaveAttribute(
      "href",
      `/login?next=${encodeURIComponent(`/leaderboard?season=${PAST_SEASON}`)}`,
    );
  });

  test("says that a broken season link does not exist and goes back", async ({ page }) => {
    await serve(page);
    await page.goto("/leaderboard?season=bad&season=2025-11");
    await expect(page.getByTestId("invalid-season")).toContainText("That season doesn’t exist");
    await page.getByRole("button", { name: "See this season" }).click();
    await expect(page).toHaveURL(/\/leaderboard$/);
    await expect(screen(page)).toHaveAttribute("data-state", "ready");
  });

  test("invites the first match of an empty season and links to the last one", async ({ page }) => {
    await stubCardArt(page);
    await mockLeaderboard(page, (season, _call, route) =>
      json(route, payload([], { season, me: null })),
    );
    await openLeaderboard(page);
    const empty = page.getByTestId("leaderboard-empty");
    await expect(empty).toContainText("No Ranked matches this season yet");
    await expect(empty.getByRole("link", { name: "Play Ranked" })).toHaveAttribute(
      "href",
      "/online?mode=ranked",
    );
    await empty.getByRole("button", { name: `See ${monthName(PAST_SEASON)}` }).click();
    await expect(page).toHaveURL(new RegExp(`\\?season=${PAST_SEASON}$`));
    // Uma temporada passada sem ninguém não existe.
    await expect(page.getByTestId("invalid-season")).toBeVisible();
  });

  test("leaves open spots when only two have played", async ({ page }) => {
    await serve(page, twoPlayers());
    await openLeaderboard(page);
    await expect(screen(page).getByText("Open spot")).toHaveCount(1);
    await expect(rows(page)).toHaveCount(0);
    await expect(myCard(page)).toContainText("48 points behind mirella.deck");
  });

  test("shows who is behind you when you are first", async ({ page }) => {
    await serve(page, fullSeason(1));
    await openLeaderboard(page);
    await expect(myCard(page)).toContainText("#1 Master");
    await expect(myCard(page)).toContainText("You lead by 6 points");
    await expect(myCard(page)).toContainText("tideturner_77 is right behind");
  });

  test("adds your row at the end when you are outside the top 100", async ({ page }) => {
    await serve(page, fullSeason(127));
    await openLeaderboard(page);
    await expect(rows(page)).toHaveCount(98);
    await expect(rows(page).last()).toHaveAttribute("data-me", "true");
    await expect(rows(page).last()).toContainText("127");
    await expect(rows(page).last()).toContainText("You");
  });

  test("invites you to play when you have no match this season", async ({ page }) => {
    await serve(page, fewPlayers(), null);
    await openLeaderboard(page);
    await expect(myCard(page)).toContainText("You haven’t played Ranked this season");
    await expect(myCard(page)).toContainText("Everyone starts at 1,500 points, in Silver.");
    await expect(page.getByTestId("leaderboard-play")).toBeVisible();
  });

  test("dims the board while the next season loads", async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await stubCardArt(page);
    await mockLeaderboard(page, async (season, call, route) => {
      if (call > 1) await gate;
      await json(route, payload(fewPlayers(), { season }));
    });
    await openLeaderboard(page);
    await seasonSelect(page).selectOption(PAST_SEASON);
    await expect(page.getByTestId("leaderboard-board")).toHaveAttribute("aria-busy", "true");
    await expect(seasonSelect(page)).toHaveValue(PAST_SEASON);
    release();
    await expect(page.getByTestId("leaderboard-board")).toHaveAttribute("aria-busy", "false");
    await expect(screen(page).locator("header p")).toContainText("final result");
  });

  test("names what was searched when nothing matches and clears it", async ({ page }) => {
    await serve(page);
    await openLeaderboard(page);
    await legendSelect(page).selectOption("annie-dark-child");
    await searchBox(page).fill("zzz");
    await expect(page.getByTestId("leaderboard-none")).toContainText(
      "No one called “zzz” played Annie most this season.",
    );
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(searchBox(page)).toHaveValue("");
    await expect(legendSelect(page)).toHaveValue("");
    await expect(page).toHaveURL(/\/leaderboard$/);
    await expect(page.getByTestId("leaderboard-podium")).toBeVisible();
  });

  test("opens one row at a time with the details", async ({ page }) => {
    await serve(page, fewPlayers());
    await openLeaderboard(page);
    const first = rows(page).nth(1).getByRole("button");
    const last = rows(page).nth(2).getByRole("button");
    await first.click();
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(rows(page).nth(1).locator("dl")).toContainText("Jinx, Loose Cannon");
    await expect(rows(page).nth(1).locator("dl")).toContainText("Peak");
    await last.click();
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(rows(page).nth(2).locator("dl")).toContainText("—");
    await last.click();
    await expect(screen(page).locator("dl")).toHaveCount(0);
  });
});

/** Caixas do pódio, do seu cartão e da lista: não podem andar quando os dados chegam. */
async function frame(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="leaderboard"]')!;
    const podium = root.querySelector("ol")!;
    const card = podium.parentElement!.children[1]!;
    const list = podium.parentElement!.nextElementSibling!;
    const box = (element: Element) => element.getBoundingClientRect();
    return [box(podium).bottom, box(card).top, box(card).height, box(list).top].map(Math.round);
  });
}

/** Alvos, contraste AA, rolagem horizontal e nomes cortados da tela pronta. */
async function audit(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="leaderboard"]')!;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255] as const;
    };
    type Color = readonly [number, number, number, number];
    const over = (top: Color, bottom: Color): Color => [
      top[0] * top[3] + bottom[0] * (1 - top[3]),
      top[1] * top[3] + bottom[1] * (1 - top[3]),
      top[2] * top[3] + bottom[2] * (1 - top[3]),
      1,
    ];
    const background = (element: Element): Color => {
      const layers: Color[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const color = rgba(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      return layers.reverse().reduce((base, layer) => over(layer, base), [255, 255, 255, 1]);
    };
    const luminance = (color: Color) => {
      const [r, g, b] = [color[0], color[1], color[2]].map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 1 && rect.height > 1 && style.visibility !== "hidden";
    };

    const contrast: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || element.tagName === "OPTION" || !visible(element)) continue;
      if (element.closest("button:disabled")) continue;
      const style = getComputedStyle(element);
      const behind = background(element);
      const front = over(rgba(style.color), behind);
      const [light, dark] = [luminance(front), luminance(behind)].sort((a, b) => b - a);
      const ratio = (light! + 0.05) / (dark! + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) contrast.push(`${text.slice(0, 30)} ${ratio.toFixed(2)}`);
    }

    const targets = [...root.querySelectorAll("a[href], button, input, select")]
      .filter(visible)
      .map((element) => ({
        name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30),
        width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height,
      }))
      .filter((target) => target.height < 44 || target.width < 44);

    const long = [...root.querySelectorAll<HTMLElement>("b[title]")].filter(
      (element) => visible(element) && element.title.startsWith("The Undefeated"),
    );
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      contrast,
      targets,
      long: long.map((element) => ({
        title: element.title,
        ellipsis: getComputedStyle(element).textOverflow,
        inside:
          element.getBoundingClientRect().right <= document.documentElement.clientWidth &&
          element.getBoundingClientRect().height < 40,
      })),
    };
  });
}

async function setTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((value) => localStorage.setItem("riftbound.theme", value), theme);
}

test("fits every size in both themes, keeps 44px targets and AA, and does not jump", async ({
  page,
}) => {
  test.setTimeout(240_000);
  let release: () => void = () => {};
  let gate = Promise.resolve();
  let entries = fullSeason();
  await stubCardArt(page);
  await mockLeaderboard(page, async (_season, _call, route) => {
    await gate;
    await json(route, payload(entries));
  });
  await openLeaderboard(page);

  for (const theme of THEMES) {
    for (const viewport of VIEWPORTS) {
      const where = `${theme} ${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await setTheme(page, theme);

      // Temporada cheia: carregando e pronto ocupam as mesmas caixas.
      entries = fullSeason();
      gate = new Promise<void>((resolve) => (release = resolve));
      await page.reload();
      await expect(page.getByTestId("leaderboard-loading")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const loading = await frame(page);
      release();
      await expect(screen(page)).toHaveAttribute("data-state", "ready");
      const ready = await frame(page);
      for (const [index, value] of ready.entries()) {
        expect(Math.abs(value - loading[index]!), `${where} jump ${index}`).toBeLessThanOrEqual(2);
      }

      // Poucos jogadores com um nome muito longo: nada cortado nem fora da tela.
      entries = fewPlayers();
      await page.reload();
      await expect(screen(page)).toHaveAttribute("data-state", "ready");
      const found = await audit(page);
      expect(found.overflow, `${where} horizontal scroll`).toBeLessThanOrEqual(0);
      expect(found.targets, `${where} targets`).toEqual([]);
      expect(found.contrast, `${where} contrast`).toEqual([]);
      expect(found.long.length, `${where} long name`).toBeGreaterThan(0);
      for (const name of found.long) {
        expect(name, where).toEqual({ title: LONG_NAME, ellipsis: "ellipsis", inside: true });
      }

      await rows(page).first().getByRole("button").click();
      expect((await audit(page)).contrast, `${where} open row contrast`).toEqual([]);
    }
  }
});

test("draws the skeleton row separators like the real rows in both themes", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORTS[1]!);
  await stubCardArt(page);
  const borderTops = (selector: string) =>
    page.evaluate(
      (value) =>
        [...document.querySelectorAll<HTMLElement>(value)].map((element) => {
          const style = getComputedStyle(element);
          return `${style.borderTopStyle} ${style.borderTopWidth} ${style.borderTopColor}`;
        }),
      selector,
    );

  for (const theme of THEMES) {
    await page.unroute("**/api/leaderboard**");
    await page.route("**/api/leaderboard**", () => new Promise(() => {}));
    await page.goto("/leaderboard");
    await setTheme(page, theme);
    await page.reload();
    await expect(page.getByTestId("leaderboard-loading")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const skeleton = await borderTops('[data-testid="leaderboard-skeleton-row"]');
    expect(skeleton, `${theme} skeleton rows`).toHaveLength(7);

    await page.unroute("**/api/leaderboard**");
    await mockLeaderboard(page, (_season, _call, route) => json(route, payload(fullSeason())));
    await page.reload();
    await expect(screen(page)).toHaveAttribute("data-state", "ready");
    const real = await borderTops('[data-testid="leaderboard-row"]');
    expect(real.length, `${theme} real rows`).toBeGreaterThan(skeleton.length);
    expect(real[1], `${theme} real separator`).toContain("1px");
    expect(real[1], `${theme} real separator`).not.toContain("none");
    expect(skeleton.slice(1), `${theme} skeleton separators`).toEqual(
      real.slice(1, skeleton.length),
    );
  }
});

test("starts the content at the same height in every state at 1024x768", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORTS[1]!);
  await stubCardArt(page);
  const contentTop = async () => {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return page.evaluate(() => {
      const root = document.querySelector('[data-testid="leaderboard"]')!;
      const header = root.querySelector("header")!;
      const content = header.nextElementSibling!;
      return Math.round(content.getBoundingClientRect().top * 10) / 10;
    });
  };
  const tops: Record<string, number> = {};

  await mockLeaderboard(page, (_season, _call, route) => json(route, payload(fullSeason())));
  await openLeaderboard(page);
  tops.normal = await contentTop();
  await page.unroute("**/api/leaderboard**");

  await mockLeaderboard(page, (_season, _call, route) =>
    json(route, { error: "internal_error" }, 500),
  );
  await page.goto("/leaderboard");
  await expect(page.getByTestId("leaderboard-error")).toBeVisible();
  tops.error = await contentTop();
  await page.unroute("**/api/leaderboard**");

  await mockLeaderboard(page, (_season, _call, route) =>
    json(route, { error: "unauthorized" }, 401),
  );
  await page.route("**/login**", (route) => route.fulfill({ status: 204 }));
  await page.goto("/leaderboard");
  await expect(page.getByTestId("leaderboard-session-expired")).toBeVisible();
  tops.expired = await contentTop();
  await page.unroute("**/api/leaderboard**");

  await mockLeaderboard(page, (_season, _call, route) => json(route, payload(fullSeason())));
  await page.goto("/leaderboard?season=bad");
  await expect(page.getByTestId("invalid-season")).toBeVisible();
  tops.invalid = await contentTop();

  for (const [name, top] of Object.entries(tops)) {
    expect(
      Math.abs(top - tops.normal!),
      `${name} starts at ${top}, normal at ${tops.normal}`,
    ).toBeLessThanOrEqual(1);
  }
});

test("shows a visible focus on every control", async ({ page }) => {
  await serve(page, fewPlayers());
  await openLeaderboard(page);
  for (const theme of THEMES) {
    await setTheme(page, theme);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await openLeaderboard(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await searchBox(page).focus();
      const unmarked: string[] = [];
      let seen = 0;
      for (let step = 0; step < 8; step += 1) {
        const focused = await page.evaluate(() => {
          const element = document.activeElement as HTMLElement;
          if (!element.closest('[data-testid="leaderboard"]')) return null;
          const style = getComputedStyle(element);
          return {
            name: element.getAttribute("aria-label") ?? element.textContent?.slice(0, 30) ?? "",
            marked:
              (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
              style.boxShadow !== "none",
          };
        });
        if (focused === null) break;
        seen += 1;
        if (!focused.marked) unmarked.push(focused.name);
        await page.keyboard.press("Tab");
      }
      expect(seen).toBeGreaterThanOrEqual(5);
      expect(unmarked, `${viewport.width}px ${theme} focus`).toEqual([]);
    }
  }
});

/** Larguras em que o cartão "Your position" muda de composição (#1350). */
const CARD_WIDTHS = [
  { width: 980, height: 768 },
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
  { width: 1199, height: 820 },
] as const;
const CARD_POSITIONS = [1, 34, 345, 1234] as const;
/** Platinum (1,700–1,799) é o nome de rank mais longo. */
const LONGEST_RANK_POINTS = 1735;

function meAt(position: number): LeaderboardEntry {
  return {
    rank: position,
    displayName: ME,
    rating: LONGEST_RANK_POINTS,
    peakRating: 1750,
    games: 20,
    wins: 11,
    losses: 9,
    legend: "Irelia - Blade Dancer",
    lastMatchAt: new Date().toISOString(),
  };
}

function cardPayload(position: number, past: boolean): LeaderboardPayload {
  const me = meAt(position);
  const rival = {
    ...me,
    rank: position === 1 ? 2 : position - 1,
    displayName: "Rook",
    rating: position === 1 ? LONGEST_RANK_POINTS - 10 : LONGEST_RANK_POINTS + 10,
  };
  return payload(position === 1 ? [me, rival] : [rival, me], {
    season: past ? PAST_SEASON : SEASON,
    players: 2000,
    me: ME,
  });
}

/** Caixas reais do emblema, posição, rank e pontos, e se o texto está inteiro. */
async function cardBoxes(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const card = document.querySelector<HTMLElement>('[data-testid="leaderboard-me"]')!;
    const row = card.firstElementChild as HTMLElement;
    const emblem = row.querySelector("svg")!;
    const middle = row.children[1] as HTMLElement;
    const lines = middle.querySelectorAll("p");
    const mpos = lines[1]!;
    const position = mpos.querySelector("span")!;
    const rank = mpos.querySelector("b")!;
    const points = row.children[2] as HTMLElement;
    const textBox = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const boxes = {
      emblem: emblem.getBoundingClientRect(),
      position: textBox(position),
      rank: textBox(rank),
      points: textBox(points),
    };
    const pairs = Object.entries(boxes);
    const overlaps: string[] = [];
    for (let i = 0; i < pairs.length; i += 1) {
      for (let j = i + 1; j < pairs.length; j += 1) {
        const [aName, a] = pairs[i]!;
        const [bName, b] = pairs[j]!;
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (width > 0.5 && height > 0.5) overlaps.push(`${aName}-${bName}`);
      }
    }
    const gap = (a: DOMRect, b: DOMRect) =>
      Math.round(
        Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom) * 100,
      ) / 100;
    const box = card.getBoundingClientRect();
    const margins = pairs.map(([, rect]) => ({
      left: rect.left - box.left,
      right: box.right - rect.right,
      top: rect.top - box.top,
      bottom: box.bottom - rect.bottom,
    }));
    return {
      text: mpos.textContent?.replace(/\s+/g, " ").trim() ?? "",
      points: points.textContent?.trim() ?? "",
      note: lines[0]!.textContent?.trim() ?? "",
      overlaps,
      rankPoints: gap(boxes.rank, boxes.points),
      emblemPosition: gap(boxes.emblem, boxes.position),
      inside: margins.every(
        (margin) => margin.left >= 8 && margin.right >= 8 && margin.top >= 8 && margin.bottom >= 8,
      ),
      cardHeight: Math.round(box.height * 10) / 10,
    };
  });
}

/** Altura do cartão do esqueleto de carregando. */
async function skeletonCardHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="leaderboard-loading"]')!;
    const card = root.querySelector("ol")!.parentElement!.children[1]!;
    return Math.round(card.getBoundingClientRect().height * 10) / 10;
  });
}

test("keeps position, rank, emblem and points apart at 980 to 1199 px", async ({ page }) => {
  test.setTimeout(240_000);
  let current = cardPayload(CARD_POSITIONS[0], false);
  await stubCardArt(page);
  await mockLeaderboard(page, (_season, _call, route) => json(route, current));
  await openLeaderboard(page);

  const heights = new Map<string, number>();
  for (const theme of THEMES) {
    await setTheme(page, theme);
    for (const past of [false, true]) {
      for (const position of CARD_POSITIONS) {
        current = cardPayload(position, past);
        await page.goto(past ? `/leaderboard?season=${PAST_SEASON}` : "/leaderboard");
        await expect(screen(page)).toHaveAttribute("data-state", "ready");
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(myCard(page)).toContainText(past ? "Your final position" : "Your position");
        for (const viewport of CARD_WIDTHS) {
          await page.setViewportSize(viewport);
          const where = `${theme} ${past ? "past" : "current"} #${position} ${viewport.width}x${viewport.height}`;
          const boxes = await cardBoxes(page);
          expect(boxes.text, `${where}: position and rank`).toBe(`#${position} Platinum`);
          expect(boxes.points, `${where}: points`).toBe("1,735");
          expect(boxes.note, `${where}: note`).toBe(past ? "Your final position" : "Your position");
          expect.soft(boxes.overlaps, `${where}: overlaps`).toEqual([]);
          expect.soft(boxes.rankPoints, `${where}: rank to points`).toBeGreaterThanOrEqual(8);
          expect
            .soft(boxes.emblemPosition, `${where}: emblem to position`)
            .toBeGreaterThanOrEqual(8);
          expect.soft(boxes.inside, `${where}: margins to the card border`).toBe(true);
          const key = `${theme} ${past ? "past" : "current"} ${viewport.width}`;
          const height = heights.get(key) ?? boxes.cardHeight;
          heights.set(key, height);
          expect
            .soft(Math.abs(boxes.cardHeight - height), `${where}: card height`)
            .toBeLessThanOrEqual(1);
        }
      }
    }
  }
});

test("keeps the skeleton card at the loaded card height from 980 to 1199 px", async ({ page }) => {
  test.setTimeout(240_000);
  let loaded: LeaderboardPayload | null = null;
  await stubCardArt(page);
  await mockLeaderboard(page, (_season, _call, route) =>
    loaded === null ? new Promise(() => {}) : json(route, loaded),
  );
  await page.goto("/leaderboard");

  for (const theme of THEMES) {
    await setTheme(page, theme);
    for (const viewport of CARD_WIDTHS) {
      await page.setViewportSize(viewport);
      loaded = null;
      await page.reload();
      await expect(page.getByTestId("leaderboard-loading")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const skeleton = await skeletonCardHeight(page);

      loaded = payload(fullSeason());
      await page.reload();
      await expect(screen(page)).toHaveAttribute("data-state", "ready");
      await expect(myCard(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const ready = (await cardBoxes(page)).cardHeight;
      expect(
        Math.abs(ready - skeleton),
        `${theme} ${viewport.width}px skeleton ${skeleton} vs loaded ${ready}`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test("saves the acceptance screenshots", async ({ page }) => {
  const folder = process.env.LEADERBOARD_SHOTS_DIR;
  test.skip(!folder, "Set LEADERBOARD_SHOTS_DIR to save the review screenshots.");
  test.setTimeout(600_000);
  const states = [
    { name: "full-season", season: SEASON, data: () => payload(fullSeason()) },
    { name: "few-players", season: SEASON, data: () => payload(fewPlayers()) },
    { name: "not-played", season: SEASON, data: () => payload(fullSeason(), { me: null }) },
    {
      name: "past-season",
      season: PAST_SEASON,
      data: () => payload(fullSeason(45), { season: PAST_SEASON }),
    },
    { name: "loading", season: SEASON, data: null },
  ];
  await page.goto("/leaderboard?season=bad");

  for (const state of states) {
    await page.unroute("**/api/leaderboard**");
    await mockLeaderboard(page, (_season, _call, route) =>
      state.data === null ? new Promise(() => {}) : json(route, state.data()),
    );
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of THEMES) {
        await setTheme(page, theme);
        await page.goto(
          state.season === SEASON ? "/leaderboard" : `/leaderboard?season=${state.season}`,
        );
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        if (state.data === null) {
          await expect(page.getByTestId("leaderboard-loading")).toBeVisible();
        } else {
          await expect(screen(page)).toHaveAttribute("data-state", "ready");
          await page.waitForLoadState("networkidle");
        }
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.screenshot({
          path: `${folder}/${state.name}-${viewport.width}-${theme}.png`,
        });
      }
    }
  }
});
