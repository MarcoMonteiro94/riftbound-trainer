/**
 * #1266 (online, real room, no injected game state): a delayed server `state`
 * arriving between selecting a card and confirming must keep the selection
 * while the same action is still legal in the new state, and clear it once the
 * action is no longer legal. The WebSocket only holds real `state` frames
 * briefly so the race is deterministic.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import {
  newAuthedContext,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";
import { AUTH_STATE_PATH, AUTH_STATE_PATHS, E2E_PLAYER_ID } from "../support/auth-state";

let fixture: OnlineFixture;

const P1_DECK_ID = "f1266000-0000-4000-8000-000000000001";
const P1_DECK: DeckList = {
  legend: "Jax - Grandmaster At Arms",
  champion: "Jax - Unmatched",
  mainDeck: [
    { name: "Jax - Unmatched", count: 1 },
    { name: "Determined Sentry", count: 3 },
    { name: "Steel Paws", count: 3 },
    { name: "Adaptatron", count: 3 },
    { name: "Affectionate Poro", count: 3 },
    { name: "Allay, Eager Admirer", count: 3 },
    { name: "Alpha Wildclaw", count: 3 },
    { name: "Ancient Henge", count: 3 },
    { name: "Apprentice Smith", count: 3 },
    { name: "Arachnoid Horror", count: 3 },
    { name: "Arena Bar", count: 3 },
    { name: "Armored Tusker", count: 3 },
    { name: "Astral Heron", count: 3 },
    { name: "Avalanche", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Body Rune", count: 6 },
  ],
  battlefields: ["Windswept Hillock", "Altar to Unity", "Navori Fighting Pit"],
};

async function seedDeck(
  sql: postgres.Sql,
  id: string,
  ownerId: string,
  name: string,
  deck: DeckList,
): Promise<void> {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${name}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, name: string, count: number) => {
    const found = rows.find((row) => row.slot === slot && row.name === name);
    if (found) found.count += count;
    else rows.push({ name, slot, count });
  };
  for (const entry of deck.mainDeck) add("main", entry.name, entry.count);
  for (const entry of deck.runes) add("rune", entry.name, entry.count);
  for (const name of deck.battlefields) add("battlefield", name, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
}

const dbUrl = () => {
  const url = process.env.DATABASE_URL;
  return url === undefined || url === "" ? null : url;
};

test.skip(dbUrl() === null, "needs DATABASE_URL for the fixed saved deck (CI online job)");

// As duas metades compartilham o deck semeado e o fixture; serial evita corrida no Postgres.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
  expect(validateDeck(P1_DECK)).toEqual([]);
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql, P1_DECK_ID, E2E_PLAYER_ID, "Jax Selection", P1_DECK);
    } finally {
      await sql.end();
    }
  }
});

test.afterAll(async () => {
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await sql`delete from decks where id = ${P1_DECK_ID}`;
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

interface Gate {
  pause(): void;
  resume(): void;
  held(): number;
}
type GatedWindow = Window & { __onlineStateGate?: Gate };

async function installStateGate(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    interface Held {
      deliver(): void;
    }
    const native = window.WebSocket;
    let paused = false;
    const held: Held[] = [];
    (window as unknown as GatedWindow).__onlineStateGate = {
      pause: () => {
        paused = true;
      },
      resume: () => {
        paused = false;
        for (const item of held.splice(0)) item.deliver();
      },
      held: () => held.length,
    };
    class GatedWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readonly CONNECTING = 0;
      readonly OPEN = 1;
      readonly CLOSING = 2;
      readonly CLOSED = 3;
      readonly url: string;
      readonly protocol = "";
      readonly extensions = "";
      binaryType = "blob";
      readyState = 0;
      onopen: ((event: Event) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      private readonly real: WebSocket;

      constructor(url: string | URL, protocols?: string | string[]) {
        this.url = String(url);
        this.real =
          protocols === undefined ? new native(this.url) : new native(this.url, protocols);
        this.real.onopen = (event) => {
          this.readyState = this.real.readyState;
          this.onopen?.(event);
        };
        this.real.onmessage = (event) => {
          const raw = typeof event.data === "string" ? event.data : String(event.data);
          if (paused) {
            let type: unknown;
            try {
              type = (JSON.parse(raw) as { type?: unknown }).type;
            } catch {
              type = undefined;
            }
            if (type === "state") {
              held.push({ deliver: () => this.onmessage?.(event) });
              return;
            }
          }
          this.onmessage?.(event);
        };
        this.real.onclose = (event) => {
          this.readyState = this.real.readyState;
          this.onclose?.(event);
        };
        this.real.onerror = (event) => this.onerror?.(event);
      }

      send(data: string): void {
        this.real.send(data);
      }

      close(code?: number, reason?: string): void {
        this.real.close(code, reason);
      }

      addEventListener(): void {}
      removeEventListener(): void {}
      dispatchEvent(): boolean {
        return true;
      }
    }
    Object.defineProperty(window, "WebSocket", { value: GatedWebSocket, writable: true });
  });
}

async function context(
  browser: Browser,
  storageState: string,
  viewport: { width: number; height: number },
  options: { readonly gate?: boolean } = {},
): Promise<BrowserContext> {
  const created = await newAuthedContext(browser, { storageState, viewport });
  await created.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  if (options.gate === true) await installStateGate(created);
  return created;
}

async function gateOf(page: Page, action: "pause" | "resume"): Promise<void> {
  await page.evaluate((name) => {
    const gate = (window as unknown as GatedWindow).__onlineStateGate;
    if (name === "pause") gate?.pause();
    else gate?.resume();
  }, action);
}

async function heldStates(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as GatedWindow).__onlineStateGate?.held() ?? 0);
}

/** Two browsers join a private room at seed 22 (turn 1: Steel Paws + Determined Sentry in p1's hand). */
async function openMatch(browser: Browser, testName: string) {
  const a = await context(browser, AUTH_STATE_PATH, { width: 1440, height: 900 }, { gate: true });
  const b = await context(browser, AUTH_STATE_PATHS[1]!, { width: 1440, height: 900 });
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  await p1.goto("/online?seed=22");
  await p1.getByTestId("open-private").click();
  await p1.getByTestId("online-create-name").fill(`Ana ${testName}`);
  await p1.getByTestId("online-create").click();
  await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
  await p2.goto(`/online/room/${code}`);
  await expect(p2.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(p1, `saved:${P1_DECK_ID}`);
  await selectLobbyDeck(p2, "starter:garen");
  await p1.getByTestId("online-ready").click();
  await p2.getByTestId("online-ready").click();
  await expect(p1.getByTestId("match-table")).toBeVisible();
  await expect(p2.getByTestId("match-table")).toBeVisible();
  await passSetup([
    { page: p1, toss: "first" },
    { page: p2, toss: "second" },
  ]);
  return { a, b, p1, p2 };
}

function handCard(page: Page, name: string) {
  return page
    .locator('[data-area="hand"]')
    .getByRole("button", { name: new RegExp(`^Select ${name}`) });
}

test("keeps the card selection while the same play stays legal across a delayed server state (#1266)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { a, b, p1 } = await openMatch(browser, "keep");
  try {
    const paws = handCard(p1, "Steel Paws");
    const sentry = handCard(p1, "Determined Sentry");
    await expect(paws).toHaveAttribute("aria-label", /playable/, { timeout: 10_000 });
    await expect(sentry).toHaveAttribute("aria-label", /playable/, { timeout: 10_000 });

    await gateOf(p1, "pause");
    await paws.click();
    const confirm = p1.getByRole("button", { name: "Confirm play", exact: true });
    await expect(confirm).toBeVisible();
    await confirm.click();
    await expect.poll(() => heldStates(p1), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);

    // The server state from the Steel Paws play is held: the old hand is still on screen.
    await sentry.click();
    await expect(sentry).toHaveAttribute("aria-pressed", "true");
    await expect(confirm).toBeVisible();
    await testInfo.attach("before-state", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });

    await gateOf(p1, "resume");
    // The state applies (Steel Paws leaves the hand), but Determined Sentry is
    // still legal: the selection must stay and Confirm play must still be offered.
    await expect(handCard(p1, "Steel Paws")).toHaveCount(0, { timeout: 5_000 });
    await expect(sentry).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
    await expect(confirm).toBeVisible({ timeout: 2_000 });
    await expect(confirm).toBeEnabled();
    await testInfo.attach("after-state-selection-kept", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });

    await confirm.click();
    await expect(handCard(p1, "Determined Sentry")).toHaveCount(0, { timeout: 5_000 });
    await testInfo.attach("after-confirm-play", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await a.close();
    await b.close();
  }
});

test("clears the card selection when the delayed server state makes the play illegal (#1266)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { a, b, p1 } = await openMatch(browser, "clear");
  try {
    const sentry = handCard(p1, "Determined Sentry");
    await expect(sentry).toHaveAttribute("aria-label", /playable/, { timeout: 10_000 });

    await gateOf(p1, "pause");
    const endTurn = p1.getByRole("button", { name: "End Turn", exact: true }).first();
    await endTurn.click();
    await expect.poll(() => heldStates(p1), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);

    // The End Turn state is held: the old Main Phase is still on screen.
    await sentry.click();
    await expect(sentry).toHaveAttribute("aria-pressed", "true");
    await expect(p1.getByRole("button", { name: "Confirm play", exact: true })).toBeVisible();
    await testInfo.attach("before-state", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });

    await gateOf(p1, "resume");
    // The new state is now p2's turn: the same play is no longer legal.
    await expect(sentry).toHaveAttribute("aria-label", /unplayable/, { timeout: 5_000 });
    await expect(sentry).toHaveAttribute("aria-pressed", "false", { timeout: 2_000 });
    await expect(p1.getByRole("button", { name: "Confirm play", exact: true })).toHaveCount(0);
    await testInfo.attach("after-state-selection-cleared", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await a.close();
    await b.close();
  }
});
