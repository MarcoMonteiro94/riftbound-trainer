import { afterEach, describe, expect, it } from "vitest";
import { startOnlineServer, type RunningOnlineServer } from "@/server/online/server";
import { onlineBuildVersion } from "@/server/online/version";

describe("online server version endpoint (#1229)", () => {
  let server: RunningOnlineServer | null = null;

  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it("reports the build SHA at GET /version without caching", async () => {
    server = await startOnlineServer({
      port: 0,
      heartbeatIntervalMs: 0,
      version: "0123456789abcdef0123456789abcdef01234567",
    });
    const response = await fetch(`${server.url}/version`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      version: "0123456789abcdef0123456789abcdef01234567",
    });
  });

  it("answers unknown when no build SHA was injected", async () => {
    expect(onlineBuildVersion()).toBe("unknown");
    server = await startOnlineServer({ port: 0, heartbeatIntervalMs: 0 });
    const response = await fetch(`${server.url}/version`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ version: "unknown" });
  });
});
