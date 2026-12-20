/**
 * E2E de persistência online (F7 I3): dois contextos jogam, fecham e reabrem
 * (reload/resume) e veem o mesmo estado/seq/log redigidos. Com Postgres
 * (`DATABASE_URL` + migrations, job e2e-online da I5), o processo do fixture é
 * reiniciado entre jogadas e a partida retoma pelo token com o mesmo estado.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type {
  ClientMessage,
  MatchSnapshot,
  ServerMessage,
  WireLogEntry,
} from "../../../src/lib/sim/online/protocol";
import {
  newAuthedContext,
  e2eAccountToken,
  E2E_WS_AUTH_SECRET,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

type LatestBrowser = {
  matchId: string;
  seq: number;
  view: MatchSnapshot["view"];
  legal: MatchSnapshot["legal"];
  defs: MatchSnapshot["defs"];
  log: readonly WireLogEntry[];
};

interface BrowserHarness {
  ws: WebSocket;
  open: boolean;
  closed: { code: number; reason: string } | null;
  messages: ServerMessage[];
  current: LatestBrowser | null;
  send(message: ClientMessage): void;
}

declare global {
  interface Window {
    __onlinePersist?: BrowserHarness;
  }
}

const V = 1 as const;
const storeKind = process.env.ONLINE_STORE ?? (process.env.DATABASE_URL ? "postgres" : "memory");
let baseURL: string;

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

async function openHarness(page: Page, wsUrl: string, authToken: string): Promise<void> {
  await page.goto(new URL("/", baseURL).toString(), { waitUntil: "domcontentloaded" });
  await page.evaluate(
    ({ url, authToken }) => {
      const messages: ServerMessage[] = [];
      const harness: BrowserHarness = {
        ws: new WebSocket(url),
        open: false,
        closed: null,
        messages,
        current: null,
        send(message) {
          const outgoing =
            (message.type === "hello" || message.type === "queue") &&
            message.authToken === undefined
              ? { ...message, authToken }
              : message;
          harness.ws.send(JSON.stringify(outgoing));
        },
      };
      const fromSnapshot = (snapshot: MatchSnapshot): LatestBrowser => ({
        matchId: snapshot.matchId,
        seq: snapshot.seq,
        view: snapshot.view,
        legal: snapshot.legal,
        defs: { ...snapshot.defs },
        log: [...snapshot.log],
      });
      harness.ws.onopen = () => {
        harness.open = true;
      };
      harness.ws.onclose = (event) => {
        harness.closed = { code: event.code, reason: event.reason };
      };
      harness.ws.onmessage = (event) => {
        let message: ServerMessage;
        try {
          message = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        messages.push(message);
        if (message.type === "welcome" && message.snapshot !== undefined) {
          harness.current = fromSnapshot(message.snapshot);
        } else if (message.type === "matchStart") {
          harness.current = fromSnapshot(message.snapshot);
        } else if (message.type === "state") {
          const previous = harness.current;
          harness.current = {
            matchId: message.matchId,
            seq: message.seq,
            view: message.view,
            legal: message.legal,
            defs: { ...(previous?.defs ?? {}), ...message.defsAdded },
            log: [...(previous?.log ?? []), message.entry],
          };
        }
      };
      window.__onlinePersist = harness;
    },
    { url: wsUrl, authToken },
  );
  await page.waitForFunction(() => window.__onlinePersist?.open === true, null, {
    timeout: 8_000,
  });
}

async function sendMessage(page: Page, message: ClientMessage): Promise<void> {
  await page.evaluate((outgoing) => {
    window.__onlinePersist!.send(outgoing);
  }, message);
}

async function getCurrent(page: Page): Promise<LatestBrowser | null> {
  return page.evaluate(() => {
    const current = window.__onlinePersist?.current ?? null;
    return current === null ? null : JSON.parse(JSON.stringify(current));
  });
}

async function getMessages(page: Page): Promise<ServerMessage[]> {
  return page.evaluate(() => window.__onlinePersist?.messages ?? []);
}

async function waitForSeq(page: Page, seq: number): Promise<void> {
  await page.waitForFunction(
    (expected) => (window.__onlinePersist?.current?.seq ?? -1) >= expected,
    seq,
    { timeout: 10_000 },
  );
}

async function waitForMatchStart(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const current = window.__onlinePersist?.current;
      return current !== null && current !== undefined && current.view.turn.phase === "battlefield";
    },
    null,
    { timeout: 10_000 },
  );
}

async function waitForWelcome(
  page: Page,
  fromIndex = 0,
): Promise<Extract<ServerMessage, { type: "welcome" }>> {
  await page.waitForFunction(
    (from) =>
      window.__onlinePersist?.messages.slice(from).some((message) => message.type === "welcome") ??
      false,
    fromIndex,
    { timeout: 8_000 },
  );
  const messages = await getMessages(page);
  const welcome = messages
    .slice(fromIndex)
    .find(
      (message): message is Extract<ServerMessage, { type: "welcome" }> =>
        message.type === "welcome",
    );
  if (welcome === undefined) throw new Error("missing welcome");
  return welcome;
}

function pickSetupIntent(legal: MatchSnapshot["legal"]) {
  const candidates = legal.filter((intent) => intent.type !== "concede");
  return (
    candidates.find((intent) => intent.type === "passPriority") ??
    candidates.find((intent) => intent.type === "passFocus") ??
    candidates.find((intent) => intent.type === "decide") ??
    candidates.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
    candidates.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
    candidates.find((intent) => intent.type === "chooseTurnOrder") ??
    candidates.find((intent) => intent.type === "startGame") ??
    candidates.find((intent) => intent.type === "chooseBattlefield") ??
    candidates.find((intent) => intent.type === "endTurn") ??
    null
  );
}

function isP1Main(current: LatestBrowser): boolean {
  return (
    current.view.status.kind === "playing" &&
    current.view.turn.phase === "main" &&
    current.view.turn.turnPlayer === "p1"
  );
}

async function sendIntentAndWait(
  senderPage: Page,
  watchers: readonly Page[],
  state: LatestBrowser,
  intent: MatchSnapshot["legal"][number],
  intentId: string,
): Promise<void> {
  const nextSeq = state.seq + 1;
  await sendMessage(senderPage, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: state.seq,
    intent,
  });
  await Promise.all(watchers.map((page) => waitForSeq(page, nextSeq)));
}

async function driveToP1Main(pageA: Page, pageB: Page): Promise<void> {
  let counter = 0;
  for (let step = 0; step < 60; step += 1) {
    const stateA = await getCurrent(pageA);
    if (stateA !== null && isP1Main(stateA)) return;
    const stateB = await getCurrent(pageB);
    for (const [page, state] of [
      [pageA, stateA],
      [pageB, stateB],
    ] as const) {
      if (state === null) continue;
      const intent = pickSetupIntent(state.legal);
      if (intent === null) continue;
      await sendIntentAndWait(page, [pageA, pageB], state, intent, `drive-${counter++}`);
      break;
    }
  }
  throw new Error("Setup did not reach the p1 main phase");
}

async function play(
  senderPage: Page,
  watchers: readonly Page[],
  intentId: string,
  pick: (intent: MatchSnapshot["legal"][number]) => boolean,
): Promise<LatestBrowser> {
  const state = (await getCurrent(senderPage))!;
  const intent = state.legal.find(pick);
  if (intent === undefined) throw new Error(`missing legal intent for ${intentId}`);
  await sendIntentAndWait(senderPage, watchers, state, intent, intentId);
  return (await getCurrent(senderPage))!;
}

function observable(current: LatestBrowser) {
  return {
    matchId: current.matchId,
    seq: current.seq,
    view: current.view,
    legal: current.legal,
    log: current.log,
  };
}

async function waitForFinished(page: Page): Promise<number> {
  return page.evaluate(() => {
    const deadline = Date.now() + 10_000;
    return new Promise<number>((resolve, reject) => {
      const check = (): void => {
        const current = window.__onlinePersist?.current;
        if (current?.view.status.kind === "finished") {
          resolve(current.seq);
          return;
        }
        if (Date.now() > deadline) {
          reject(new Error("match did not finish after the disconnect grace"));
          return;
        }
        setTimeout(check, 50);
      };
      check();
    });
  });
}

test("persist: restart with only one seat resuming concedes the absent seat after grace", async ({
  browser,
}) => {
  test.skip(storeKind !== "postgres", "requires a persisted room across a process restart");
  test.setTimeout(120_000);
  baseURL = test.info().project.use.baseURL ?? "http://localhost:3100";
  const env = {
    ONLINE_TEST_AUTH_SECRET: E2E_WS_AUTH_SECRET,
    ONLINE_STORE: storeKind,
    ONLINE_DISCONNECT_GRACE_MS: "2500",
    ONLINE_ACTION_TIMEOUT_MS: "60000",
  };
  let fixture: OnlineFixture = await startOnlineFixture({ env });
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });

  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const wsTokenA = e2eAccountToken("acct-persist-a");
    const wsTokenB = e2eAccountToken("acct-persist-b");
    await openHarness(pageA, fixture.wsUrl, wsTokenA);
    await openHarness(pageB, fixture.wsUrl, wsTokenB);

    await sendMessage(pageA, hello("create", { name: "Alice", seed: 600 }));
    const welcomeA = await waitForWelcome(pageA);
    const code = welcomeA.roomCode;
    const tokenA = welcomeA.token!;
    await sendMessage(pageB, hello("join", { roomCode: code, name: "Bob" }));
    await waitForWelcome(pageB);

    await sendMessage(pageA, { type: "ready", v: V, ready: true });
    await sendMessage(pageB, { type: "ready", v: V, ready: true });
    await Promise.all([waitForMatchStart(pageA), waitForMatchStart(pageB)]);
    await driveToP1Main(pageA, pageB);
    const before = await play(
      pageA,
      [pageA, pageB],
      "before-restart-rune",
      (intent) => intent.type === "activateRune",
    );

    // Shutdown the server and bring it back on the same port over the same DB.
    await contextA.close();
    await contextB.close();
    await fixture.stop();
    fixture = await startOnlineFixture({ env });

    const reopenedA = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    try {
      const resumedPage = await reopenedA.newPage();
      await openHarness(resumedPage, fixture.wsUrl, wsTokenA);
      await sendMessage(resumedPage, hello("resume", { roomCode: code, token: tokenA }));
      const resumed = await waitForWelcome(resumedPage);
      expect(resumed.seat).toBe("p1");
      expect(resumed.snapshot?.seq).toBe(before.seq);
      expect(resumed.snapshot?.presence.seats.p2.connected).toBe(false);
      const deadline = resumed.snapshot?.clocks.disconnectDeadlineAt.p2;
      expect(typeof deadline).toBe("number");

      const finishedSeq = await waitForFinished(resumedPage);
      expect(finishedSeq).toBe(before.seq + 1);
      const finished = (await getCurrent(resumedPage))!;
      expect(finished.view.status).toEqual({
        kind: "finished",
        winner: "p1",
        reason: "concede",
      });
      const lastEntry = finished.log[finished.log.length - 1];
      expect(lastEntry?.intent).toEqual({ type: "concede", seat: "p2" });
    } finally {
      await reopenedA.close();
    }
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
    await fixture.stop();
  }
});

test("persist: two contexts play, close/reopen (resume) and see the same state", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  baseURL = test.info().project.use.baseURL ?? "http://localhost:3100";
  let fixture: OnlineFixture = await startOnlineFixture({
    env: { ONLINE_STORE: storeKind, ONLINE_TEST_AUTH_SECRET: E2E_WS_AUTH_SECRET },
  });
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });

  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const wsTokenA = e2eAccountToken("acct-persist-2a");
    const wsTokenB = e2eAccountToken("acct-persist-2b");
    await openHarness(pageA, fixture.wsUrl, wsTokenA);
    await openHarness(pageB, fixture.wsUrl, wsTokenB);

    await sendMessage(pageA, hello("create", { name: "Alice", seed: 7 }));
    const welcomeA = await waitForWelcome(pageA);
    const code = welcomeA.roomCode;
    const tokenA = welcomeA.token!;
    await sendMessage(pageB, hello("join", { roomCode: code, name: "Bob" }));
    const welcomeB = await waitForWelcome(pageB);
    const tokenB = welcomeB.token!;

    await sendMessage(pageA, { type: "ready", v: V, ready: true });
    await sendMessage(pageB, { type: "ready", v: V, ready: true });
    await Promise.all([waitForMatchStart(pageA), waitForMatchStart(pageB)]);
    await driveToP1Main(pageA, pageB);

    // Both contexts play: p1 channels and ends the turn, p2 answers the priority and acts.
    await play(pageA, [pageA, pageB], "p1-rune-1", (intent) => intent.type === "activateRune");
    await play(pageA, [pageA, pageB], "p1-rune-2", (intent) => intent.type === "activateRune");
    await play(pageA, [pageA, pageB], "p1-end", (intent) => intent.type === "endTurn");
    await play(pageA, [pageA, pageB], "p1-pass", (intent) => intent.type === "passPriority");
    await play(pageB, [pageA, pageB], "p2-pass", (intent) => intent.type === "passPriority");
    const beforeP2 = await play(
      pageB,
      [pageA, pageB],
      "p2-rune",
      (intent) => intent.type === "activateRune",
    );
    const beforeP1 = (await getCurrent(pageA))!;
    expect(beforeP1.seq).toBe(beforeP2.seq);
    expect(beforeP1.log).toHaveLength(beforeP1.seq);
    expect(beforeP1.view.turn.turnPlayer).toBe("p2");

    // Close both browser contexts completely; with Postgres also restart the fixture process.
    await contextA.close();
    await contextB.close();
    if (storeKind === "postgres") {
      await fixture.stop();
      fixture = await startOnlineFixture({
        env: { ONLINE_STORE: "postgres", ONLINE_TEST_AUTH_SECRET: E2E_WS_AUTH_SECRET },
      });
    }

    const reopenedA = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    const reopenedB = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    try {
      const resumedPageA = await reopenedA.newPage();
      await openHarness(resumedPageA, fixture.wsUrl, wsTokenA);
      await sendMessage(resumedPageA, hello("resume", { roomCode: code, token: tokenA }));
      const resumedA = await waitForWelcome(resumedPageA);
      expect(resumedA.seat).toBe("p1");
      expect(resumedA.snapshot?.presence.seats.p1.connected).toBe(true);
      expect(observable(resumedA.snapshot!)).toEqual(observable(beforeP1));

      const resumedPageB = await reopenedB.newPage();
      await openHarness(resumedPageB, fixture.wsUrl, wsTokenB);
      await sendMessage(resumedPageB, hello("resume", { roomCode: code, token: tokenB }));
      const resumedB = await waitForWelcome(resumedPageB);
      expect(resumedB.seat).toBe("p2");
      expect(resumedB.snapshot?.presence.seats.p2.connected).toBe(true);
      expect(observable(resumedB.snapshot!)).toEqual(observable(beforeP2));

      // The reopened contexts continue the match from the resumed state.
      const after = await play(
        resumedPageB,
        [resumedPageA, resumedPageB],
        "after-resume-rune",
        (intent) => intent.type === "activateRune",
      );
      expect(after.seq).toBe(beforeP2.seq + 1);
      expect(after.matchId).toBe(beforeP1.matchId);
      const seenA = (await getCurrent(resumedPageA))!;
      expect(seenA.seq).toBe(after.seq);
      expect(seenA.view.turn).toEqual(after.view.turn);
      expect(seenA.log).toHaveLength(after.seq);
    } finally {
      await reopenedA.close();
      await reopenedB.close();
    }
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
    await fixture.stop();
  }
});
