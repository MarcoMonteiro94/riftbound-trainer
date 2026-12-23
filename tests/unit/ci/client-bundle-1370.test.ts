import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import { findLeaks } from "../../../scripts/ci/check-client-bundle";

describe("client bundle check (#1370)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "bundle-"));
    mkdirSync(path.join(dir, "chunks"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const put = (name: string, content: string) => writeFileSync(path.join(dir, name), content);

  it("flags the word in any case, in contents and in file names", () => {
    put("chunks/a.js", 'x("PerSona_versions")');
    put("chunks/personas.css", "");
    put("chunks/b.js", "x(1)");
    expect(findLeaks(dir)).toEqual(["chunks/a.js", "chunks/personas.css"]);
  });

  it("passes a clean build", () => {
    put("chunks/b.js", "x(1)");
    expect(findLeaks(dir)).toEqual([]);
  });

  it("fails loudly when there is no build to check", () => {
    expect(() => findLeaks(path.join(dir, "missing"))).toThrow(/build/i);
  });
});

describe("UI code does not import the database schema (#1370)", () => {
  const restricted = async (code: string, filePath: string) => {
    const [result] = await new ESLint().lintText(code, { filePath });
    return result?.messages.filter((m) => m.ruleId?.endsWith("no-restricted-imports"));
  };

  it("flags a value import, by alias or relative path", async () => {
    const code = [
      'import { decks } from "@/lib/db/schema";',
      'import { profiles } from "../../lib/db/schema";',
      "export const used = [decks, profiles];",
      "",
    ].join("\n");
    expect(await restricted(code, "src/app/decks/probe.ts")).toHaveLength(2);
    expect(await restricted(code, "src/components/shell/probe.ts")).toHaveLength(2);
  }, 60_000);

  it("allows a type-only import", async () => {
    const code = 'import type { decks } from "@/lib/db/schema";\nexport type T = typeof decks;\n';
    expect(await restricted(code, "src/app/decks/probe.ts")).toEqual([]);
  }, 60_000);
});
