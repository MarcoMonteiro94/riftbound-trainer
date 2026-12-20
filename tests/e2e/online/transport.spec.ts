/**
 * E2E de transporte online (F7 I2, seção 14 de docs/online-architecture.md):
 * dois contextos Playwright abrem WebSockets nativos via `page.evaluate`
 * contra o servidor real na porta 3001 (fixture), criam/entram em sala por
 * código, passam o setup interativo com seed fixa, e provam assento,
 * redação nos frames, corrida/duplicata, close 4001 e reconexão após 5 ações.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type {
  ClientMessage,
  MatchSnapshot,
  ServerMessage,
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
    __onlineTransport?: BrowserHarness;
  }
}

const V = 1 as const;

let fixture: OnlineFixture | undefined;
let baseURL: string;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({ env: { ONLINE_TEST_AUTH_SECRET: E2E_WS_AUTH_SECRET } });
});

test.afterAll(async () => {
  await fixture?.stop();
});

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
          const snapshot = message.snapshot;
          harness.current = {
            matchId: snapshot.matchId,
            seq: snapshot.seq,
            view: snapshot.view,
            legal: snapshot.legal,
            defs: { ...snapshot.defs },
          };
        } else if (message.type === "matchStart") {
          const snapshot = message.snapshot;
          harness.current = {
            matchId: snapshot.matchId,
            seq: snapshot.seq,
            view: snapshot.view,
            legal: snapshot.legal,
            defs: { ...snapshot.defs },
          };
        } else if (message.type === "state") {
          harness.current = {
            matchId: message.matchId,
            seq: message.seq,
            view: message.view,
            legal: message.legal,
            defs: { ...(harness.current?.defs ?? {}), ...message.defsAdded },
          };
        }
      };
      window.__onlineTransport = harness;
    },
    { url: wsUrl, authToken },
  );
  await page.waitForFunction(() => window.__onlineTransport?.open === true, null, {
    timeout: 8_000,
  });
}

async function sendMessage(page: Page, message: ClientMessage): Promise<void> {
  await page.evaluate((outgoing) => {
    window.__onlineTransport!.send(outgoing);
  }, message);
}

async function getCurrent(page: Page): Promise<LatestBrowser | null> {
  return page.evaluate(() => window.__onlineTransport?.current ?? null);
}

async function getMessages(page: Page): Promise<ServerMessage[]> {
  return page.evaluate(() => window.__onlineTransport?.messages ?? []);
}

async function messageCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__onlineTransport?.messages.length ?? 0);
}

async function getClosed(page: Page): Promise<{ code: number; reason: string } | null> {
  return page.evaluate(() => window.__onlineTransport?.closed ?? null);
}

async function waitForSeq(page: Page, seq: number): Promise<void> {
  await page.waitForFunction(
    (expected) => (window.__onlineTransport?.current?.seq ?? -1) >= expected,
    seq,
    { timeout: 10_000 },
  );
}

async function waitForMatchStart(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const current = window.__onlineTransport?.current;
      return current !== null && current !== undefined && current.view.turn.phase === "battlefield";
    },
    null,
    { timeout: 10_000 },
  );
}

async function waitForRejected(
  page: Page,
  intentId: string,
): Promise<Extract<ServerMessage, { type: "rejected" }>> {
  await page.waitForFunction(
    (id) =>
      window.__onlineTransport?.messages.some(
        (message) => message.type === "rejected" && message.intentId === id,
      ) ?? false,
    intentId,
    { timeout: 8_000 },
  );
  const messages = await getMessages(page);
  const rejected = messages.find(
    (message): message is Extract<ServerMessage, { type: "rejected" }> =>
      message.type === "rejected" && message.intentId === intentId,
  );
  if (rejected === undefined) throw new Error(`missing rejection for ${intentId}`);
  return rejected;
}

async function waitForWelcomeSnapshot(
  page: Page,
  expectedSeq: number,
  fromIndex = 0,
): Promise<Extract<ServerMessage, { type: "welcome" }>> {
  await page.waitForFunction(
    ({ from, seq }) =>
      window.__onlineTransport?.messages
        .slice(from)
        .some((message) => message.type === "welcome" && message.snapshot?.seq === seq) ?? false,
    { from: fromIndex, seq: expectedSeq },
    { timeout: 8_000 },
  );
  const messages = await getMessages(page);
  const welcome = messages
    .slice(fromIndex)
    .find(
      (message): message is Extract<ServerMessage, { type: "welcome" }> =>
        message.type === "welcome" && message.snapshot?.seq === expectedSeq,
    );
  if (welcome === undefined) throw new Error("missing welcome snapshot");
  return welcome;
}

async function waitForWelcome(
  page: Page,
  fromIndex = 0,
): Promise<Extract<ServerMessage, { type: "welcome" }>> {
  await page.waitForFunction(
    (from) =>
      window.__onlineTransport?.messages
        .slice(from)
        .some((message) => message.type === "welcome") ?? false,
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

async function waitForError(
  page: Page,
  fromIndex = 0,
): Promise<Extract<ServerMessage, { type: "error" }>> {
  await page.waitForFunction(
    (from) =>
      window.__onlineTransport?.messages.slice(from).some((message) => message.type === "error") ??
      false,
    fromIndex,
    { timeout: 8_000 },
  );
  const messages = await getMessages(page);
  const error = messages
    .slice(fromIndex)
    .find(
      (message): message is Extract<ServerMessage, { type: "error" }> => message.type === "error",
    );
  if (error === undefined) throw new Error("missing error");
  return error;
}

async function waitForPresenceDisconnected(
  page: Page,
  seat: "p1" | "p2",
  fromIndex: number,
): Promise<void> {
  await page.waitForFunction(
    ({ from, target }) =>
      window.__onlineTransport?.messages
        .slice(from)
        .some(
          (message) =>
            message.type === "presence" && message.presence.seats[target].connected === false,
        ) ?? false,
    { from: fromIndex, target: seat },
    { timeout: 8_000 },
  );
}

async function waitForReplacedClose(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const closed = window.__onlineTransport?.closed;
      return closed !== null && closed !== undefined;
    },
    null,
    { timeout: 8_000 },
  );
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

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripTokens(messages: readonly ServerMessage[]): string {
  return JSON.stringify(
    messages.map((message) =>
      message.type === "welcome" && message.token !== undefined
        ? { ...message, token: undefined }
        : message,
    ),
  );
}

test("transport: handshake, seats, wire redaction, race/duplicate and reconnect", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  baseURL = test.info().project.use.baseURL ?? "http://localhost:3100";
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextC: BrowserContext = await newAuthedContext(browser);

  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    if (fixture === undefined) throw new Error("Online fixture did not start");
    const wsUrl = fixture.wsUrl;
    const wsTokenA = e2eAccountToken("acct-e2e-a");
    const wsTokenB = e2eAccountToken("acct-e2e-b");
    const wsTokenC = e2eAccountToken("acct-e2e-c");
    await openHarness(pageA, wsUrl, wsTokenA);
    await openHarness(pageB, wsUrl, wsTokenB);

    // Context A creates a room with a fixed seed; B joins by code.
    await sendMessage(pageA, hello("create", { name: "Alice", seed: 7 }));
    const welcomeA = await waitForWelcome(pageA);
    expect(welcomeA.seat).toBe("p1");
    expect(welcomeA.token).toBeDefined();
    const code = welcomeA.roomCode;
    const tokenA = welcomeA.token!;
    expect(code).toMatch(/^[A-Z2-9]{4,16}$/);

    await sendMessage(pageB, hello("join", { roomCode: code, name: "Bob" }));
    const welcomeB = await waitForWelcome(pageB);
    expect(welcomeB.seat).toBe("p2");
    const tokenB = welcomeB.token!;
    expect(tokenB).not.toBe(tokenA);

    // Third context: room full and wrong token are rejected.
    const pageC = await contextC.newPage();
    await openHarness(pageC, wsUrl, wsTokenC);
    await sendMessage(pageC, hello("join", { roomCode: code, name: "Carol" }));
    const full = await waitForError(pageC);
    expect(full.code).toBe("room_full");
    await sendMessage(pageC, hello("resume", { roomCode: code, token: "wrong-token" }));
    await pageC.waitForFunction(
      () => (window.__onlineTransport?.messages.filter((m) => m.type === "error").length ?? 0) >= 2,
      null,
      { timeout: 8_000 },
    );
    const messagesC = await getMessages(pageC);
    const unauthorized = messagesC.filter((m) => m.type === "error").at(-1);
    expect(unauthorized).toMatchObject({ type: "error", code: "unauthorized" });

    // Both ready with the default starters -> interactive setup at seq 0.
    await sendMessage(pageA, { type: "ready", v: V, ready: true });
    await sendMessage(pageB, { type: "ready", v: V, ready: true });
    await Promise.all([waitForMatchStart(pageA), waitForMatchStart(pageB)]);
    const roomMessageA = (await getMessages(pageA))
      .filter((message) => message.type === "room")
      .at(-1);
    expect(roomMessageA).toMatchObject({
      type: "room",
      room: { code, status: "playing", seed: 7 },
    });

    const startA = (await getCurrent(pageA))!;
    const startB = (await getCurrent(pageB))!;
    expect(startA.seq).toBe(0);
    expect(startB.seq).toBe(0);
    const pickA = startA.legal.find((intent) => intent.type === "chooseBattlefield")!;
    const pickB = startB.legal.find((intent) => intent.type === "chooseBattlefield")!;
    expect(pickA).toBeDefined();
    expect(pickB).toBeDefined();

    // Forged seat on an intent is rejected with seat_mismatch, seq unchanged.
    await sendMessage(pageA, {
      type: "intent",
      v: V,
      intentId: "forged-seat",
      expectedSeq: 0,
      intent: { ...pickA, seat: "p2" },
    });
    const forgedRejected = await waitForRejected(pageA, "forged-seat");
    expect(forgedRejected).toMatchObject({ code: "seat_mismatch", seq: 0 });
    expect((await getCurrent(pageA))!.seq).toBe(0);

    // Race at seq 0: one pick wins, the other gets stale_seq.
    await Promise.all([
      sendMessage(pageA, {
        type: "intent",
        v: V,
        intentId: "race-p1",
        expectedSeq: 0,
        intent: pickA,
      }),
      sendMessage(pageB, {
        type: "intent",
        v: V,
        intentId: "race-p2",
        expectedSeq: 0,
        intent: pickB,
      }),
    ]);
    await expect
      .poll(
        async () => {
          const [fromA, fromB] = await Promise.all([getMessages(pageA), getMessages(pageB)]);
          return [...fromA, ...fromB].filter(
            (message) =>
              message.type === "rejected" &&
              (message.intentId === "race-p1" || message.intentId === "race-p2"),
          ).length;
        },
        { timeout: 8_000 },
      )
      .toBe(1);
    await Promise.all([waitForSeq(pageA, 1), waitForSeq(pageB, 1)]);

    const raceRejections = [...(await getMessages(pageA)), ...(await getMessages(pageB))].filter(
      (message): message is Extract<ServerMessage, { type: "rejected" }> =>
        message.type === "rejected" &&
        (message.intentId === "race-p1" || message.intentId === "race-p2"),
    );
    expect(raceRejections).toHaveLength(1);
    expect(raceRejections[0]).toMatchObject({ code: "stale_seq", seq: 1 });
    const loserIntentId = raceRejections[0]!.intentId!;
    const loserPage = loserIntentId === "race-p1" ? pageA : pageB;
    const loserPick = loserIntentId === "race-p1" ? pickA : pickB;

    // Retry the rejected pick with the fresh seq (2 total); duplicate intentId does nothing.
    await sendMessage(loserPage, {
      type: "intent",
      v: V,
      intentId: loserIntentId,
      expectedSeq: 1,
      intent: loserPick,
    });
    await Promise.all([waitForSeq(pageA, 2), waitForSeq(pageB, 2)]);
    const countBeforeDuplicateA = await messageCount(pageA);
    const countBeforeDuplicateB = await messageCount(pageB);
    await sendMessage(loserPage, {
      type: "intent",
      v: V,
      intentId: loserIntentId,
      expectedSeq: 1,
      intent: loserPick,
    });
    await pageA.waitForTimeout(200);
    expect((await getCurrent(pageA))!.seq).toBe(2);
    expect(await messageCount(pageA)).toBe(countBeforeDuplicateA);
    expect(await messageCount(pageB)).toBe(countBeforeDuplicateB);

    await driveToP1Main(pageA, pageB);

    // Wire redaction: each seat's received frames never carry the other's hidden hand ids/defs.
    const stateA = (await getCurrent(pageA))!;
    const stateB = (await getCurrent(pageB))!;
    expect(stateA.view.status.kind).toBe("playing");
    expect(stateB.view.status.kind).toBe("playing");
    const messagesA = await getMessages(pageA);
    const messagesB = await getMessages(pageB);
    const p2Hand = stateB.view.players.p2.hand;
    expect(p2Hand.length).toBeGreaterThan(0);
    expect(p2Hand.some((id) => id.startsWith("?"))).toBe(false);
    expect(stateA.view.players.p2.hand.every((id) => id.startsWith("?"))).toBe(true);
    const jsonA = stripTokens(messagesA);
    const jsonB = stripTokens(messagesB);
    const tokensA = jsonA.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
    const tokensB = jsonB.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
    expect(tokensA.filter((token) => p2Hand.includes(token as never))).toEqual([]);
    const p1Hand = stateA.view.players.p1.hand;
    expect(tokensB.filter((token) => p1Hand.includes(token as never))).toEqual([]);
    expect(jsonA).not.toContain(tokenB);
    expect(jsonB).not.toContain(tokenA);

    const p2HandDefIds = new Set(
      p2Hand
        .map((cardId) => stateB.view.cards[cardId]?.defId)
        .filter((defId): defId is string => defId !== undefined && defId !== "__hidden__"),
    );
    const p1KnownDefs = new Set<string>();
    for (const message of messagesA) {
      if (message.type === "welcome" && message.snapshot !== undefined) {
        for (const defId of Object.keys(message.snapshot.defs)) p1KnownDefs.add(defId);
      } else if (message.type === "matchStart") {
        for (const defId of Object.keys(message.snapshot.defs)) p1KnownDefs.add(defId);
      } else if (message.type === "state") {
        for (const defId of Object.keys(message.defsAdded)) p1KnownDefs.add(defId);
      }
    }
    const hiddenDefIds = [...p2HandDefIds].filter((defId) => !p1KnownDefs.has(defId));
    if (hiddenDefIds.length > 0) {
      const pattern = new RegExp(
        `(?<![A-Za-z0-9_-])(?:${hiddenDefIds.map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
      );
      expect(pattern.test(jsonA)).toBe(false);
    }

    // Disconnect context B (close its page), then A plays five actions alone.
    await pageB.close();
    const presenceFrom = await messageCount(pageA);
    await waitForPresenceDisconnected(pageA, "p2", presenceFrom);
    const startSeq = (await getCurrent(pageA))!.seq;
    for (let rune = 0; rune < 4; rune += 1) {
      const current = (await getCurrent(pageA))!;
      const intent = current.legal.find((candidate) => candidate.type === "activateRune");
      if (intent === undefined) throw new Error(`missing activateRune for action ${rune + 1}`);
      await sendIntentAndWait(pageA, [pageA], current, intent, `five-${rune}`);
    }
    const beforeEnd = (await getCurrent(pageA))!;
    const endTurn = beforeEnd.legal.find((candidate) => candidate.type === "endTurn");
    if (endTurn === undefined) throw new Error("missing endTurn");
    await sendIntentAndWait(pageA, [pageA], beforeEnd, endTurn, "five-end");
    const finalSeq = startSeq + 5;
    expect((await getCurrent(pageA))!.seq).toBe(finalSeq);
    expect((await getCurrent(pageA))!.view.turn.phase).toBe("ending");

    // Reconnect in context B: resume by token gets the snapshot at the final seq.
    const pageBResumed = await contextB.newPage();
    await openHarness(pageBResumed, wsUrl, wsTokenB);
    await sendMessage(pageBResumed, hello("resume", { roomCode: code, token: tokenB }));
    const welcomeResumed = await waitForWelcomeSnapshot(pageBResumed, finalSeq);
    expect(welcomeResumed.seat).toBe("p2");
    expect(welcomeResumed.snapshot?.seq).toBe(finalSeq);
    expect(welcomeResumed.snapshot?.view.turn.phase).toBe("ending");
    expect(welcomeResumed.snapshot?.presence.seats.p2.connected).toBe(true);
    expect((await getCurrent(pageBResumed))!.seq).toBe(finalSeq);
    expect(welcomeResumed.room.seats.p2?.connected).toBe(true);

    // A second socket with the same token replaces the first with 4001.
    const pageBReplacement = await contextB.newPage();
    await openHarness(pageBReplacement, wsUrl, wsTokenB);
    const beforeReplacement = await messageCount(pageBReplacement);
    await sendMessage(pageBReplacement, hello("resume", { roomCode: code, token: tokenB }));
    await waitForWelcomeSnapshot(pageBReplacement, finalSeq, beforeReplacement);
    await waitForReplacedClose(pageBResumed);
    expect(await getClosed(pageBResumed)).toEqual({ code: 4001, reason: "replaced" });
    const oldSocketCount = await messageCount(pageBResumed);

    // The match continues on the new socket; the replaced socket receives no more states.
    const passState = (await getCurrent(pageA))!;
    const p1Pass = passState.legal.find((candidate) => candidate.type === "passPriority");
    if (p1Pass === undefined) throw new Error("p1 has no passPriority");
    await sendIntentAndWait(pageA, [pageA, pageBReplacement], passState, p1Pass, "continue-p1");
    const p2State = (await getCurrent(pageBReplacement))!;
    const p2Pass = p2State.legal.find((candidate) => candidate.type === "passPriority");
    if (p2Pass === undefined) throw new Error("p2 has no passPriority after p1 passes");
    await sendIntentAndWait(
      pageBReplacement,
      [pageA, pageBReplacement],
      p2State,
      p2Pass,
      "continue-p2",
    );
    expect((await getCurrent(pageBReplacement))!.seq).toBe(finalSeq + 2);
    expect((await getCurrent(pageBReplacement))!.view.turn.phase).toBe("main");
    expect((await getCurrent(pageBReplacement))!.view.turn.turnPlayer).toBe("p2");
    expect(await messageCount(pageBResumed)).toBe(oldSocketCount);

    await pageBReplacement.close();
    await pageBResumed.close();
    await pageC.close();
    await pageA.close();
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});
