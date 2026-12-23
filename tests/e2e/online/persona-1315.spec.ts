/**
 * E2E #1315 (personas 1/5): um jogador entra na fila Casual, uma persona entra
 * no lugar de um humano depois da espera, joga a partida até o resultado e
 * aceita o pedido de Rematch. Roda em 1440x900 e 390x844; o nome do oponente é
 * um nick da tabela `personas` (nunca o nome do deck de torneio) e nenhum texto diz que é
 * uma persona/bot.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { TOURNAMENT_DECKS as DECKS } from "../../../src/lib/sim/cards";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

// O nick só existe na tabela `personas` (#1467).
test.skip(!process.env.DATABASE_URL, "persona nicks live in Postgres");

test.beforeAll(async () => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  for (const row of await sql<{ nick: string }[]>`select nick from personas`) {
    PERSONA_NICKS.add(row.nick);
  }
  await sql.end();
  fixture = await startOnlineFixture({
    env: {
      ONLINE_PERSONAS: "1",
      // This E2E covers the human vs persona queue (#1315); background
      // persona x persona tables (#1317) have their own suite.
      ONLINE_PERSONA_TABLES: "0",
      ONLINE_PERSONA_WAIT_MIN_MS: "150",
      ONLINE_PERSONA_WAIT_MAX_MS: "150",
      ONLINE_PERSONA_TURN_TIME_SCALE: "0.01",
      ONLINE_PERSONA_REMATCH_REFUSE_RATE: "0",
    },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const PERSONA_NICKS = new Set<string>();
const TOURNAMENT_NAMES = new Set(DECKS.map((deck) => deck.name));

interface Shape {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly mobile: boolean;
}

const SHAPES: readonly Shape[] = [
  { name: "desktop-1440x900", viewport: { width: 1440, height: 900 }, mobile: false },
  { name: "mobile-390x844", viewport: { width: 390, height: 844 }, mobile: true },
];

async function newContext(browser: Browser, shape: Shape): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    viewport: shape.viewport,
    ...(shape.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  await context.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return context;
}

async function playToEnd(page: Page): Promise<void> {
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    if (
      await page
        .getByTestId("game-result")
        .isVisible()
        .catch(() => false)
    )
      return;
    // The online response window: the neutral Pass lets the chain resolve.
    const done = await page.evaluate(() => {
      const visible = (element: HTMLElement): boolean => {
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
      };
      const labelOf = (element: HTMLElement): string =>
        (element.getAttribute("aria-label") ?? element.textContent ?? "")
          .trim()
          .replace(/\s+/g, " ");
      const enabled = (element: HTMLElement): boolean =>
        !(element as HTMLButtonElement).disabled &&
        element.getAttribute("aria-disabled") !== "true";
      const click = (element: HTMLElement): boolean => {
        if (!enabled(element)) return false;
        element.click();
        return true;
      };
      const responsePass = document.querySelector<HTMLElement>('[data-testid="response-pass"]');
      if (responsePass !== null && visible(responsePass) && click(responsePass))
        return "response-pass";

      const decision = document.querySelector<HTMLElement>('[data-testid="decision"]');
      if (decision !== null && visible(decision)) {
        const buttons = [...decision.querySelectorAll<HTMLElement>('button, [role="button"]')]
          .filter((button) => visible(button) && enabled(button))
          .filter((button) => {
            const label = labelOf(button);
            return !/^(Close|Cancel|Minimize|Setup|Show decision)$/i.test(label);
          });
        const pressed = (button: HTMLElement): boolean =>
          button.getAttribute("aria-pressed") === "true" ||
          button.getAttribute("data-selected") === "true";
        const confirm = buttons.find((button) =>
          /^(Confirm|Confirm play|Confirm target|Yes|No|Done|Resolve)/i.test(labelOf(button)),
        );
        const pick = confirm ?? buttons.find((button) => !pressed(button)) ?? buttons[0];
        if (pick !== undefined && click(pick)) return `decision:${labelOf(pick).slice(0, 30)}`;
      }

      const showDecision = [...document.querySelectorAll<HTMLElement>("button")].find(
        (button) => visible(button) && labelOf(button) === "Show decision",
      );
      if (showDecision !== undefined && click(showDecision)) return "show-decision";

      const chain = document.querySelector<HTMLElement>('[data-testid="chain-action"]');
      if (chain !== null && visible(chain) && click(chain)) {
        return `chain:${labelOf(chain).slice(0, 20)}`;
      }
      const endTurn = [...document.querySelectorAll<HTMLElement>("button")].find(
        (button) => visible(button) && /^End Turn/.test(labelOf(button)),
      );
      if (endTurn !== undefined && click(endTurn)) return "end-turn";
      return null;
    });
    if (done !== null) {
      await page.waitForTimeout(60);
      continue;
    }
    await page.waitForTimeout(60);
  }
  throw new Error("Persona match did not reach the result screen in time");
}

async function readSeed(page: Page): Promise<number> {
  const text = (await page.getByTestId("match-source").textContent()) ?? "";
  const match = /Seed (\d+)/.exec(text);
  if (match === null) throw new Error(`match-source has no seed: ${text}`);
  return Number(match[1]);
}

for (const shape of SHAPES) {
  test(`${shape.name}: Casual queue matches a persona, plays to the result and accepts a rematch`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const context = await newContext(browser, shape);
    const page = await context.newPage();

    await page.goto("/online");
    await page.getByTestId("play-go").click();
    // The table counts down (#1302) without saying who the opponent is.
    await expect(
      page.getByTestId("match-found-countdown").or(page.getByTestId("match-table")),
    ).toBeAttached({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, { timeout: 30_000 });
    await expect(page.getByTestId("match-table")).toBeVisible();

    // The plate shows the stored nick, never the tournament deck name.
    const opponentName = await page
      .getByTestId("player-plate-opponent")
      .getByTestId("player-name")
      .textContent({ timeout: 5_000 })
      .catch(() => null);
    const bodyText = (await page.evaluate(() => document.body.textContent ?? "")).replace(
      /\s+/g,
      " ",
    );
    expect(bodyText).not.toMatch(/\bpersona\b/i);
    expect(bodyText).not.toMatch(/simulated player/i);
    expect(opponentName, "opponent plate name").not.toBeNull();
    expect(PERSONA_NICKS.has(opponentName!.trim()), `opponent: ${opponentName}`).toBe(true);
    expect(TOURNAMENT_NAMES.has(opponentName!.trim())).toBe(false);

    const firstSeed = await readSeed(page);
    await passSetup([{ page, mobile: shape.mobile }], { target: "in-play" });
    await playToEnd(page);

    const result = page.getByTestId("game-result");
    await expect(result).toBeVisible();
    await expect(result).toContainText(/Match complete/);
    // No label tells the player it is a persona.
    expect(
      (await page.evaluate(() => document.body.textContent ?? "")).replace(/\s+/g, " "),
    ).not.toMatch(/\bpersona\b/i);

    const rematch = result.getByTestId("online-rematch");
    await expect(rematch).toBeVisible();
    if (shape.mobile) await rematch.tap();
    else await rematch.click();

    // The persona accepts quickly; a fresh match starts in the same room with a new seed.
    await expect(result).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect
      .poll(async () => readSeed(page).catch(() => firstSeed), { timeout: 20_000 })
      .not.toBe(firstSeed);

    await context.close();
  });
}
