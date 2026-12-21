import { describe, expect, it } from "vitest";
import {
  CURSOR_ERROR,
  DEFAULT_PAGE_LIMIT,
  MAX_CURSOR_TIMESTAMP,
  MAX_PAGE_LIMIT,
  PAGE_LIMIT_ERROR,
  StatsCursorError,
  cursorFromRow,
  decodeMatchCursor,
  encodeMatchCursor,
  isOlderThanCursor,
  paginateMatchHistory,
  parseMatchCursor,
  parsePageLimit,
  sortMatchesNewestFirst,
  type MatchCursor,
} from "@/lib/stats";

interface Row {
  readonly matchId: string;
  readonly finishedAt: number;
  readonly label?: string;
}

const row = (matchId: string, finishedAt: number): Row => ({ matchId, finishedAt });

describe("cursor encode/decode (#1047)", () => {
  const cursor: MatchCursor = {
    finishedAt: Date.UTC(2026, 11, 20, 12, 34, 56, 789),
    matchId: "11111111-1111-4111-8111-111111111111",
  };

  it("round-trips timestamp and match id through an opaque URL-safe token", () => {
    const encoded = encodeMatchCursor(cursor);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded).not.toContain(cursor.matchId);
    expect(encoded).not.toContain("11111111");
    expect(decodeMatchCursor(encoded)).toEqual(cursor);
    expect(parseMatchCursor(encoded)).toEqual({ ok: true, cursor });
  });

  it("round-trips unicode/space-free ids and timestamp zero", () => {
    for (const key of [
      { finishedAt: 0, matchId: "m1" },
      { finishedAt: MAX_CURSOR_TIMESTAMP, matchId: "match-with-ümlaut" },
      { finishedAt: 5, matchId: "a b" },
    ] satisfies MatchCursor[]) {
      expect(decodeMatchCursor(encodeMatchCursor(key))).toEqual(key);
    }
  });

  it("treats missing cursor as first page and rejects malformed tokens", () => {
    expect(parseMatchCursor(null)).toEqual({ ok: true, cursor: null });
    expect(parseMatchCursor(undefined)).toEqual({ ok: true, cursor: null });
    for (const invalid of [
      "",
      "!!!",
      "a",
      "e30",
      "bm90LWpzb24",
      Buffer.from(JSON.stringify({ v: 1, t: 10 })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 2, t: 10, m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 10, m: "m1", extra: true })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: -1, m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 1.5, m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: "10", m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: MAX_CURSOR_TIMESTAMP + 1, m: "m1" })).toString(
        "base64url",
      ),
      Buffer.from(JSON.stringify({ v: 1, t: 253402300800000, m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 8640000000000000, m: "m1" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 10, m: "" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 10, m: "   " })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 10, m: "bad\u0000id" })).toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, t: 10, m: "x".repeat(129) })).toString("base64url"),
      "x".repeat(513),
    ]) {
      expect(() => decodeMatchCursor(invalid)).toThrow(StatsCursorError);
      expect(() => decodeMatchCursor(invalid)).toThrow(CURSOR_ERROR);
      expect(parseMatchCursor(invalid)).toEqual({ ok: false, error: CURSOR_ERROR });
    }
  });

  it("refuses to encode an invalid cursor", () => {
    for (const bad of [
      { finishedAt: -1, matchId: "m1" },
      { finishedAt: 1.5, matchId: "m1" },
      { finishedAt: Number.NaN, matchId: "m1" },
      { finishedAt: MAX_CURSOR_TIMESTAMP + 1, matchId: "m1" },
      { finishedAt: 253402300800000, matchId: "m1" },
      { finishedAt: 8640000000000000, matchId: "m1" },
      { finishedAt: 10, matchId: "" },
      { finishedAt: 10, matchId: " " },
      { finishedAt: 10, matchId: "x".repeat(129) },
    ]) {
      expect(() => encodeMatchCursor(bad)).toThrow(StatsCursorError);
    }
  });
});

describe("keyset ordering and pagination (#1047)", () => {
  it("orders newest first and breaks timestamp ties by match id desc", () => {
    const rows = [row("m1", 100), row("m3", 200), row("m2", 200), row("m0", 50)];
    const sorted = sortMatchesNewestFirst(rows);
    expect(sorted.map((item) => item.matchId)).toEqual(["m3", "m2", "m1", "m0"]);
    expect(rows.map((item) => item.matchId)).toEqual(["m1", "m3", "m2", "m0"]);
  });

  it("compares rows against a cursor with strict keyset semantics", () => {
    const cursor = { finishedAt: 200, matchId: "m2" };
    expect(isOlderThanCursor(row("m3", 200), cursor)).toBe(false);
    expect(isOlderThanCursor(row("m2", 200), cursor)).toBe(false);
    expect(isOlderThanCursor(row("m1", 200), cursor)).toBe(true);
    expect(isOlderThanCursor(row("m9", 199), cursor)).toBe(true);
    expect(isOlderThanCursor(row("m9", 201), cursor)).toBe(false);
  });

  it("paginates ties without duplicates or gaps across pages", () => {
    const rows = [row("a", 300), row("b", 200), row("c", 200), row("d", 200), row("e", 100)];
    const seen: string[] = [];
    let cursor: MatchCursor | null = null;
    let pages = 0;
    for (;;) {
      const page = paginateMatchHistory(rows, { cursor, limit: 2 });
      pages += 1;
      seen.push(...page.items.map((item) => item.matchId));
      expect(page.items.length).toBeLessThanOrEqual(2);
      if (page.nextCursor === null) {
        expect(page.hasMore).toBe(false);
        break;
      }
      expect(page.hasMore).toBe(true);
      cursor = decodeMatchCursor(encodeMatchCursor(page.nextCursor));
    }
    expect(pages).toBe(3);
    expect(seen).toEqual(["a", "d", "c", "b", "e"]);
    expect(new Set(seen).size).toBe(rows.length);
  });

  it("handles boundary pages: exact limit, empty rows and cursor after the end", () => {
    const rows = [row("m3", 100), row("m2", 100), row("m1", 100)];
    const exact = paginateMatchHistory(rows, { limit: 3 });
    expect(exact.items.map((item) => item.matchId)).toEqual(["m3", "m2", "m1"]);
    expect(exact.hasMore).toBe(false);
    expect(exact.nextCursor).toBeNull();

    const empty = paginateMatchHistory([]);
    expect(empty).toEqual({ items: [], nextCursor: null, hasMore: false });

    const pastEnd = paginateMatchHistory(rows, { cursor: { finishedAt: 100, matchId: "a" } });
    expect(pastEnd).toEqual({ items: [], nextCursor: null, hasMore: false });

    const beforeStart = paginateMatchHistory(rows, { cursor: { finishedAt: 101, matchId: "m3" } });
    expect(beforeStart.items.map((item) => item.matchId)).toEqual(["m3", "m2", "m1"]);
    expect(beforeStart.hasMore).toBe(false);
    expect(beforeStart.nextCursor).toBeNull();
  });

  it("continues from the last returned item and exposes cursorFromRow", () => {
    const last = cursorFromRow(row("m2", 150));
    expect(last).toEqual({ matchId: "m2", finishedAt: 150 });
    const rows = [row("m4", 200), row("m3", 200), row("m2", 150)];
    const firstPage = paginateMatchHistory(rows, { limit: 2 });
    expect(firstPage.items.map((item) => item.matchId)).toEqual(["m4", "m3"]);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toEqual({ finishedAt: 200, matchId: "m3" });
    const secondPage = paginateMatchHistory(rows, {
      cursor: firstPage.nextCursor,
      limit: 1,
    });
    expect(secondPage.items.map((item) => item.matchId)).toEqual(["m2"]);
    expect(secondPage.hasMore).toBe(false);
    expect(secondPage.nextCursor).toBeNull();
  });

  it("validates the page limit and returns page-limit errors in English", () => {
    expect(DEFAULT_PAGE_LIMIT).toBe(20);
    expect(MAX_PAGE_LIMIT).toBe(100);
    expect(parsePageLimit(null)).toEqual({ ok: true, value: DEFAULT_PAGE_LIMIT });
    expect(parsePageLimit(undefined)).toEqual({ ok: true, value: DEFAULT_PAGE_LIMIT });
    expect(parsePageLimit("1")).toEqual({ ok: true, value: 1 });
    expect(parsePageLimit("100")).toEqual({ ok: true, value: 100 });
    expect(parsePageLimit("025")).toEqual({ ok: true, value: 25 });
    for (const invalid of ["0", "101", "-1", "1.5", "abc", "", " 10"]) {
      expect(parsePageLimit(invalid)).toEqual({ ok: false, error: PAGE_LIMIT_ERROR });
    }
    for (const bad of [0, 101, 1.5, Number.NaN]) {
      expect(() => paginateMatchHistory([], { limit: bad })).toThrow(PAGE_LIMIT_ERROR);
    }
  });
});
