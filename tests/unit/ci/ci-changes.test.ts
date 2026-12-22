import { describe, expect, it } from "vitest";
import { isDocsOnly, needsE2E } from "../../../scripts/ci/ci-changes";

describe("CI change classification (#1226)", () => {
  it("treats markdown files and docs/ paths as docs-only", () => {
    expect(isDocsOnly(["docs/DEPLOY.md", "README.md", "docs/screenshots/board.png"])).toBe(true);
    expect(isDocsOnly(["CLAUDE.md"])).toBe(true);
  });

  it("runs E2E when any code, config, test or workflow file changes", () => {
    for (const file of [
      "src/app/page.tsx",
      "package.json",
      ".github/workflows/ci.yml",
      "playwright.config.ts",
      "tests/e2e/smoke.spec.ts",
      "scripts/ci/ci-changes.ts",
    ]) {
      expect(needsE2E(["docs/DEPLOY.md", file]), file).toBe(true);
      expect(isDocsOnly(["docs/DEPLOY.md", file]), file).toBe(false);
    }
  });

  it("runs E2E when the change list is empty instead of assuming docs-only", () => {
    expect(isDocsOnly([])).toBe(false);
    expect(needsE2E([])).toBe(true);
  });
});
