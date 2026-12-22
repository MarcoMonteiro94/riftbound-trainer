import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  failureReport,
  failureSlug,
  violationLogLine,
  writeFailure,
} from "../../../scripts/play/property-failure";
import { VIEWPORTS, type RunConfig, type RunResult } from "../../../scripts/play/property-run";

const config: RunConfig = {
  deck: "azir",
  seed: 3990,
  playSeed: 382039,
  viewport: VIEWPORTS[0]!,
  mode: "random",
  steps: 150,
};
const result: RunResult = {
  violation: { kind: "covered", detail: "button[View Brass] is covered by img[?] (0/49)" },
  actions: ["End Turn", "Resolve", "Pass Focus"],
  finished: false,
  step: 3,
};

describe("property failure artifact (#1292)", () => {
  it("prints seed, original actions and detail in one log line", () => {
    const line = violationLogLine(12345, config, result);
    expect(line).toContain("PROP_SEED=12345");
    expect(line).toContain("seed=3990");
    expect(line).toContain("playSeed=382039");
    expect(line).toContain("kind=covered");
    expect(line).toContain("detail=");
    expect(line).toContain("button[View Brass] is covered by img[?] (0/49)");
    expect(line).toContain('actions=["End Turn","Resolve","Pass Focus"]');
  });

  it("keeps the original violation and the minimal actions in the report", () => {
    const report = failureReport(12345, config, result, ["Resolve"], true);
    expect(failureReport(12345, config, result, ["Resolve"]).reproducedOnMinimal).toBe(false);
    expect(report.violation).toEqual(result.violation);
    expect(report.originalActions).toEqual(result.actions);
    expect(report.minimalActions).toEqual(["Resolve"]);
    expect(report.reproducedOnMinimal).toBe(true);
    expect(report.config).toEqual({
      deck: "azir",
      seed: 3990,
      playSeed: 382039,
      viewport: "1440x900",
      mode: "random",
      steps: 150,
    });
    expect(failureSlug(config)).toBe("1440x900-azir-seed3990-random");
  });

  it("writes only failure.json and failure.png, without traces", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "property-failure-"));
    try {
      const slug = failureSlug(config);
      fs.mkdirSync(path.join(dir, slug));
      fs.writeFileSync(path.join(dir, slug, "trace.zip"), "stale trace");
      const report = failureReport(12345, config, result, ["Resolve"], true);
      const artifact = writeFailure(dir, config, report, Buffer.from("png-bytes"));
      expect(artifact.dir).toBe(path.join(dir, slug));
      expect(artifact.files).toEqual(["failure.json", "failure.png"]);
      expect(fs.readdirSync(artifact.dir).sort()).toEqual(["failure.json", "failure.png"]);
      expect(fs.readFileSync(path.join(artifact.dir, "failure.png"), "utf8")).toBe("png-bytes");
      const saved = JSON.parse(
        fs.readFileSync(path.join(artifact.dir, "failure.json"), "utf8"),
      ) as ReturnType<typeof failureReport>;
      expect(saved.violation).toEqual(result.violation);
      expect(saved.originalActions).toEqual(result.actions);
      expect(saved.minimalActions).toEqual(["Resolve"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes the original failure before the shrink updates the minimal actions", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "property-original-"));
    try {
      const report = failureReport(12345, config, result, result.actions);
      writeFailure(dir, config, report);
      const saved = JSON.parse(
        fs.readFileSync(path.join(dir, failureSlug(config), "failure.json"), "utf8"),
      ) as ReturnType<typeof failureReport>;
      expect(saved.originalActions).toEqual(result.actions);
      expect(saved.minimalActions).toEqual(result.actions);
      expect(saved.reproducedOnMinimal).toBe(false);
      expect(saved.violation?.detail).toBe(result.violation?.detail);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
