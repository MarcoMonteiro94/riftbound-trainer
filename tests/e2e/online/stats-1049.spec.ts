/**
 * E2E de ingestão de estatísticas (S5, #1049) contra Postgres local/CI:
 * duas contas reais no navegador abrem uma sala privada casual, jogam pelo
 * setup normal e concedem; o servidor online grava uma linha em `match_history`
 * e o log estruturado `stats_ingest_recorded`, sem PII/token. O spec remove a
 * partida/sala ao final. Só roda com DATABASE_URL local (loopback); uma URL
 * parecida com produção aborta via guarda; sem banco, é pulado.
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

const localDb = optionalLocalStatsDatabase();
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
test.skip(
  localDb === null || storeKind !== "postgres",
  "Stats ingestion E2E needs a local test Postgres in DATABASE_URL (never production).",
);

let fixture: OnlineFixture | null = null;
let sql: postgres.Sql | null = null;
const createdMatchIds: string[] = [];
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
    for (const matchId of createdMatchIds) {
      await sql`delete from match_history where match_id = ${matchId}`;
    }
    for (const code of createdRoomCodes) {
      await sql`
        delete from match_history
        where room_id in (select id from online_rooms where code = ${code})`;
      await sql`delete from online_rooms where code = ${code}`;
    }
    await sql.end();
  }
});

test("a real two-account private match writes match_history and a structured stats_ingest_recorded log", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  if (fixture === null || sql === null) throw new Error("stats ingestion E2E fixture missing");
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  try {
    const wsUrl = fixture.wsUrl;
    for (const context of [contextA, contextB]) {
      await context.addInitScript((url) => {
        (
          window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }
        ).__RIFTBOUND_ONLINE_WS_URL__ = url;
      }, wsUrl);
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
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();

    await expect.poll(() => matchIdFromFrames(framesA), { timeout: 10_000 }).not.toBeNull();
    const matchId = matchIdFromFrames(framesA);
    if (matchId === null) throw new Error("missing matchId in WS frames");
    createdMatchIds.push(matchId);

    await clickHeaderButton(pageA, "Concede");
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expect(pageA.getByTestId("game-result")).toBeVisible();
    await expect(pageB.getByTestId("game-result")).toBeVisible();

    // #1117: the result card only offers "View in history" after match_history
    // is committed, so clicking it immediately resolves the detail (200).
    const historyLink = pageA.getByTestId("online-view-history");
    await expect(historyLink).toBeVisible();
    await expect(historyLink).toHaveAttribute("href", `/you/matches/${matchId}`);
    const detailResponse = pageA.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/me/matches/${matchId}`) &&
        response.request().method() === "GET",
    );
    await historyLink.click();
    await expect(pageA).toHaveURL(new RegExp(`/you/matches/${matchId}$`));
    expect((await detailResponse).status()).toBe(200);
    await expect(pageA.getByTestId("you-match-detail")).toHaveAttribute("data-state", "ready");
    await expect(pageA.getByTestId("you-match-not-found")).toHaveCount(0);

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
    expect(row.p1_account_id).not.toBe(row.p2_account_id);
    expect(row.winner_account_id).toBe(row.p2_account_id);
    expect(row.p1_deck_source).toBe("starter");
    expect(String(row.p1_legend)).toContain("Annie");
    expect(row.p2_deck_source).toBe("starter");
    expect(String(row.p2_legend)).toContain("Garen");
    expect(Number(row.duration_ms)).toBeGreaterThanOrEqual(0);
    expect(new Date(row.started_at as Date).getTime()).toBeLessThanOrEqual(
      new Date(row.finished_at as Date).getTime(),
    );
    const finishedMonth = new Date(row.finished_at as Date).toISOString().slice(0, 7);
    expect(row.season).toBe(finishedMonth);
    expect(String(row.room_id)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    const rowText = JSON.stringify(row);
    expect(rowText).not.toContain("@riftbound.gg");
    expect(rowText).not.toMatch(/\bAna\b/);
    expect(rowText).not.toContain("token");

    const logLines = fixture
      .logs()
      .split("\n")
      .flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as Record<string, unknown>;
          return typeof parsed === "object" && parsed !== null ? [parsed] : [];
        } catch {
          return [];
        }
      });
    const recorded = logLines.find(
      (entry) => entry.event === "stats_ingest_recorded" && entry.matchId === matchId,
    );
    expect(recorded, "stats_ingest_recorded log for the finished match").toMatchObject({
      level: "info",
      event: "stats_ingest_recorded",
      matchId,
      mode: "casual",
      season: finishedMonth,
    });
    const failed = logLines.find(
      (entry) => entry.event === "stats_ingest_failed" && entry.matchId === matchId,
    );
    expect(failed).toBeUndefined();
    const statsLogText = JSON.stringify(
      logLines.filter((entry) => String(entry.event).startsWith("stats_ingest")),
    );
    expect(statsLogText).not.toContain("@riftbound.gg");
    expect(statsLogText).not.toMatch(/\bAna\b/);
    expect(statsLogText).not.toContain("token");
    expect(statsLogText).not.toContain(String(row.p1_account_id));
    expect(statsLogText).not.toContain(String(row.p2_account_id));

    await testInfo.attach("stats-ingest-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
