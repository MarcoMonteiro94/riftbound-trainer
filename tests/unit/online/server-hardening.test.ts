import { afterEach, describe, expect, it } from "vitest";
import { WebSocket as WsClient } from "ws";
import {
  MemoryOnlineStore,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import type { RoomRecord } from "@/lib/sim/online";
import { startOnlineServer, type RunningOnlineServer } from "@/server/online/server";
import type { OnlineLogger } from "@/server/online/log";

const V = 1 as const;

async function waitFor<T>(
  probe: () => T | undefined | null | false,
  label: string,
  timeout = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = probe();
    if (value !== undefined && value !== null && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

class TestWsClient {
  readonly ws: WsClient;
  readonly messages: ServerMessage[] = [];
  closedInfo: { code: number; reason: string } | null = null;

  constructor(url: string, options: { headers?: Record<string, string> } = {}) {
    this.ws = new WsClient(url, options.headers === undefined ? {} : { headers: options.headers });
    this.ws.on("message", (data) => {
      const raw = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
      const parsed = parseServerMessage(raw);
      if (parsed.ok) this.messages.push(parsed.message);
    });
    this.ws.on("close", (code, reason) => {
      this.closedInfo = { code, reason: reason.toString() };
    });
    this.ws.on("error", () => {});
  }

  async waitOpen(timeout = 5_000): Promise<void> {
    await waitFor(() => (this.ws.readyState === 1 ? true : undefined), "socket open", timeout);
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  close(): void {
    if (this.ws.readyState === 1 || this.ws.readyState === 0) this.ws.close();
  }

  waitMessage<T extends ServerMessage>(
    predicate: (message: ServerMessage) => message is T,
    fromIndex = 0,
  ): Promise<T> {
    return waitFor(() => {
      for (let i = fromIndex; i < this.messages.length; i += 1) {
        const message = this.messages[i]!;
        if (predicate(message)) return message;
      }
      return undefined;
    }, "server message");
  }
}

function rejectedUpgrade(
  url: string,
  headers: Record<string, string> = {},
  timeout = 5_000,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WsClient(url, { headers });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("Timed out waiting for upgrade rejection"));
    }, timeout);
    ws.on("unexpected-response", (_req, res) => {
      clearTimeout(timer);
      const status = res.statusCode ?? 0;
      res.resume();
      ws.terminate();
      resolve(status);
    });
    ws.on("open", () => {
      clearTimeout(timer);
      ws.close();
      reject(new Error("Expected the upgrade to be rejected"));
    });
    ws.on("error", () => {
      // The rejection is reported through unexpected-response; a socket error is expected too.
    });
  });
}

async function openClient(
  url: string,
  headers: Record<string, string> = {},
): Promise<TestWsClient> {
  const client = new TestWsClient(url, { headers });
  await client.waitOpen();
  return client;
}

async function createRoom(
  wsUrl: string,
  headers: Record<string, string> = {},
): Promise<{ client: TestWsClient; code: string }> {
  const client = await openClient(wsUrl, headers);
  client.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Alice" });
  const welcome = await client.waitMessage(
    (message): message is Extract<ServerMessage, { type: "welcome" }> => message.type === "welcome",
  );
  return { client, code: welcome.roomCode };
}

class ThrowingStore extends MemoryOnlineStore {
  override async createRoom(): Promise<RoomRecord> {
    throw new Error("boom token=supersecret\n    at leak (internal.ts:1:1)");
  }
}

function captureLogger(lines: string[]): OnlineLogger {
  const push = (level: string) => (event: string, fields?: Readonly<Record<string, unknown>>) => {
    const entry: Record<string, unknown> = { level, event, ...(fields ?? {}) };
    lines.push(typeof entry.error === "string" ? `${event} ${entry.error}` : event);
  };
  return { info: push("info"), warn: push("warn"), error: push("error") };
}

describe("online server hardening", () => {
  let server: RunningOnlineServer | null = null;
  const clients: TestWsClient[] = [];

  afterEach(async () => {
    for (const client of clients) client.close();
    clients.length = 0;
    await server?.close();
    server = null;
  });

  it("serves /health and a DB-aware /readyz without leaking readiness errors", async () => {
    let ready: boolean | Error = true;
    const lines: string[] = [];
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      readyCheck: async () => {
        if (ready instanceof Error) throw ready;
        return ready;
      },
      logger: captureLogger(lines),
    });

    const health = await fetch(`${server.url}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    let response = await fetch(`${server.url}/readyz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ready: true });

    ready = false;
    response = await fetch(`${server.url}/readyz`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, ready: false });

    ready = new Error("database down token=supersecret\n    at stack (db.ts:1:1)");
    response = await fetch(`${server.url}/readyz`);
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain("supersecret");
    expect(body).not.toContain("stack");
    expect(body).not.toContain("database down");
    expect(lines.join("\n")).not.toContain("supersecret");
    expect(lines.join("\n")).not.toContain("    at ");
  });

  it("rejects WebSocket upgrades from origins outside the allowlist while health stays reachable", async () => {
    const lines: string[] = [];
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      allowedOrigins: ["https://trainer.example.com"],
      logger: captureLogger(lines),
    });

    expect(await rejectedUpgrade(server.wsUrl)).toBe(403);
    expect(await rejectedUpgrade(server.wsUrl, { origin: "https://evil.example" })).toBe(403);

    const allowed = await openClient(server.wsUrl, { origin: "https://trainer.example.com" });
    clients.push(allowed);
    expect(allowed.ws.readyState).toBe(1);

    const health = await fetch(`${server.url}/health`);
    expect(health.status).toBe(200);

    const other = await rejectedUpgrade(server.wsUrl, { origin: "http://localhost:3100" });
    expect(other).toBe(403);
  });

  it("enforces global and per-IP connection limits and reopens after a disconnect", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      maxConnections: 2,
      maxConnectionsPerIp: 1,
    });

    const first = await openClient(server.wsUrl);
    clients.push(first);
    expect(await rejectedUpgrade(server.wsUrl)).toBe(503);

    first.close();
    await waitFor(() => (first.closedInfo !== null ? true : undefined), "first close");
    // The server decrements its counters in the close handler.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await openClient(server.wsUrl);
    clients.push(second);
    expect(second.ws.readyState).toBe(1);
  });

  it("enforces the global connection limit across distinct IPs behind a trusted proxy", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      trustProxy: true,
      maxConnections: 2,
      maxConnectionsPerIp: 5,
    });

    const a = await openClient(server.wsUrl, { "x-forwarded-for": "203.0.113.1" });
    const b = await openClient(server.wsUrl, { "x-forwarded-for": "203.0.113.2" });
    clients.push(a, b);
    expect(await rejectedUpgrade(server.wsUrl, { "x-forwarded-for": "203.0.113.3" })).toBe(503);

    // Two more connections from the same IP see the per-IP limit once capacity allows.
    const limited = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      trustProxy: true,
      maxConnections: 10,
      maxConnectionsPerIp: 1,
      logger: captureLogger([]),
    });
    try {
      const one = await openClient(limited.wsUrl, { "x-forwarded-for": "203.0.113.1" });
      clients.push(one);
      expect(await rejectedUpgrade(limited.wsUrl, { "x-forwarded-for": "203.0.113.1" })).toBe(503);
      // Without a trusted proxy header the socket IP is used; the trusted proxy test above
      // already proves the allowlist path. Here the second rejection came from the same IP.
    } finally {
      await limited.close();
    }
  });

  it("rate-limits create/join/queue actions per IP and reopens with time", async () => {
    let now = 1_000;
    const lines: string[] = [];
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      now: () => now,
      actionRateLimit: { maxActions: 2, windowMs: 10_000 },
      logger: captureLogger(lines),
    });

    const first = await openClient(server.wsUrl);
    clients.push(first);
    first.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Alice" });
    await first.waitMessage(
      (message): message is Extract<ServerMessage, { type: "welcome" }> =>
        message.type === "welcome",
    );

    first.send({ type: "queue", v: V, authToken: "test-token", action: "join", name: "Alice" });
    // Wait until the action is consumed by the server before sending the third.
    await new Promise((resolve) => setTimeout(resolve, 50));

    const beforeRejected = first.messages.length;
    first.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Alice" });
    const rejected = await first.waitMessage(
      (message): message is Extract<ServerMessage, { type: "error" }> =>
        message.type === "error" && message.code === "rate_limited",
      beforeRejected,
    );
    expect(rejected.message).toMatch(/Too many room actions/);
    expect(lines.join("\n")).toContain("rate_limited");

    now += 10_001;
    const next = await openClient(server.wsUrl);
    clients.push(next);
    next.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Bob" });
    const welcome = await next.waitMessage(
      (message): message is Extract<ServerMessage, { type: "welcome" }> =>
        message.type === "welcome",
    );
    expect(welcome.roomCode).toMatch(/^[A-Z2-9]{4,16}$/);
  });

  it.each([
    ["socket", { rateLimit: { maxMessages: 1, windowMs: 60_000 } }],
    [
      "account",
      {
        rateLimit: { maxMessages: 100, windowMs: 60_000 },
        accountRateLimit: { maxMessages: 1, windowMs: 60_000 },
      },
    ],
  ])("says when the %s limit refused a series request (#1488)", async (_, limits) => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      logger: captureLogger([]),
      ...limits,
    });
    for (const [url, about] of [
      [`${server.wsUrl}?series=1`, "series"],
      [server.wsUrl, undefined],
    ] as const) {
      const client = await openClient(url);
      clients.push(client);
      client.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "A" });
      await client.waitMessage(
        (message): message is Extract<ServerMessage, { type: "welcome" }> =>
          message.type === "welcome",
      );
      // One more message spends what is left of either window.
      const before = client.messages.length;
      client.send({ type: "ready", v: V, ready: false });
      await waitFor(() => client.messages.length > before || undefined, "reply to ready");
      await new Promise((resolve) => setTimeout(resolve, 50));
      const limited = async (message: ClientMessage) => {
        const from = client.messages.length;
        client.send(message);
        return client.waitMessage(
          (reply): reply is Extract<ServerMessage, { type: "error" }> =>
            reply.type === "error" && reply.code === "rate_limited",
          from,
        );
      };
      expect((await limited({ type: "seriesConcede", v: V })).about).toBe(about);
      expect((await limited({ type: "ready", v: V, ready: true })).about).toBeUndefined();
    }
  });

  it("limits active rooms created and joined per IP", async () => {
    const lines: string[] = [];
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      maxRoomsPerIp: 1,
      trustProxy: true,
      logger: captureLogger(lines),
    });

    const first = await createRoom(server.wsUrl, { "x-forwarded-for": "203.0.113.10" });
    clients.push(first.client);

    const second = await openClient(server.wsUrl, { "x-forwarded-for": "203.0.113.10" });
    clients.push(second);
    second.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Bob" });
    const rejected = await second.waitMessage(
      (message): message is Extract<ServerMessage, { type: "error" }> =>
        message.type === "error" && message.code === "rate_limited",
    );
    expect(rejected.message).toMatch(/Too many active rooms/);

    // Another IP creates a room; the capped IP cannot join it as a second active room.
    const other = await createRoom(server.wsUrl, { "x-forwarded-for": "203.0.113.11" });
    clients.push(other.client);
    const third = await openClient(server.wsUrl, { "x-forwarded-for": "203.0.113.10" });
    clients.push(third);
    third.send({
      type: "hello",
      v: V,
      authToken: "test-token",
      action: "join",
      roomCode: other.code,
      name: "Carol",
    });
    const joinRejected = await third.waitMessage(
      (message): message is Extract<ServerMessage, { type: "error" }> =>
        message.type === "error" && message.code === "rate_limited",
    );
    expect(joinRejected.message).toMatch(/Too many active rooms/);
    expect(lines.join("\n")).toContain("room_limit_rejected");
  });

  it("returns a generic internal error without stack or token and logs it redacted", async () => {
    const lines: string[] = [];
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      store: new ThrowingStore(),
      logger: captureLogger(lines),
    });

    const client = await openClient(server.wsUrl);
    clients.push(client);
    client.send({ type: "hello", v: V, authToken: "test-token", action: "create", name: "Alice" });
    const error = await client.waitMessage(
      (message): message is Extract<ServerMessage, { type: "error" }> => message.type === "error",
    );
    expect(error.code).toBe("storage_error");
    expect(error.message).toBe("The room could not be saved");
    const wire = JSON.stringify(client.messages);
    expect(wire).not.toContain("boom");
    expect(wire).not.toContain("supersecret");
    expect(wire).not.toContain("internal.ts");
    const logs = lines.join("\n");
    expect(logs).not.toContain("supersecret");
    expect(logs).not.toContain("    at ");
    expect(logs).not.toContain("internal.ts");
  });

  it("resolves client IPs from Fly-Client-IP behind a simulated Fly proxy (#1001)", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
      allowedOrigins: ["https://riftbound.prizecard.app"],
      trustProxy: true,
      clientIpHeader: "fly-client-ip",
      maxConnectionsPerIp: 1,
    });

    expect(
      await rejectedUpgrade(server.wsUrl, {
        origin: "https://evil.example",
        "fly-client-ip": "203.0.113.10",
      }),
    ).toBe(403);

    const first = await openClient(server.wsUrl, {
      origin: "https://riftbound.prizecard.app",
      "fly-client-ip": "203.0.113.10",
      "x-forwarded-for": "198.51.100.1",
    });
    clients.push(first);
    expect(
      await rejectedUpgrade(server.wsUrl, {
        origin: "https://riftbound.prizecard.app",
        "fly-client-ip": "203.0.113.10",
        // Spoofing X-Forwarded-For must not bypass the per-IP limit.
        "x-forwarded-for": "198.51.100.2",
      }),
    ).toBe(503);

    const other = await openClient(server.wsUrl, {
      origin: "https://riftbound.prizecard.app",
      "fly-client-ip": "203.0.113.11",
      "x-forwarded-for": "198.51.100.1",
    });
    clients.push(other);
    expect(other.ws.readyState).toBe(1);
  });

  it("keeps dev defaults working without an allowlist", async () => {
    server = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
    });
    const client = await openClient(server.wsUrl);
    clients.push(client);
    let ready = false;
    try {
      await waitFor(() => client.ws.readyState === 1, "open");
      ready = true;
    } catch {
      ready = false;
    }
    expect(ready).toBe(true);
  });
});
