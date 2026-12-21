import { describe, expect, it, vi } from "vitest";
import {
  MAX_AUTH_TOKEN_LENGTH,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import {
  createOnlineAccessTokenVerifier,
  createSupabaseTokenVerifier,
  createTestTokenVerifier,
  signTestAccountToken,
} from "@/server/online/identity";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  accountId?: string;

  constructor(id: string) {
    this.id = id;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

const V = PROTOCOL_VERSION;

function managerWith(
  verifyAccessToken?: (
    token: string,
  ) => Promise<{ id: string; email: string | null; beta: boolean } | null>,
) {
  return new RoomManager({
    now: () => 1_000,
    onError: () => {},
    sweepIntervalMs: 0,
    ...(verifyAccessToken === undefined ? {} : { verifyAccessToken }),
  });
}

function queue(
  extra: Partial<Omit<Extract<ClientMessage, { type: "queue" }>, "type" | "v">> = {},
): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: V, action: "join", ...extra };
}

describe("online identity verifier (#1008)", () => {
  const secret = "e2e-only-secret";

  it("accepts signed E2E test tokens and rejects tampering, wrong secret and malformed tokens", async () => {
    const verify = createTestTokenVerifier(secret);
    const accountId = "550e8400-e29b-41d4-a716-446655440000";
    const token = signTestAccountToken(secret, accountId);
    expect(await verify(token)).toEqual({ id: accountId, email: null, beta: true });

    const wrongSecret = createTestTokenVerifier("other-secret");
    expect(await wrongSecret(token)).toBeNull();
    expect(await verify(`${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`)).toBeNull();
    expect(await verify("not-a-token")).toBeNull();
    expect(await verify("")).toBeNull();
    expect(await verify(`${token}.extra`)).toBeNull();
    expect(await verify("x".repeat(MAX_AUTH_TOKEN_LENGTH + 1))).toBeNull();
    expect(
      await verify(`${Buffer.from("bad id!").toString("base64url")}.${"0".repeat(64)}`),
    ).toBeNull();
    expect(() => signTestAccountToken("", accountId)).toThrow();
    expect(() => signTestAccountToken(secret, "bad id")).toThrow();
  });

  it("computes beta access from created_at and the allowlist env (#1209)", async () => {
    const verifyFor = (body: Record<string, unknown>, env: Record<string, string | undefined>) =>
      createSupabaseTokenVerifier(
        { url: "https://proj.supabase.co", anonKey: "anon-key" },
        (async () =>
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { "content-type": "application/json" },
          })) as unknown as typeof fetch,
        env,
      );
    const env = {
      BETA_ACCESS_CUTOFF: "2026-12-01T00:00:00.000Z",
      BETA_ALLOWLIST_EMAILS: "allowed@riftbound.gg",
    };
    const old = verifyFor(
      { id: "acct-old", email: "old@riftbound.gg", created_at: "2026-06-01T00:00:00Z" },
      env,
    );
    expect(await old("token")).toEqual({ id: "acct-old", email: "old@riftbound.gg", beta: true });
    const fresh = verifyFor(
      { id: "acct-new", email: "new@riftbound.gg", created_at: "2026-12-15T00:00:00Z" },
      env,
    );
    expect(await fresh("token")).toEqual({
      id: "acct-new",
      email: "new@riftbound.gg",
      beta: false,
    });
    const allowed = verifyFor(
      { id: "acct-allowed", email: "allowed@riftbound.gg", created_at: "2026-12-15T00:00:00Z" },
      env,
    );
    expect(await allowed("token")).toMatchObject({ id: "acct-allowed", beta: true });
  });

  it("verifies Supabase access tokens through GoTrue without leaking the token", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://proj.supabase.co/auth/v1/user");
      expect(init?.method).toBe("GET");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      const headers = init?.headers as Record<string, string>;
      expect(headers.apikey).toBe("anon-key");
      expect(headers.Authorization).toBe("Bearer good-token");
      return new Response(
        JSON.stringify({
          id: "550e8400-e29b-41d4-a716-446655440000",
          email: "a@b.co",
          user_metadata: { display_name: "Marco", full_name: "Other" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const verify = createSupabaseTokenVerifier(
      { url: "https://proj.supabase.co/", anonKey: "anon-key" },
      fetchImpl as unknown as typeof fetch,
    );
    expect(await verify("good-token")).toEqual({
      id: "550e8400-e29b-41d4-a716-446655440000",
      email: "a@b.co",
      displayName: "Marco",
      beta: false,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const deny = createSupabaseTokenVerifier(
      { url: "https://proj.supabase.co", anonKey: "anon-key" },
      (async () => new Response("denied", { status: 401 })) as unknown as typeof fetch,
    );
    expect(await deny("secret-token")).toBeNull();

    const badBody = createSupabaseTokenVerifier(
      { url: "https://proj.supabase.co", anonKey: "anon-key" },
      (async () =>
        new Response(JSON.stringify({ id: "bad id!" }), {
          status: 200,
        })) as unknown as typeof fetch,
    );
    expect(await badBody("secret-token")).toBeNull();

    const offline = createSupabaseTokenVerifier(
      { url: "https://proj.supabase.co", anonKey: "anon-key" },
      (async () => {
        throw new Error("network down with Bearer secret-token");
      }) as unknown as typeof fetch,
    );
    expect(await offline("secret-token")).toBeNull();
  });

  it("selects Supabase when configured, the E2E secret only when explicitly set, else undefined", async () => {
    const supabaseEnv = {
      NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      ONLINE_TEST_AUTH_SECRET: secret,
    };
    const supabaseVerify = createOnlineAccessTokenVerifier(
      supabaseEnv,
      (async () =>
        new Response(JSON.stringify({ id: "acct-1" }), { status: 200 })) as unknown as typeof fetch,
    );
    expect(await supabaseVerify?.("token")).toEqual({ id: "acct-1", email: null, beta: false });

    const testOnly = createOnlineAccessTokenVerifier({ ONLINE_TEST_AUTH_SECRET: secret });
    expect(testOnly).toBeDefined();
    expect(await testOnly?.(signTestAccountToken(secret, "acct-test"))).toEqual({
      id: "acct-test",
      email: null,
      beta: true,
    });
    expect(createOnlineAccessTokenVerifier({})).toBeUndefined();
  });

  it("accepts authToken on hello/queue v1 messages and rejects oversized tokens", () => {
    for (const message of [
      { type: "hello", v: V, action: "create", name: "Ada", authToken: "jwt" },
      { type: "queue", v: V, action: "join", mode: "ranked", authToken: "jwt" },
    ]) {
      expect(parseClientMessage(JSON.stringify(message)).ok).toBe(true);
    }
    expect(
      parseClientMessage(
        JSON.stringify({ type: "queue", v: V, action: "join", authToken: "x".repeat(4097) }),
      ).ok,
    ).toBe(false);
  });
});

describe("RoomManager account identity and ranked gate (#1008)", () => {
  it("verifies the account token server-side, persists it on the seat and rejects invalid tokens", async () => {
    const verify = vi.fn(async (token: string) =>
      token === "good-token" ? { id: "acct-1", email: "a@b.c", beta: true } : null,
    );
    const manager = managerWith(verify);
    const host = new TestConnection("host");
    await manager.handleMessage(host, {
      type: "hello",
      v: V,
      action: "create",
      name: "Ada",
      authToken: "good-token",
    });
    const welcome = host.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(verify).toHaveBeenCalledWith("good-token");
    expect(host.accountId).toBe("acct-1");
    expect(manager.runtime.roomsByCode.get(welcome.roomCode)?.seats.p1?.accountId).toBe("acct-1");

    const attacker = new TestConnection("attacker");
    const secret = "secret-token-value";
    await manager.handleMessage(attacker, {
      type: "hello",
      v: V,
      action: "create",
      name: "Eve",
      authToken: secret,
    });
    expect(attacker.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });
    const wire = JSON.stringify(attacker.messages);
    expect(wire).toContain("Invalid account token");
    expect(wire).not.toContain(secret);
    expect(manager.runtime.roomsByCode.size).toBe(1);
  });

  it("uses the verified account display name when the client omits the seat name", async () => {
    const verify = vi.fn(async (token: string) =>
      token === "good-token"
        ? { id: "acct-name", email: null, displayName: "Marco", beta: true }
        : { id: "acct-other", email: null, displayName: "Rival", beta: true },
    );
    const manager = managerWith(verify);
    const host = new TestConnection("host");
    await manager.handleMessage(host, {
      type: "hello",
      v: V,
      action: "create",
      authToken: "good-token",
    });
    const welcome = host.messages.find((message) => message.type === "welcome");
    expect(welcome?.type === "welcome" ? welcome.room.seats.p1?.name : null).toBe("Marco");

    const guest = new TestConnection("guest");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    await manager.handleMessage(guest, {
      type: "hello",
      v: V,
      action: "join",
      roomCode: welcome.roomCode,
      authToken: "other-token",
    });
    const guestWelcome = guest.messages.find((message) => message.type === "welcome");
    expect(guestWelcome?.type === "welcome" ? guestWelcome.room.seats.p2?.name : null).toBe(
      "Rival",
    );

    const named = new TestConnection("named");
    await manager.handleMessage(named, {
      type: "hello",
      v: V,
      action: "create",
      name: "Ada",
      authToken: "good-token",
    });
    const namedWelcome = named.messages.find((message) => message.type === "welcome");
    expect(namedWelcome?.type === "welcome" ? namedWelcome.room.seats.p1?.name : null).toBe("Ada");
  });

  it("rejects a token clearly when no identity verifier is configured", async () => {
    const manager = managerWith();
    const client = new TestConnection("client");
    await manager.handleMessage(client, {
      type: "hello",
      v: V,
      action: "create",
      name: "Ada",
      authToken: "some-token",
    });
    expect(client.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Account sign-in is not configured on this server",
    });
  });

  it("carries the verified account display name into matched queue seats", async () => {
    const verify = vi.fn(async (value: string) =>
      value === "tok-marco"
        ? { id: "acct-marco", email: null, displayName: "Marco", beta: true }
        : { id: "acct-rival", email: null, displayName: "Rival", beta: true },
    );
    const manager = managerWith(verify);
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(alice, queue({ name: "Ada", authToken: "tok-marco" }));
    await manager.handleMessage(bob, queue({ authToken: "tok-rival" }));
    const matching = alice.messages.find(
      (message) => message.type === "queue" && message.state === "matched",
    );
    expect(matching?.type).toBe("queue");
    if (matching?.type !== "queue") return;
    const room = manager.runtime.roomsByCode.get(matching.roomCode!);
    expect(room?.seats.p1?.name).toBe("Ada");
    expect(room?.seats.p2?.name).toBe("Rival");
    expect(room?.record.seats.p2?.name).toBe("Rival");
  });

  it("rejects ranked without an account or with an invalid token and never queues them", async () => {
    const verify = vi.fn(async (token: string) =>
      token === "good-token" ? { id: "acct-ranked", email: null, beta: true } : null,
    );
    const manager = managerWith(verify);
    const guest = new TestConnection("guest");
    await manager.handleMessage(guest, queue({ mode: "ranked", name: "Guest" }));
    expect(guest.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Sign in to play online",
    });

    const forged = new TestConnection("forged");
    await manager.handleMessage(
      forged,
      queue({ mode: "ranked", name: "Eve", authToken: "bad-token" }),
    );
    expect(forged.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Invalid account token",
    });
    expect(JSON.stringify(forged.messages)).not.toContain("bad-token");
    expect(
      manager.runtime.extensions.find((extension) => extension.name === "queue"),
    ).toBeDefined();
  });

  it("rejects ranked from a verified non-beta account and keeps casual without a rating (#1209)", async () => {
    const verify = vi.fn(async (value: string) => {
      if (value === "new-token") {
        return { id: "acct-new", email: "new@riftbound.gg", beta: false };
      }
      if (value === "beta-token") {
        return { id: "acct-beta", email: "old@riftbound.gg", beta: true };
      }
      return null;
    });
    const manager = managerWith(verify);
    const fresh = new TestConnection("fresh");
    await manager.handleMessage(
      fresh,
      queue({ mode: "ranked", name: "New", authToken: "new-token" }),
    );
    expect(fresh.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Ranked isn't available yet.",
    });
    expect(
      manager.runtime.extensions.find((extension) => extension.name === "queue"),
    ).toBeDefined();

    await manager.handleMessage(
      fresh,
      queue({ mode: "casual", name: "New", authToken: "new-token" }),
    );
    const waiting = fresh.messages.find(
      (message) => message.type === "queue" && message.state === "waiting",
    );
    expect(waiting).toMatchObject({ type: "queue", state: "waiting", mode: "casual" });
    expect(waiting).not.toHaveProperty("rating");

    const beta = new TestConnection("beta");
    await manager.handleMessage(
      beta,
      queue({ mode: "ranked", name: "Old", authToken: "beta-token" }),
    );
    expect(beta.messages.find((message) => message.type === "queue")?.rating).toMatchObject({
      rating: 1500,
    });
  });

  it("queues a verified ranked player with mode/position/own rating and no identity leak", async () => {
    const accountId = "550e8400-e29b-41d4-a716-446655440000";
    const token = "secret-ranked-token";
    const verify = vi.fn(async (value: string) =>
      value === token ? { id: accountId, email: null, beta: true } : null,
    );
    const manager = managerWith(verify);
    const player = new TestConnection("p1");
    await manager.handleMessage(player, queue({ mode: "ranked", name: "Ada", authToken: token }));
    const waiting = player.messages.find(
      (message) => message.type === "queue" && message.state === "waiting",
    );
    expect(waiting).toMatchObject({
      type: "queue",
      state: "waiting",
      mode: "ranked",
      position: 1,
      rating: {
        season: expect.stringMatching(/^\d{4}-\d{2}$/),
        rating: 1500,
        peakRating: 1500,
        games: 0,
        wins: 0,
        losses: 0,
      },
    });
    const wire = JSON.stringify(player.messages);
    expect(wire).not.toContain(token);
    expect(wire).not.toContain(accountId);
  });
});

describe("GET /ranked/me and account message rate limit (#1008)", () => {
  it("returns 403 beta_required for non-beta accounts (#1209)", async () => {
    const { startOnlineServer } = await import("@/server/online/server");
    const store = new (await import("@/lib/sim/online")).MemoryOnlineStore();
    const server = await startOnlineServer({
      port: 0,
      heartbeatIntervalMs: 0,
      now: () => Date.UTC(2026, 11, 15, 12, 0, 0),
      store,
      verifyAccessToken: async (token) =>
        token === "new-token"
          ? { id: "acct-new", email: "new@riftbound.gg", beta: false }
          : token === "beta-token"
            ? { id: "acct-beta", email: "old@riftbound.gg", beta: true }
            : null,
    });
    try {
      const blocked = await fetch(`${server.url}/ranked/me`, {
        headers: { Authorization: "Bearer new-token" },
      });
      expect(blocked.status).toBe(403);
      expect(await blocked.json()).toEqual({
        error: "beta_required",
        message: "This feature is coming soon.",
      });
      const allowed = await fetch(`${server.url}/ranked/me`, {
        headers: { Authorization: "Bearer beta-token" },
      });
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toMatchObject({ rating: 1500 });
    } finally {
      await server.close();
    }
  });

  it("serves only the authenticated player's own profile and validates season", async () => {
    const { startOnlineServer } = await import("@/server/online/server");
    const store = new (await import("@/lib/sim/online")).MemoryOnlineStore();
    const token = signTestAccountToken("secret", "acct-1");
    const server = await startOnlineServer({
      port: 0,
      heartbeatIntervalMs: 0,
      now: () => Date.UTC(2026, 11, 15, 12, 0, 0),
      store,
      verifyAccessToken: createTestTokenVerifier("secret"),
    });
    try {
      const noAuth = await fetch(`${server.url}/ranked/me`);
      expect(noAuth.status).toBe(401);
      expect(await noAuth.json()).toMatchObject({ error: "unauthorized" });

      const invalid = await fetch(`${server.url}/ranked/me`, {
        headers: { Authorization: "Bearer wrong-token" },
      });
      expect(invalid.status).toBe(401);
      const invalidBody = await invalid.json();
      expect(invalidBody).toMatchObject({
        error: "unauthorized",
        message: "Invalid account token",
      });
      expect(JSON.stringify(invalidBody)).not.toContain("wrong-token");

      for (const bad of ["2026-13", "0000-01"]) {
        const badSeason = await fetch(`${server.url}/ranked/me?season=${bad}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(badSeason.status).toBe(400);
        expect(await badSeason.json()).toMatchObject({ error: "invalid_request" });
      }

      const fresh = await fetch(`${server.url}/ranked/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(fresh.status).toBe(200);
      expect(fresh.headers.get("cache-control")).toBe("no-store");
      const freshBody = await fresh.json();
      expect(freshBody).toEqual({
        season: "2026-12",
        rating: 1500,
        peakRating: 1500,
        games: 0,
        wins: 0,
        losses: 0,
      });
      expect(JSON.stringify(freshBody)).not.toContain("acct-1");

      await store.recordRankedMatch({
        matchId: "match-ranked-1",
        accountP1: "acct-1",
        accountP2: "acct-2",
        winnerSeat: "p1",
        reason: "victory",
        now: Date.UTC(2026, 11, 15, 12, 0, 0),
      });
      const updated = await fetch(`${server.url}/ranked/me?season=2026-12`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(await updated.json()).toMatchObject({
        season: "2026-12",
        rating: 1516,
        peakRating: 1516,
        games: 1,
        wins: 1,
        losses: 0,
      });

      // A previous season has its own fresh row, preserved separately.
      const previous = await fetch(`${server.url}/ranked/me?season=2026-11`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(await previous.json()).toMatchObject({ season: "2026-11", rating: 1500, games: 0 });

      // CORS allows the app origin (with the Authorization preflight) for the hook.
      const preflight = await fetch(`${server.url}/ranked/me`, {
        method: "OPTIONS",
        headers: { Origin: "http://localhost:3100" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("http://localhost:3100");
      expect(preflight.headers.get("access-control-allow-headers")).toContain("authorization");
    } finally {
      await server.close();
    }
  });

  it("returns 401 not_configured when no verifier is configured", async () => {
    const { startOnlineServer } = await import("@/server/online/server");
    const server = await startOnlineServer({ port: 0, heartbeatIntervalMs: 0 });
    try {
      const response = await fetch(`${server.url}/ranked/me`, {
        headers: { Authorization: "Bearer token" },
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: "not_configured" });
    } finally {
      await server.close();
    }
  });

  it("rate-limits authenticated messages per account across new connections", async () => {
    const { WebSocket: WsClient } = await import("ws");
    const { parseServerMessage } = await import("@/lib/sim/online");
    const { startOnlineServer } = await import("@/server/online/server");
    const token = signTestAccountToken("secret", "acct-rate");
    let now = 1_000;
    const server = await startOnlineServer({
      port: 0,
      heartbeatIntervalMs: 0,
      now: () => now,
      verifyAccessToken: createTestTokenVerifier("secret"),
      accountRateLimit: { maxMessages: 2, windowMs: 10_000 },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    type Msg = ServerMessage;
    const open = async () => {
      const ws = new WsClient(server.wsUrl);
      const messages: Msg[] = [];
      ws.on("message", (data) => {
        const parsed = parseServerMessage(
          Buffer.isBuffer(data) ? data.toString("utf8") : String(data),
        );
        if (parsed.ok) messages.push(parsed.message);
      });
      await new Promise<void>((resolve, reject) => {
        ws.once("open", () => resolve());
        ws.once("error", reject);
      });
      const wait = async (predicate: (message: Msg) => boolean): Promise<Msg> => {
        const deadline = Date.now() + 5_000;
        for (;;) {
          const found = messages.find(predicate);
          if (found !== undefined) return found;
          if (Date.now() > deadline) throw new Error("Timed out waiting for websocket message");
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };
      return { ws, messages, wait };
    };
    try {
      const first = await open();
      first.ws.send(
        JSON.stringify({
          type: "hello",
          v: V,
          action: "create",
          name: "Ada",
          authToken: token,
        }),
      );
      await first.wait((message) => message.type === "welcome");
      first.ws.send(JSON.stringify({ type: "ping", v: V, nonce: 1 }));
      await first.wait((message) => message.type === "pong" && message.nonce === 1);
      first.ws.send(JSON.stringify({ type: "ping", v: V, nonce: 2 }));
      await first.wait((message) => message.type === "pong" && message.nonce === 2);
      first.ws.send(JSON.stringify({ type: "ping", v: V, nonce: 3 }));
      const limited = await first.wait(
        (message) => message.type === "error" && message.code === "rate_limited",
      );
      expect(limited).toMatchObject({ type: "error", code: "rate_limited" });

      // A fresh socket for the same account does not reset the account bucket.
      const second = await open();
      second.ws.send(
        JSON.stringify({ type: "hello", v: V, action: "create", name: "Ada", authToken: token }),
      );
      await second.wait((message) => message.type === "welcome");
      second.ws.send(JSON.stringify({ type: "ping", v: V, nonce: 4 }));
      const limitedAgain = await second.wait(
        (message) => message.type === "error" && message.code === "rate_limited",
      );
      expect(limitedAgain).toMatchObject({ code: "rate_limited" });
      first.ws.close();
      second.ws.close();
      now += 10_001;
    } finally {
      await server.close();
    }
  });
});
