// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearOnlineAccountData,
  clearOnlineSession,
  matchFoundSeenKey,
  matchOriginKey,
  markMatchFoundSeen,
  onlineNameKey,
  onlineSessionKey,
  readOnlineName,
  readOnlineSession,
  writeMatchOrigin,
  writeOnlineName,
  writeOnlineSession,
  writeRequeueRequest,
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

  it("scopes the chosen online name per account and ignores another account's name (#1243)", () => {
    expect(onlineNameKey("account-a")).toBe("riftbound.online.name.account-a");
    expect(onlineNameKey()).toBe("riftbound.online.name");
    writeOnlineName("Player One", "account-a");

    expect(window.sessionStorage.getItem("riftbound.online.name.account-a")).toBe("Player One");
    expect(readOnlineName("account-a")).toBe("Player One");
    expect(readOnlineName("account-b")).toBeUndefined();
    expect(window.sessionStorage.getItem("riftbound.online.name")).toBeNull();

    // Legacy unscoped names from older builds never win over the signed-in account.
    window.sessionStorage.setItem("riftbound.online.name", "Stale Player");
    expect(readOnlineName("account-b")).toBeUndefined();
    expect(readOnlineName()).toBe("Stale Player");

    writeOnlineName("E2E Player 1", "account-b");
    expect(readOnlineName("account-a")).toBe("Player One");
    expect(readOnlineName("account-b")).toBe("E2E Player 1");
  });

  it("clears the online name and all stored session residues on account sign out", () => {
    writeOnlineSession("ROOM2345", "token-p1", "p1");
    writeOnlineName("Account A");
    writeOnlineName("Account A scoped", "account-a");
    window.localStorage.setItem(onlineSessionKey("ROOM2345"), "legacy");
    window.sessionStorage.setItem(onlineSessionKey("ROOM2345"), "legacy");
    writeMatchOrigin("ROOM2345", { kind: "queue", mode: "casual" });
    markMatchFoundSeen("ROOM2345");
    writeRequeueRequest({ mode: "casual" });
    window.localStorage.setItem("riftbound.theme", "dark");

    clearOnlineAccountData();

    expect(readOnlineName()).toBeUndefined();
    expect(window.sessionStorage.getItem("riftbound.online.name")).toBeNull();
    expect(window.sessionStorage.getItem("riftbound.online.name.account-a")).toBeNull();
    expect(readOnlineSession("ROOM2345")).toBeNull();
    expect(window.localStorage.getItem(onlineSessionKey("ROOM2345"))).toBeNull();
    expect(window.sessionStorage.getItem(onlineSessionKey("ROOM2345"))).toBeNull();
    expect(window.localStorage.getItem(matchOriginKey("ROOM2345"))).toBeNull();
    expect(window.localStorage.getItem(matchFoundSeenKey("ROOM2345"))).toBeNull();
    expect(window.sessionStorage.getItem("riftbound.online.requeue")).toBeNull();
    expect(window.localStorage.getItem("riftbound.theme")).toBe("dark");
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
