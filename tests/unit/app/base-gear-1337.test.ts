import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client/scenarios";

const source = (file: string) => readFileSync(path.resolve(__dirname, "../../..", file), "utf8");
const css = (file: string) =>
  source(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

// #1337: Base Gears are buttons of the board; they use the same reset and playable
// styles as the other board buttons (play.module.css), never the browser's default
// grey button background.
describe("Base Gear buttons (#1337)", () => {
  it("has selectable, read-only and exhausted Gears in the Base beside a unit", () => {
    const controller = createScenarioController("base-gear-1337");
    const state = controller.getState();
    const base = state.players.p1.base.map((id) => ({
      id,
      name: controller.defs[state.cards[id]!.defId]?.name,
      type: controller.defs[state.cards[id]!.defId]?.type,
      exhausted: state.cards[id]!.exhausted,
    }));
    expect(base.find((card) => card.name === "Selectable Gear")).toMatchObject({
      type: "gear",
      exhausted: false,
    });
    expect(base.find((card) => card.name === "Read Only Gear")).toMatchObject({
      type: "gear",
      exhausted: false,
    });
    expect(base.find((card) => card.name === "Exhausted Gear")).toMatchObject({
      type: "gear",
      exhausted: true,
    });
    const equips = controller
      .legalIntents("p1")
      .filter(
        (intent): intent is Extract<typeof intent, { type: "activateAbility" }> =>
          intent.type === "activateAbility" && intent.abilityId === "kw:equip:0",
      )
      .map(
        (intent) =>
          controller.defs[state.cards[intent.sourceId as keyof typeof state.cards]!.defId]?.name,
      );
    expect(equips).toEqual(expect.arrayContaining(["Selectable Gear", "Exhausted Gear"]));
    expect(equips).not.toContain("Read Only Gear");
  });

  it("wraps the selectable Base Gear in the play card button reset", () => {
    const card = source("src/components/table/Card.tsx");
    expect(card).toMatch(/import playStyles from "\.\/play\.module\.css";/);
    expect(card).toMatch(/className=\{`\$\{styles\.cardButton\} \$\{playStyles\.cardButton\}`\}/);
    const play = css("src/components/table/play.module.css");
    expect(play).toMatch(/\.cardButton \{[^}]*border: 0;[^}]*background: transparent;/);
    const table = css("src/components/table/table.module.css");
    expect(table).toMatch(
      /\.attached \.cardButton, \.cornerZone \.attached \.cardButton \{[^}]*outline: none;[^}]*transform: none;/,
    );
  });
});
