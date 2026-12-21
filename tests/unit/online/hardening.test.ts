import { describe, expect, it } from "vitest";
import {
  DEFAULT_ONLINE_CONFIG,
  isOriginAllowed,
  loadOnlineConfig,
  normalizeOrigin,
  parseAllowedOrigins,
} from "@/server/online/config";
import { SlidingWindowLimiter, normalizeIp, resolveClientIp } from "@/server/online/security";
import { createStructuredLogger, errorSummary, redactSensitiveText } from "@/server/online/log";

describe("origin allowlist", () => {
  it("normalizes origins (case, default ports, trailing slash)", () => {
    expect(normalizeOrigin("https://Trainer.Example.COM:443/")).toBe("https://trainer.example.com");
    expect(normalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeOrigin("http://EXAMPLE.com:80")).toBe("http://example.com");
    expect(normalizeOrigin("not an origin")).toBeNull();
    expect(normalizeOrigin("https://example.com/some/path")).toBeNull();
    expect(normalizeOrigin("https://example.com?x=1")).toBeNull();
    expect(normalizeOrigin("javascript:alert(1)")).toBeNull();
  });

  it("parses a comma-separated allowlist and treats empty as unrestricted", () => {
    expect(parseAllowedOrigins(undefined)).toBeUndefined();
    expect(parseAllowedOrigins("   ")).toBeUndefined();
    expect(parseAllowedOrigins("https://trainer.example.com, http://localhost:3100/")).toEqual([
      "https://trainer.example.com",
      "http://localhost:3100",
    ]);
    expect(() => parseAllowedOrigins("https://ok.example, not a url")).toThrow(/ALLOWED_ORIGINS/);
  });

  it("allows any origin when no allowlist is configured", () => {
    expect(isOriginAllowed(undefined, undefined)).toBe(true);
    expect(isOriginAllowed("https://anything.example", undefined)).toBe(true);
  });

  it("rejects missing and foreign origins when an allowlist is configured", () => {
    const allowed = parseAllowedOrigins("https://trainer.example.com");
    expect(isOriginAllowed(undefined, allowed)).toBe(false);
    expect(isOriginAllowed("https://evil.example", allowed)).toBe(false);
    expect(isOriginAllowed("https://trainer.example.com", allowed)).toBe(true);
    expect(isOriginAllowed("https://TRAINER.example.com:443/", allowed)).toBe(true);
  });
});

describe("loadOnlineConfig", () => {
  it("returns safe local defaults when env is empty", () => {
    const config = loadOnlineConfig({});
    expect(config.port).toBe(3001);
    expect(config.host).toBe("127.0.0.1");
    expect(config.allowedOrigins).toBeUndefined();
    expect(config.maxConnections).toBe(DEFAULT_ONLINE_CONFIG.maxConnections);
    expect(config.maxConnectionsPerIp).toBe(DEFAULT_ONLINE_CONFIG.maxConnectionsPerIp);
    expect(config.maxRoomsPerIp).toBe(DEFAULT_ONLINE_CONFIG.maxRoomsPerIp);
    expect(config.trustProxy).toBe(false);
    expect(config.rateLimit).toEqual({ maxMessages: 60, windowMs: 1000 });
    expect(config.actionRateLimit).toEqual({ maxActions: 60, windowMs: 10_000 });
    expect(config.shutdownTimeoutMs).toBe(10_000);
    expect(config.finishedRoomTtlMs).toBe(30_000);
    expect(config.abandonedRoomTtlMs).toBe(30_000);
    expect(config.sweepIntervalMs).toBe(10_000);
  });

  it("parses configured values and normalizes the origin allowlist", () => {
    const config = loadOnlineConfig({
      ONLINE_PORT: "4001",
      ONLINE_HOST: "0.0.0.0",
      ALLOWED_ORIGINS: "https://trainer.example.com,http://localhost:3100",
      MAX_CONNECTIONS: "120",
      MAX_CONNECTIONS_PER_IP: "12",
      MAX_ROOMS_PER_IP: "4",
      ONLINE_TRUST_PROXY: "true",
      ONLINE_CLIENT_IP_HEADER: "fly-client-ip",
      ONLINE_RATE_LIMIT_MAX: "30",
      ONLINE_RATE_LIMIT_WINDOW_MS: "500",
      ONLINE_ACTION_RATE_LIMIT_MAX: "8",
      ONLINE_ACTION_RATE_LIMIT_WINDOW_MS: "2500",
      ONLINE_HANDSHAKE_TIMEOUT_MS: "2000",
      ONLINE_HEARTBEAT_INTERVAL_MS: "15000",
      ONLINE_HTTP_KEEP_ALIVE_TIMEOUT_MS: "3000",
      ONLINE_HTTP_HEADERS_TIMEOUT_MS: "8000",
      ONLINE_HTTP_REQUEST_TIMEOUT_MS: "9000",
      ONLINE_SHUTDOWN_TIMEOUT_MS: "4000",
      ONLINE_FINISHED_ROOM_TTL_MS: "1500",
      ONLINE_ABANDONED_ROOM_TTL_MS: "1200",
      ONLINE_SWEEP_INTERVAL_MS: "250",
    });
    expect(config).toMatchObject({
      port: 4001,
      host: "0.0.0.0",
      allowedOrigins: ["https://trainer.example.com", "http://localhost:3100"],
      maxConnections: 120,
      maxConnectionsPerIp: 12,
      maxRoomsPerIp: 4,
      trustProxy: true,
      clientIpHeader: "fly-client-ip",
      rateLimit: { maxMessages: 30, windowMs: 500 },
      actionRateLimit: { maxActions: 8, windowMs: 2500 },
      handshakeTimeoutMs: 2000,
      heartbeatIntervalMs: 15000,
      httpKeepAliveTimeoutMs: 3000,
      httpHeadersTimeoutMs: 8000,
      httpRequestTimeoutMs: 9000,
      shutdownTimeoutMs: 4000,
      finishedRoomTtlMs: 1500,
      abandonedRoomTtlMs: 1200,
      sweepIntervalMs: 250,
    });
  });

  it("falls back on malformed or out-of-range numbers instead of disabling limits", () => {
    const config = loadOnlineConfig({
      ONLINE_PORT: "abc",
      MAX_CONNECTIONS: "0",
      MAX_CONNECTIONS_PER_IP: "-1",
      MAX_ROOMS_PER_IP: "1.5",
      ONLINE_RATE_LIMIT_MAX: "nan",
      ONLINE_RATE_LIMIT_WINDOW_MS: "0",
      ONLINE_ACTION_RATE_LIMIT_MAX: "0",
      ONLINE_ACTION_RATE_LIMIT_WINDOW_MS: "-5",
      ONLINE_TRUST_PROXY: "nope",
      ONLINE_FINISHED_ROOM_TTL_MS: "abc",
      ONLINE_ABANDONED_ROOM_TTL_MS: "nope",
      ONLINE_SWEEP_INTERVAL_MS: "-10",
    });
    expect(config.port).toBe(DEFAULT_ONLINE_CONFIG.port);
    expect(config.maxConnections).toBe(DEFAULT_ONLINE_CONFIG.maxConnections);
    expect(config.maxConnectionsPerIp).toBe(DEFAULT_ONLINE_CONFIG.maxConnectionsPerIp);
    expect(config.maxRoomsPerIp).toBe(DEFAULT_ONLINE_CONFIG.maxRoomsPerIp);
    expect(config.rateLimit).toEqual(DEFAULT_ONLINE_CONFIG.rateLimit);
    expect(config.actionRateLimit).toEqual(DEFAULT_ONLINE_CONFIG.actionRateLimit);
    expect(config.trustProxy).toBe(false);
    expect(config.finishedRoomTtlMs).toBe(DEFAULT_ONLINE_CONFIG.finishedRoomTtlMs);
    expect(config.abandonedRoomTtlMs).toBe(DEFAULT_ONLINE_CONFIG.abandonedRoomTtlMs);
    expect(config.sweepIntervalMs).toBe(DEFAULT_ONLINE_CONFIG.sweepIntervalMs);
  });

  it("throws on an invalid ALLOWED_ORIGINS entry", () => {
    expect(() => loadOnlineConfig({ ALLOWED_ORIGINS: "https://ok.example,bad" })).toThrow(
      /ALLOWED_ORIGINS/,
    );
  });
});

describe("SlidingWindowLimiter", () => {
  it("limits per key and reopens after the window slides", () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    expect(limiter.allow("a", 0)).toBe(true);
    expect(limiter.allow("a", 100)).toBe(true);
    expect(limiter.allow("a", 200)).toBe(false);
    expect(limiter.allow("b", 200)).toBe(true);
    expect(limiter.allow("a", 1001)).toBe(true);
    expect(limiter.allow("a", 1002)).toBe(false);
    expect(limiter.allow("a", 1101)).toBe(true);
    expect(limiter.size).toBe(2);
  });

  it("drops idle keys when reset or pruned", () => {
    const limiter = new SlidingWindowLimiter(1, 1000);
    expect(limiter.allow("a", 0)).toBe(true);
    limiter.prune(5000);
    expect(limiter.size).toBe(0);
    limiter.reset();
    expect(limiter.size).toBe(0);
  });
});

describe("client IP resolution", () => {
  it("normalizes IPv4-mapped addresses and missing addresses", () => {
    expect(normalizeIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeIp("203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeIp("::1")).toBe("::1");
    expect(normalizeIp(undefined)).toBe("unknown");
  });

  it("ignores X-Forwarded-For unless the proxy is trusted", () => {
    const req = {
      socket: { remoteAddress: "::ffff:172.18.0.4" },
      headers: { "x-forwarded-for": "203.0.113.9, 172.18.0.1" },
    };
    expect(resolveClientIp(req, false)).toBe("172.18.0.4");
    expect(resolveClientIp(req, true)).toBe("203.0.113.9");
  });

  it("falls back to the socket address when the forwarded value is malformed", () => {
    const req = {
      socket: { remoteAddress: "172.18.0.4" },
      headers: { "x-forwarded-for": "not-an-ip" },
    };
    expect(resolveClientIp(req, true)).toBe("172.18.0.4");
  });
});

describe("structured logging", () => {
  it("writes one JSON line per event with time, level and event", () => {
    const lines: string[] = [];
    const logger = createStructuredLogger({
      write: (line) => lines.push(line),
      now: () => 1_700_000_000_000,
    });
    logger.info("server_listening", { port: 3001, host: "127.0.0.1" });
    logger.warn("origin_rejected", { ip: "203.0.113.9" });
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!)).toEqual({
      time: "2023-11-14T22:13:20.000Z",
      level: "info",
      event: "server_listening",
      port: 3001,
      host: "127.0.0.1",
    });
    expect(JSON.parse(lines[1]!)).toMatchObject({
      level: "warn",
      event: "origin_rejected",
      ip: "203.0.113.9",
    });
  });

  it("redacts secret fields, nested tokens and token-like text; never logs stacks", () => {
    const lines: string[] = [];
    const logger = createStructuredLogger({ write: (line) => lines.push(line) });
    const error = new Error("failed token=supersecret");
    logger.error("room_error", {
      token: "seat-token",
      nested: { password: "pw", authorization: "Bearer abc", ok: "token=abc123" },
      error: errorSummary(error),
      stack: error.stack,
    });
    const line = lines[0]!;
    expect(line).not.toContain("seat-token");
    expect(line).not.toContain("supersecret");
    expect(line).not.toContain("abc123");
    expect(line).not.toContain("    at ");
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.token).toBe("[redacted]");
    expect(parsed.nested).toEqual({
      password: "[redacted]",
      authorization: "[redacted]",
      ok: "token=[redacted]",
    });
    expect(parsed.error).toBe("Error: failed token=[redacted]");
  });

  it("redacts common secret key/value patterns", () => {
    expect(redactSensitiveText("Authorization: Bearer abc.def token=xyz")).toBe(
      "Authorization: Bearer [redacted] token=[redacted]",
    );
  });
});

describe("Fly.io proxy Client-IP header (#1001)", () => {
  it("uses Fly-Client-IP only when configured and never trusts a forged X-Forwarded-For", () => {
    const req = {
      socket: { remoteAddress: "6pn:internal" },
      headers: {
        "fly-client-ip": "203.0.113.44",
        "x-forwarded-for": "198.51.100.1",
      },
    };
    // Default behind Caddy keeps using the overwritten X-Forwarded-For.
    expect(resolveClientIp(req, true)).toBe("198.51.100.1");
    // Fly mode reads Fly-Client-IP and ignores the client-supplied X-Forwarded-For chain.
    expect(resolveClientIp(req, true, "fly-client-ip")).toBe("203.0.113.44");
    // The header is only honored behind a trusted proxy.
    expect(resolveClientIp(req, false, "fly-client-ip")).toBe("6pn:internal");
  });

  it("falls back to the socket address when Fly-Client-IP is malformed", () => {
    const req = {
      socket: { remoteAddress: "172.18.0.4" },
      headers: { "fly-client-ip": "not-an-ip" },
    };
    expect(resolveClientIp(req, true, "fly-client-ip")).toBe("172.18.0.4");
  });

  it("parses ONLINE_CLIENT_IP_HEADER with a conservative default", () => {
    expect(loadOnlineConfig({}).clientIpHeader).toBe("x-forwarded-for");
    expect(loadOnlineConfig({ ONLINE_CLIENT_IP_HEADER: "Fly-Client-IP" }).clientIpHeader).toBe(
      "fly-client-ip",
    );
    expect(() => loadOnlineConfig({ ONLINE_CLIENT_IP_HEADER: "x-real-ip" })).toThrow(
      /ONLINE_CLIENT_IP_HEADER/,
    );
  });
});
