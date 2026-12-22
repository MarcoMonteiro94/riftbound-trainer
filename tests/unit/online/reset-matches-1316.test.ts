import { describe, expect, it } from "vitest";
import { assertResetMatchTarget, parseResetMatchArgs } from "@/lib/db/reset-matches";

describe("reset matches CLI guards (#1316)", () => {
  it("requires exactly one of --personas or --all", () => {
    expect(parseResetMatchArgs(["--personas"])).toEqual({
      mode: "personas",
      allowProduction: false,
    });
    expect(parseResetMatchArgs(["--all", "--allow-production"])).toEqual({
      mode: "all",
      allowProduction: true,
    });
    expect(() => parseResetMatchArgs([])).toThrow(/Usage/);
    expect(() => parseResetMatchArgs(["--personas", "--all"])).toThrow(/Usage/);
  });

  it("allows local databases and refuses remote hosts unless production is explicit", () => {
    expect(
      assertResetMatchTarget("postgresql://postgres:postgres@127.0.0.1:55422/postgres", {
        allowProduction: false,
      }),
    ).toBe("postgresql://postgres:postgres@127.0.0.1:55422/postgres");
    expect(
      assertResetMatchTarget("postgresql://postgres:secret@db.example.com:5432/postgres", {
        allowProduction: true,
      }),
    ).toContain("db.example.com");
    expect(() =>
      assertResetMatchTarget("postgresql://postgres:secret@db.example.com:5432/postgres", {
        allowProduction: false,
      }),
    ).toThrow(/allow-production/);
    expect(() =>
      assertResetMatchTarget("postgresql://u:p@db.project.supabase.co:5432/postgres", {
        allowProduction: false,
      }),
    ).toThrow(/allow-production/);
    expect(() => assertResetMatchTarget(undefined, { allowProduction: true })).toThrow(
      /DATABASE_URL/,
    );
  });
});
