/**
 * E2E de detalhes por partida (#1282) contra Postgres local/CI: duas contas
 * reais jogam uma sala privada casual do início ao fim — escolhem battlefield,
 * mulligan (p1 devolve 1 carta, p2 mantém), Start game, p1 encerra o turno 1 e
 * concede no turno 2. O servidor grava `match_history` + `match_history_deck_cards`
 * com firstPlayer, turnos, placar, battlefields, listas e mãos derivadas do
 * estado real; a API de histórico não expõe listas/mãos. Só roda com
 * DATABASE_URL local (loopback); sem banco, é pulado.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { optionalLocalStatsDatabase } from "../../support/stats-database";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  openPrivateRoom,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";

const localDb = optionalLocalStatsDatabase();
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
test.skip(
  localDb === null || storeKind !== "postgres",
  "History details E2E needs a local test Postgres in DATABASE_URL (never production).",
);

let fixture: OnlineFixture | null = null;
let sql: postgres.Sql | null = null;
const createdRoomCodes: string[] = [];

function recordFrames(page: Page): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return frames;
}

async function visible(page: Page, testId: string): Promise<boolean> {
  return page
    .getByTestId(testId)
    .isVisible()
    .catch(() => false);
}

/** Resolves/passes the Chain (e.g. Annie's end-of-turn trigger) until p2's turn starts. */
async function reachOpponentTurn(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const [headerA, headerB] = await Promise.all([
      pageA
        .getByTestId("match-header")
        .textContent()
        .catch(() => ""),
      pageB
        .getByTestId("match-header")
        .textContent()
        .catch(() => ""),
    ]);
    if (
      headerA !== null &&
      headerB !== null &&
      /Waiting/.test(headerA) &&
      /Your turn/.test(headerB)
    ) {
      return;
    }
    for (const page of [pageA, pageB]) {
      const action = page.getByTestId("chain-action");
      if (!(await visible(page, "chain-action"))) continue;
      if (!(await action.isEnabled().catch(() => false))) continue;
      const label = (await action.textContent())?.trim();
      if (label === "Resolve" || label === "Pass" || label === "Pass Focus") {
        await action.click();
        break;
      }
    }
    await pageA.waitForTimeout(50);
  }
  const debug = await Promise.all(
    [pageA, pageB].map((page) =>
      page
        .getByTestId("match-header")
        .textContent()
        .catch(() => null),
    ),
  );
  throw new Error(`Opponent turn did not start: ${JSON.stringify(debug)}`);
}

function matchIdFromFrames(frames: readonly string[]): string | null {
  for (let index = frames.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = JSON.parse(frames[index]!) as {
        type?: string;
        matchId?: unknown;
        snapshot?: { matchId?: unknown };
      };
      if (typeof parsed.snapshot?.matchId === "string") return parsed.snapshot.matchId;
      if (typeof parsed.matchId === "string") return parsed.matchId;
    } catch {
      // ignore non-JSON frames
    }
  }
  return null;
}

test.beforeAll(async () => {
  if (localDb === null || storeKind !== "postgres") return;
  fixture = await startOnlineFixture();
  sql = postgres(localDb, { max: 1, onnotice: () => {} });
});

test.afterAll(async () => {
  await fixture?.stop();
  if (sql !== null) {
    for (const code of createdRoomCodes) {
      await sql`
        delete from match_history
        where room_id in (select id from online_rooms where code = ${code})`;
      await sql`delete from online_rooms where code = ${code}`;
    }
    await sql.end();
  }
});

test("a real private match records setup details, deck cards and turns without exposing them", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  if (fixture === null || sql === null) throw new Error("history details E2E fixture missing");
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  try {
    for (const context of [contextA, contextB]) {
      await context.addInitScript((url) => {
        (
          window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }
        ).__RIFTBOUND_ONLINE_WS_URL__ = url;
      }, fixture.wsUrl);
    }
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const framesA = recordFrames(pageA);

    await pageA.goto("/online?seed=7");
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    createdRoomCodes.push(code);

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();

    // #1282: setup normal (battlefields 0/0, turn order, mulligan) -> jogo.
    await passSetup(
      [
        { page: pageA, toss: "first" },
        { page: pageB, toss: "second" },
      ],
      {
        target: "mulligan",
        steps: 80,
        message: "Setup did not reach the simultaneous mulligan",
      },
    );
    const openingA = pageA
      .getByTestId("mulligan")
      .getByRole("list", { name: "Opening hand" })
      .locator("button[data-card-id]");
    await expect(openingA).toHaveCount(4);
    const selectedCard = openingA.first();
    const selectedLabel = await selectedCard.getAttribute("aria-label");
    if (selectedLabel === null) throw new Error("selected hand card has no accessible label");
    const selectedName = selectedLabel.split(",")[0]!.trim();
    await selectedCard.click();
    await pageA.getByRole("button", { name: "Confirm mulligan" }).click();
    await pageB.getByRole("button", { name: "Keep hand" }).click();
    await expect(pageA.getByTestId("ready-to-start")).toBeVisible();
    await expect(pageB.getByTestId("ready-to-start")).toBeVisible();

    const startA = pageA.getByRole("button", { name: "Start game", exact: true });
    if (await startA.isVisible().catch(() => false)) await startA.click();
    else await pageB.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn 1/);
    await expect(pageB.getByTestId("match-header")).toContainText(/Turn 1/);

    await expect.poll(() => matchIdFromFrames(framesA), { timeout: 10_000 }).not.toBeNull();
    const matchId = matchIdFromFrames(framesA);
    if (matchId === null) throw new Error("missing matchId in WS frames");

    // p1 (quem começa) encerra o turno 1; no turno 2 p2 concede pelo header.
    await expect
      .poll(
        async () =>
          pageA
            .getByRole("button", { name: "End Turn", exact: true })
            .first()
            .isEnabled()
            .catch(() => false),
        { timeout: 10_000 },
      )
      .toBe(true);
    await pageA.getByRole("button", { name: "End Turn", exact: true }).first().click();
    await reachOpponentTurn(pageA, pageB);

    await clickHeaderButton(pageA, "Concede");
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toBeVisible();
    await expect(pageB.getByTestId("game-result")).toBeVisible();

    let row: Record<string, unknown> | undefined;
    await expect
      .poll(
        async () => {
          const rows = await sql!`select * from match_history where match_id = ${matchId}`;
          row = rows[0] as Record<string, unknown> | undefined;
          return row !== undefined;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    if (row === undefined) throw new Error("match_history row was not recorded");

    expect(row.match_id).toBe(matchId);
    expect(row.mode).toBe("casual");
    expect(row.end_reason).toBe("concede");
    expect(row.winner_seat).toBe("p2");
    expect(row.first_player).toBe("p1");
    expect(Number(row.turns)).toBe(2);
    expect(Number(row.p1_score)).toBe(0);
    expect(Number(row.p2_score)).toBe(0);
    expect(row.p1_battlefield).toBe("Void Gate");
    expect(row.p2_battlefield).toBe("Trifarian War Camp");

    expect(row.p1_opening_hand).toHaveLength(4);
    expect(row.p1_opening_hand).toContain(selectedName);
    expect(row.p1_mulligan_returned).toEqual([selectedName]);
    expect(row.p1_hand_kept).toHaveLength(4);
    expect(row.p2_opening_hand).toHaveLength(4);
    expect(row.p2_mulligan_returned).toEqual([]);
    expect(row.p2_hand_kept).toHaveLength(4);

    const deckTotals = await sql!`
      select seat, section, sum(copies)::int as copies
      from match_history_deck_cards
      where match_id = ${matchId}
      group by seat, section`;
    const totals = Object.fromEntries(
      deckTotals.map((entry) => [
        `${entry.seat as string}:${entry.section as string}`,
        entry.copies,
      ]),
    );
    expect(totals).toEqual({
      "p1:battlefield": 3,
      "p1:main": 40,
      "p1:rune": 12,
      "p2:battlefield": 3,
      "p2:main": 40,
      "p2:rune": 12,
    });
    const voidGate = await sql!`
      select seat, copies from match_history_deck_cards
      where match_id = ${matchId} and section = 'battlefield' and card_name = 'Void Gate'`;
    expect(voidGate).toEqual([{ seat: "p1", copies: 1 }]);

    // Privacidade: a API de histórico do próprio jogador não expõe listas/mãos.
    const detailResponse = await pageA.evaluate(async (id) => {
      const response = await fetch(`/api/me/matches/${id}`);
      return { status: response.status, body: await response.text() };
    }, matchId);
    expect(detailResponse.status).toBe(200);
    for (const forbidden of [
      "opening_hand",
      "mulligan_returned",
      "hand_kept",
      "deck_cards",
      "Fury Rune",
      "Pouty Poro",
    ]) {
      expect(detailResponse.body).not.toContain(forbidden);
    }

    await testInfo.attach("history-details-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
