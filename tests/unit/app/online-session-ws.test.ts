// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  ONLINE_SERIES_ENABLED,
  onlineWsUrl,
  withSeriesCapability,
} from "@/app/online/online-session";

type WindowWithOverride = Window & { __RIFTBOUND_ONLINE_WS_URL__?: unknown };

afterEach(() => {
  delete (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__;
});

describe("onlineWsUrl runtime override", () => {
  it("uses the injected runtime URL and adds /ws to a bare origin", () => {
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "ws://127.0.0.1:3007";
    expect(onlineWsUrl()).toBe("ws://127.0.0.1:3007/ws?series=1");
  });

  it("keeps an explicit path and ignores empty/non-string overrides", () => {
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "ws://127.0.0.1:3007/custom";
    expect(onlineWsUrl()).toBe("ws://127.0.0.1:3007/custom?series=1");
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = "";
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws?series=1");
    (window as WindowWithOverride).__RIFTBOUND_ONLINE_WS_URL__ = 123;
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws?series=1");
  });

  it("falls back to port 3001 on the page hostname", () => {
    expect(onlineWsUrl()).toBe("ws://localhost:3001/ws?series=1");
  });
});

describe("the best of 3 capability (#1488)", () => {
  it("is on: the page tells the server it can play a best of 3", () => {
    expect(ONLINE_SERIES_ENABLED).toBe(true);
  });

  it("adds ?series=1 when on, keeping the rest of the URL", () => {
    expect(withSeriesCapability("ws://localhost:3001/ws", true)).toBe(
      "ws://localhost:3001/ws?series=1",
    );
    expect(withSeriesCapability("wss://example.test/ws?region=a", true)).toBe(
      "wss://example.test/ws?region=a&series=1",
    );
    expect(withSeriesCapability("ws://localhost:3001/ws", false)).toBe("ws://localhost:3001/ws");
  });
});
