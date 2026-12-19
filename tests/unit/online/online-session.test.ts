// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearOnlineSession,
  onlineSessionKey,
  readOnlineSession,
  writeOnlineSession,
} from "@/app/online/online-session";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("online session helper (#950)", () => {
  it("persists the seat token in localStorage per room so closing the tab keeps it", () => {
    writeOnlineSession("ROOM2345", "token-p1", "p1");

    const key = onlineSessionKey("ROOM2345");
    expect(key).toBe("riftbound.online.session.ROOM2345");
    expect(window.localStorage.getItem(key)).toBe(
      JSON.stringify({ token: "token-p1", seat: "p1" }),
    );
    expect(window.sessionStorage.getItem(key)).toBeNull();
    expect(readOnlineSession("ROOM2345")).toEqual({ token: "token-p1", seat: "p1" });

    // Session storage is scoped to one tab; clearing it must not lose the seat.
    window.sessionStorage.clear();
    expect(readOnlineSession("ROOM2345")).toEqual({ token: "token-p1", seat: "p1" });

    writeOnlineSession("ROOM6789", "token-p2", "p2");
    expect(readOnlineSession("ROOM6789")).toEqual({ token: "token-p2", seat: "p2" });
    expect(readOnlineSession("ROOM2345")).toEqual({ token: "token-p1", seat: "p1" });
  });

  it("clears only the room's stored seat on Leave room", () => {
    writeOnlineSession("ROOM2345", "token-p1", "p1");
    writeOnlineSession("ROOM6789", "token-p2", "p2");

    clearOnlineSession("ROOM2345");

    expect(readOnlineSession("ROOM2345")).toBeNull();
    expect(window.localStorage.getItem(onlineSessionKey("ROOM2345"))).toBeNull();
    expect(window.sessionStorage.getItem(onlineSessionKey("ROOM2345"))).toBeNull();
    expect(readOnlineSession("ROOM6789")).toEqual({ token: "token-p2", seat: "p2" });
  });

  it("ignores malformed stored entries", () => {
    window.localStorage.setItem(onlineSessionKey("BROKEN23"), "{not-json");
    expect(readOnlineSession("BROKEN23")).toBeNull();
    window.localStorage.setItem(
      onlineSessionKey("BROKEN24"),
      JSON.stringify({ token: "token", seat: "p3" }),
    );
    expect(readOnlineSession("BROKEN24")).toBeNull();
  });
});
