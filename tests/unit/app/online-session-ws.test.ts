// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { onlineWsUrl } from "@/app/online/online-session";

type WindowWithOverride = Window & { __RIFTBOUND_ONLINE_WS_URL__?: unknown };

afterEach(() => {
  delete (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__;
});

describe("onlineWsUrl runtime override", () => {
  it("uses the injected runtime URL and adds /ws to a bare origin", () => {
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "ws://127.0.0.1:3007";
    expect(onlineWsUrl()).toBe("ws://127.0.0.1:3007/ws");
  });

  it("keeps an explicit path and ignores empty/non-string overrides", () => {
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "ws://127.0.0.1:3007/custom";
    expect(onlineWsUrl()).toBe("ws://127.0.0.1:3007/custom");
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "";
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws");
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = 123;
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws");
  });

  it("falls back to port 3001 on the page hostname", () => {
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws");
  });
});
