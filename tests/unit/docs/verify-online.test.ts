import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const SKILL_DIR = path.join(ROOT, ".claude", "skills", "verify-online");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const exists = (file: string) => fs.existsSync(path.join(ROOT, file));

const FEATURES = [
  "hub-entry",
  "room-lobby",
  "quick-match",
  "match-play",
  "action-timers",
  "reconnect",
  "grace-timeout",
  "concede-leave-rematch",
  "spectator-watch",
  "mobile-390x844",
] as const;

describe("verify-online skill (#930)", () => {
  it("ships SKILL.md with frontmatter and the required sections", () => {
    const skill = read(".claude/skills/verify-online/SKILL.md");
    expect(skill).toMatch(/^---\nname: verify-online\n/);
    expect(skill).toMatch(/description: ".*online.*"/i);
    for (const heading of [
      "## Launch",
      "## Doctor",
      "## Drive",
      "## Evidence",
      "## Cleanup",
      "## Helpers",
    ]) {
      expect(skill).toContain(heading);
    }
    expect(skill).toContain("features/README.md");
    expect(skill).toContain("docs/feature-map-online.md");
    expect(skill).toContain("out/verify/evidence");
  });

  it("ships executable launch, doctor and cleanup scripts plus a driver", () => {
    for (const name of ["launch.sh", "doctor.sh", "cleanup.sh"]) {
      const rel = `.claude/skills/verify-online/scripts/${name}`;
      expect(exists(rel), `${rel} exists`).toBe(true);
      const mode = fs.statSync(path.join(ROOT, rel)).mode;
      expect(mode & 0o111, `${rel} is executable`).not.toBe(0);
      expect(fs.statSync(path.join(ROOT, rel)).size).toBeGreaterThan(200);
    }
    const driver = read(".claude/skills/verify-online/scripts/driver.ts");
    expect(driver).toContain("createRoom");
    expect(driver).toContain("readyBoth");
    expect(driver).toContain("passInteractiveSetup");
    expect(driver).toContain("playCardFromHand");
    expect(driver).not.toContain('from "../fixture"');
    expect(driver).toContain("recordVideo");
    expect(driver).toContain("tracing");
    expect(driver).toContain("online-watch");
    expect(driver).toContain("quick-match");
    expect(driver).not.toMatch(/\/dev\/table/);
    expect(driver).not.toMatch(/[?&]scenario=/);
  });

  it("creates the feature map with one file per feature using the four H2 contract", () => {
    const readme = read(".claude/skills/verify-online/features/README.md");
    for (const feature of FEATURES) {
      expect(readme, `README lists ${feature}`).toContain(`./${feature}.md`);
      const file = `.claude/skills/verify-online/features/${feature}.md`;
      expect(exists(file), `${file} exists`).toBe(true);
      const text = read(file);
      expect(text).toMatch(/^# .+\n/);
      const headings = text
        .split("\n")
        .filter((line) => line.startsWith("## "))
        .map((line) => line.slice(3));
      expect(headings, `${feature} H2 sections`).toEqual([
        "Sub-features",
        "How to get to it (user POV)",
        "Driving it with verify-online",
        "Gotchas",
      ]);
    }
  });

  it("documents the online feature map and links it from the main map", () => {
    expect(exists("docs/feature-map-online.md")).toBe(true);
    const map = read("docs/feature-map-online.md");
    for (const feature of FEATURES) expect(map).toContain(feature);
    expect(map).toContain("verify-online");
    expect(map).toContain("tests/e2e/online/");
    expect(read("docs/feature-map.md")).toContain("feature-map-online.md");
  });

  it("records the 19/12 requirement update (open spectator hands) and the global saved-decks limitation", () => {
    const map = read("docs/feature-map-online.md");
    expect(map).toContain("mesma mesa do bot");
    expect(map).toContain("#957");
    expect(map).toContain("mãos");
    expect(map).toContain("Decks salvos são globais");
    expect(map).toContain("Guest");
    const feature = read(".claude/skills/verify-online/features/spectator-watch.md");
    expect(feature).toContain("#957");
    expect(feature).toContain("hands");
    expect(feature).not.toContain("no own hand or action controls");
    const readme = read(".claude/skills/verify-online/features/README.md");
    expect(readme).toContain("saved decks are global");
    expect(readme).toContain("#957");
    const report = read("docs/verify-online-report.md");
    expect(report).toContain("#957");
    expect(report).toContain("Decks salvos são globais");
  });

  it("keeps the session report versioned with the live run and gaps", () => {
    expect(exists("docs/verify-online-report.md")).toBe(true);
    const report = read("docs/verify-online-report.md");
    expect(report).toContain("out/verify/evidence");
    for (const feature of FEATURES) expect(report).toContain(feature);
  });
});

describe("verify-online skill directory", () => {
  it("lives under .claude/skills like verify-riftbound", () => {
    expect(fs.existsSync(SKILL_DIR)).toBe(true);
  });
});
