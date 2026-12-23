/**
 * #1440: uma partida online real é gravada com os passos prontos; depois de uma
 * "mudança de regra" (os hashes gravados deixam de conferir com o que se refaz)
 * ela é reaberta pelo perfil e tocada até o fim. Só roda com DATABASE_URL local
 * (loopback) com a migration 0021; sem banco, é pulado.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { optionalLocalStatsDatabase } from "../../support/stats-database";
import { clickHeaderButton } from "../helpers";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";
import { passSetup } from "./setup";

const localDb = optionalLocalStatsDatabase();
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
test.skip(
  localDb === null || storeKind !== "postgres",
  "Replay steps E2E needs a local test Postgres in DATABASE_URL (never production).",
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

test("a recorded match keeps playing to the end after a rule change", async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  if (fixture === null || sql === null) throw new Error("replay steps E2E fixture missing");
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
    await createRoom(pageA, { name: "Ana" });
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    createdRoomCodes.push(code);

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");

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
    await pageA.getByRole("button", { name: "Keep hand" }).click();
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

    // Os passos prontos chegam ao banco logo depois do resultado.
    await expect
      .poll(
        async () => {
          const [row] = await sql!`
            select octet_length(frozen_steps) as bytes from match_replays
            where match_id = ${matchId}`;
          return Number(row?.bytes ?? 0);
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);

    // A "mudança de regra": refazer pelas jogadas não dá mais o que foi gravado.
    await sql`
      update match_replays
      set final_hash = '0000000000000000',
          checkpoints = '[{"step":0,"hash":"0000000000000000"}]'::jsonb
      where match_id = ${matchId}`;

    // Sem os passos guardados a partida não abre mais (o comportamento de antes).
    const [saved] = await sql`select frozen_steps from match_replays where match_id = ${matchId}`;
    await sql`update match_replays set frozen_steps = null where match_id = ${matchId}`;
    await pageA.goto(`/you/matches/${matchId}/replay`);
    await expect(pageA.getByRole("heading", { name: "No replay for this match" })).toBeVisible();
    await testInfo.attach("without-stored-steps", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await sql`
      update match_replays set frozen_steps = ${saved!.frozen_steps as Buffer}
      where match_id = ${matchId}`;

    // Reaberta pelo perfil e tocada jogada a jogada até o fim.
    await pageA.goto(`/you/matches/${matchId}`);
    await pageA.getByRole("link", { name: "Watch replay" }).click();
    const replay = pageA.getByTestId("replay");
    await expect(replay).toBeVisible();
    await expect(replay).toHaveAttribute("data-play", "0");
    let plays = 0;
    while ((await replay.getAttribute("data-done")) === null && plays < 200) {
      await pageA.keyboard.press("ArrowRight");
      plays += 1;
      await expect(replay).toHaveAttribute("data-play", String(plays));
    }
    expect(plays).toBeGreaterThan(3);
    await expect(replay).toHaveAttribute("data-done", "true");
    const result = pageA.getByTestId("replay-result");
    await expect(result.getByRole("heading")).toHaveText(/ wins$/);
    await expect(result).not.toContainText("A card or rule changed");
    await testInfo.attach("played-to-the-end", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await result.getByRole("button", { name: "View board" }).click();
    await expect(pageA.getByTestId("replay-board").locator("[data-card-id]").first()).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
