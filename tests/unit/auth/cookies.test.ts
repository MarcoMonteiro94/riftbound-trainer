import { describe, expect, it } from "vitest";
import {
  applyCookiePersistence,
  cookieIsDeletion,
  isSessionOnlyHint,
  SESSION_ONLY_COOKIE_VALUE,
} from "@/lib/auth/cookies";

describe("auth cookie persistence policy (#1128)", () => {
  it("keeps persistent cookies untouched when persistence is requested", () => {
    const options = { maxAge: 34560000, expires: new Date("2028-01-25T00:00:00Z"), path: "/" };
    expect(applyCookiePersistence(options, true)).toBe(options);
  });

  it("turns written cookies into session cookies when persistence is off", () => {
    const options = {
      maxAge: 34560000,
      expires: new Date("2028-01-25T00:00:00Z"),
      path: "/",
      sameSite: "lax" as const,
    };
    expect(applyCookiePersistence(options, false)).toEqual({ path: "/", sameSite: "lax" });
  });

  it("preserves cookie deletions when persistence is off", () => {
    const deletion = { maxAge: 0, path: "/" };
    expect(cookieIsDeletion(deletion)).toBe(true);
    expect(applyCookiePersistence(deletion, false)).toBe(deletion);
  });

  it("recognizes the session-only hint value", () => {
    expect(isSessionOnlyHint(SESSION_ONLY_COOKIE_VALUE)).toBe(true);
    expect(isSessionOnlyHint("0")).toBe(false);
    expect(isSessionOnlyHint(undefined)).toBe(false);
  });
});
