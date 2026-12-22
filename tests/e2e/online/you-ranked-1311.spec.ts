/**
 * E2E #1311 sem mock de API: duas contas jogam uma partida Ranked de verdade e
 * a tela You mostra a partida, o placar, a mão inicial e os pontos novos, iguais
 * aos do Leaderboard.
 *
 * Tudo sai do que a mesa mostrou: a mão lida no mulligan, o placar e os turnos
 * da tela de resultado, e os pontos do resultado Ranked.
 */
import path from "node:path";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";
import { AUTH_STATE_PATHS, E2E_EXTRA_ACCOUNTS } from "../support/auth-state";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  nextTestAuthState,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

/** Só um Postgres local (ou o do CI): o teste cria linhas em `auth.users`. */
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

const localDbUrl = localDatabaseUrl();
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
const dbAvailable = localDbUrl !== null && storeKind === "postgres";

test.skip(!dbAvailable, "Needs a local Postgres (DATABASE_URL), as the CI e2e-online job has.");

test.beforeAll(async () => {
  if (dbAvailable) fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

/**
 * No Supabase o signup insere em `auth.users` e um trigger cria o profile (o
 * nome que o adversário vê). O GoTrue dos E2E é um mock, então o teste faz essa
 * inserção para as duas contas.
 */
async function signUp(statePath: string): Promise<void> {
  const index = AUTH_STATE_PATHS.indexOf(statePath) - 1;
  const account = E2E_EXTRA_ACCOUNTS[index]!;
  const sql = postgres(localDbUrl!, { max: 1, onnotice: () => {} });
  try {
    const meta = sql.json({ display_name: `E2E Player ${index + 1}` });
    await sql`
      insert into auth.users (id, email, raw_user_meta_data)
      values (${account.id}, ${account.email}, ${meta})
      on conflict (id) do nothing`;
  } finally {
    await sql.end();
  }
}

async function player(browser: Browser) {
  const storageState = nextTestAuthState();
  await signUp(storageState);
  const context = await newAuthedContext(browser, {
    storageState,
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return { context, page: await context.newPage() };
}

/** Nomes (com o resto do rótulo) das cartas da mão no mulligan. */
async function mulliganHand(page: Page): Promise<string[]> {
  const cards = page
    .getByTestId("mulligan")
    .getByRole("list", { name: "Opening hand" })
    .locator("button[data-card-id]");
  await expect(cards).toHaveCount(4);
  return cards.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")!),
  );
}

const number = (value: number) => value.toLocaleString("en-US");

async function proof(testInfo: TestInfo, name: string, page: Page): Promise<void> {
  const directory = process.env.YOU_SHOTS_DIR;
  const body = await page.screenshot({
    fullPage: true,
    ...(directory ? { path: path.join(directory, `${name}.png`) } : {}),
  });
  await testInfo.attach(name, { body, contentType: "image/png" });
}

test("a real Ranked match shows up on You with its score, hand and the Leaderboard's points", async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const a = await player(browser);
  const b = await player(browser);
  try {
    await Promise.all([a.page.goto("/online?mode=ranked"), b.page.goto("/online?mode=ranked")]);
    await a.page.getByTestId("quick-match").click();
    await expect(a.page.getByTestId("queue-status")).toBeVisible();
    await b.page.getByTestId("quick-match").click();
    for (const { page } of [a, b]) {
      await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      await expect(page.getByTestId("match-table")).toBeVisible();
    }

    const seats = [
      { page: a.page, toss: "first" as const },
      { page: b.page, toss: "first" as const },
    ];
    await passSetup(seats, { target: "mulligan", steps: 80 });
    const hand = await mulliganHand(a.page);
    await proof(testInfo, "real-1-mulligan", a.page);
    await passSetup(seats, { steps: 80 });

    await clickHeaderButton(b.page, "Concede");
    await b.page.getByRole("button", { name: "Concede game" }).click();
    const result = a.page.getByTestId("game-result");
    await expect(result).toHaveAttribute("data-outcome", "win");
    const finalScore = result.getByLabel("Final score");
    const [you, opponent] = await finalScore.locator("dd").allTextContents();
    const opponentName = (await finalScore.locator("dt").nth(1).textContent())!.trim();
    const turns = Number(
      await result.getByLabel("Match summary").locator("dd").nth(1).textContent(),
    );
    const ranked = a.page.getByTestId("ranked-result");
    await expect(ranked).toHaveAttribute("data-state", "ready", { timeout: 15_000 });
    const before = Number(await a.page.getByTestId("ranked-result-previous").textContent());
    const delta = Number(
      (await a.page.getByTestId("ranked-result-delta").textContent())!.replace("+", "").trim(),
    );
    expect(delta).toBeGreaterThan(0);
    const after = before + delta;
    await expect(a.page.getByTestId("ranked-result-rating")).toHaveText(String(after));
    await proof(testInfo, "real-2-result", a.page);

    // A gravação da partida é assíncrona em relação à tela de resultado.
    await expect
      .poll(
        async () => {
          const response = await a.page.request.get("/api/me/matches?mode=ranked&limit=1");
          const body = (await response.json()) as {
            items: { opponent: { displayName: string } | null; ratingDelta: number | null }[];
          };
          return body.items[0];
        },
        { timeout: 20_000 },
      )
      .toMatchObject({ opponent: { displayName: opponentName }, ratingDelta: delta });
    const board = (await (await a.page.request.get("/api/leaderboard")).json()) as {
      me: { rank: number; rating: number; displayName: string };
    };
    expect(board.me.rating).toBe(after);

    await a.page.goto("/you");
    await expect(a.page.getByTestId("you")).toHaveAttribute("data-state", "ready");
    await expect(a.page.getByTestId("you-profile-name")).toHaveText(board.me.displayName);
    await expect(a.page.getByTestId("you-points")).toHaveText(number(after));
    await expect(a.page.getByTestId("you-position-link")).toHaveText(
      new RegExp(`^#${board.me.rank}\\b`),
    );

    const row = a.page.getByTestId("you-match").first();
    await expect(row).toContainText(opponentName);
    await expect(row).toContainText(`+${delta}`);
    await expect(row.getByTestId("you-match-score")).toHaveText(`${you}–${opponent}`);
    await row.locator("button[aria-expanded]").click();
    const panel = row.getByTestId("you-match-panel");
    await expect(panel).toHaveAttribute("data-state", "ready");
    await expect(panel).toContainText("Opening hand kept as dealt");
    await expect(panel).toContainText(`${number(before)} → ${number(after)}`);
    await expect(panel).toContainText(`${turns} turn`);
    const shown = await panel
      .getByRole("button", { name: /, see card$/ })
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label")!.replace(/, see card$/, "")),
      );
    // As mesmas quatro cartas que estavam na mão no mulligan.
    expect(shown).toHaveLength(hand.length);
    const left = [...hand];
    for (const name of shown) {
      const index = left.findIndex((label) => label.startsWith(`${name}, `));
      expect(index, `${name} was in the mulligan hand (${hand.join(" | ")})`).toBeGreaterThan(-1);
      left.splice(index, 1);
    }
    await proof(testInfo, "real-3-you", a.page);

    const leaderboard = await a.context.newPage();
    await leaderboard.goto("/leaderboard");
    const mine = leaderboard.getByTestId("leaderboard-me");
    await expect(mine).toContainText(number(after));
    await expect(mine).toContainText(`#${board.me.rank}`);
    await proof(testInfo, "real-4-leaderboard", leaderboard);

    // Do outro lado: a mesma partida como derrota, com os pontos de quem perdeu.
    await b.page.goto("/you");
    await expect(b.page.getByTestId("you")).toHaveAttribute("data-state", "ready");
    const lost = b.page.getByTestId("you-match").first();
    await expect(lost.getByTestId("you-match-score")).toHaveText(`${opponent}–${you}`);
    await expect(lost).toContainText(/[-−]\d+/);
    const other = (await (await b.page.request.get("/api/leaderboard")).json()) as {
      me: { rating: number };
    };
    await expect(b.page.getByTestId("you-points")).toHaveText(number(other.me.rating));
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
