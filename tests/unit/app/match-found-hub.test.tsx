// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearOnlineSession,
  readMatchOrigin,
  takeRequeueRequest,
  writeMatchOrigin,
  writeOnlineSession,
  writeRequeueRequest,
} from "@/app/online/online-session";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("online session match flow helpers (#1164)", () => {
  it("stores and clears the queue origin and match-found-seen flag per room", () => {
    writeOnlineSession("ROOM2345", "tok-1", "p1");
    writeMatchOrigin("ROOM2345", { kind: "queue", mode: "ranked", deckKey: "starter:annie" });
    expect(readMatchOrigin("ROOM2345")).toEqual({
      kind: "queue",
      mode: "ranked",
      deckKey: "starter:annie",
    });
    expect(readMatchOrigin("OTHER234")).toBeNull();

    clearOnlineSession("ROOM2345");
    expect(readMatchOrigin("ROOM2345")).toBeNull();
  });

  it("consumes a requeue request once and ignores malformed payloads", () => {
    writeRequeueRequest({ mode: "casual", deckKey: "starter:garen" });
    expect(takeRequeueRequest()).toEqual({ mode: "casual", deckKey: "starter:garen" });
    expect(takeRequeueRequest()).toBeNull();
    window.sessionStorage.setItem("riftbound.online.requeue", "{broken");
    expect(takeRequeueRequest()).toBeNull();
    expect(window.sessionStorage.getItem("riftbound.online.requeue")).toBeNull();
    window.sessionStorage.setItem(
      "riftbound.online.requeue",
      JSON.stringify({ mode: "weird", deckKey: "starter:annie" }),
    );
    expect(takeRequeueRequest()).toBeNull();
  });
});
