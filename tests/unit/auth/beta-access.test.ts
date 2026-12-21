import { describe, expect, it } from "vitest";
import {
  BETA_ALLOWLIST_ENV,
  BETA_CUTOFF_ENV,
  BETA_REQUIRED_ERROR,
  BETA_REQUIRED_MESSAGE,
  DEFAULT_BETA_ACCESS_CUTOFF,
  isBetaAccount,
  parseBetaAccessCutoff,
  parseBetaAllowlist,
} from "@/lib/beta-access";

const CUTOFF = "2026-12-01T00:00:00.000Z";
const env = {
  [BETA_CUTOFF_ENV]: CUTOFF,
  [BETA_ALLOWLIST_ENV]: " Beta@Riftbound.gg , second@example.com ",
};

describe("beta access gate (#1209)", () => {
  it("parses comma-separated allowlist emails trimmed and lowercased", () => {
    expect([...parseBetaAllowlist(" A@x.co, , b@X.co ")]).toEqual(["a@x.co", "b@x.co"]);
    expect([...parseBetaAllowlist(undefined)]).toEqual([]);
    expect([...parseBetaAllowlist("  , ")]).toEqual([]);
  });

  it("uses the configured cutoff, falling back to the default deploy cutoff", () => {
    expect(parseBetaAccessCutoff(CUTOFF)).toBe(Date.parse(CUTOFF));
    expect(parseBetaAccessCutoff(undefined)).toBe(Date.parse(DEFAULT_BETA_ACCESS_CUTOFF));
    expect(parseBetaAccessCutoff("not-a-date")).toBe(Date.parse(DEFAULT_BETA_ACCESS_CUTOFF));
  });

  it("keeps existing accounts created before the cutoff as beta", () => {
    expect(
      isBetaAccount({ email: "old@riftbound.gg", createdAt: "2026-11-30T23:59:59.999Z" }, env),
    ).toBe(true);
    expect(
      isBetaAccount({ email: "old@riftbound.gg", createdAt: "2026-06-01T00:00:00Z" }, env),
    ).toBe(true);
  });

  it("blocks new accounts created at or after the cutoff unless allowlisted", () => {
    expect(isBetaAccount({ email: "new@riftbound.gg", createdAt: CUTOFF }, env)).toBe(false);
    expect(
      isBetaAccount({ email: "new@riftbound.gg", createdAt: "2026-12-15T00:00:00.000Z" }, env),
    ).toBe(false);
    expect(
      isBetaAccount({ email: "BETA@riftbound.gg", createdAt: "2026-12-15T00:00:00.000Z" }, env),
    ).toBe(true);
    expect(
      isBetaAccount({ email: "second@example.com", createdAt: "2030-01-01T00:00:00Z" }, env),
    ).toBe(true);
  });

  it("fails closed without a valid created_at and never matches an empty email", () => {
    expect(isBetaAccount({ email: "old@riftbound.gg", createdAt: null }, env)).toBe(false);
    expect(isBetaAccount({ email: "old@riftbound.gg", createdAt: undefined }, env)).toBe(false);
    expect(isBetaAccount({ email: "old@riftbound.gg", createdAt: "garbage" }, env)).toBe(false);
    expect(isBetaAccount({ email: null, createdAt: "2026-06-01T00:00:00Z" }, env)).toBe(true);
    const allowlistOnly = { [BETA_ALLOWLIST_ENV]: "x@y.co" };
    expect(isBetaAccount({ email: "x@y.co", createdAt: null }, allowlistOnly)).toBe(true);
    expect(isBetaAccount({ email: "", createdAt: null }, allowlistOnly)).toBe(false);
  });

  it("reads dates as Date objects too and exports stable error copy", () => {
    expect(
      isBetaAccount(
        { email: "old@riftbound.gg", createdAt: new Date("2026-01-01T00:00:00Z") },
        env,
      ),
    ).toBe(true);
    expect(BETA_REQUIRED_ERROR).toBe("beta_required");
    expect(BETA_REQUIRED_MESSAGE).toBe("This feature is coming soon.");
  });
});
