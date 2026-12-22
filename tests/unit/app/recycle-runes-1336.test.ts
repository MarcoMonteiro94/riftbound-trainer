import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import {
  RECYCLE_1336_COUNTS,
  RECYCLE_1336_SIDES,
  RECYCLE_1336_PROBE_NAME,
} from "@/lib/sim/client/fixtures/recycle-runes-1336";

const css = (file: string) =>
  readFileSync(path.resolve(__dirname, "../../..", file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

// #1336: choosing runes to pay offers Recycle inside the rune band, with the project
// font, a whole label and no floating button over the battlefield.
describe("Recycle rune payment (#1336)", () => {
  it("has deterministic scenarios with 1 to 12 runes and a Showdown at either battlefield", () => {
    const seen = new Set<string>();
    for (const side of RECYCLE_1336_SIDES) {
      for (const count of RECYCLE_1336_COUNTS) {
        const controller = createScenarioController(`recycle-1336-${side}-${count}`);
        const state = controller.getState();
        const runes = state.players.p1.base.filter((id) => {
          const card = state.cards[id];
          return card !== undefined && controller.defs[card.defId]?.type === "rune";
        });
        expect(runes, `${side} ${count}: rune count`).toHaveLength(count);
        const exhausted = runes.filter((id) => state.cards[id]!.exhausted);
        if (count >= 2) {
          expect(exhausted.length, `${side} ${count}: one exhausted rune`).toBe(1);
          expect(exhausted.length, `${side} ${count}: one ready rune`).toBeLessThan(runes.length);
          const domains = new Set(
            runes.map((id) => controller.defs[state.cards[id]!.defId]?.domains[0]),
          );
          expect(domains.size, `${side} ${count}: two rune colours`).toBe(2);
        }
        expect(state.showdown?.battlefield, `${side} ${count}: Showdown battlefield`).toBe(
          side === "left" ? "c76" : "c2",
        );
        expect(state.showdown?.focus, `${side} ${count}: Focus`).toBe("p1");
        expect(state.chain.priority, `${side} ${count}: Priority`).toBe("p1");
        const probe = state.players.p1.hand.find(
          (id) => controller.defs[state.cards[id]!.defId]?.name === RECYCLE_1336_PROBE_NAME,
        );
        expect(probe, `${side} ${count}: probe in hand`).toBeDefined();
        expect(
          controller.legalIntents("p1").some((intent) => intent.type === "playCard"),
          `${side} ${count}: probe is playable in the Showdown`,
        ).toBe(true);
        seen.add(`${side}-${count}`);
      }
    }
    expect(seen.size).toBe(24);
  });

  it("styles Recycle with the project font and lays the paying row out inside the rune band", () => {
    const table = css("src/components/table/table.module.css");
    expect(table).toMatch(/\.runes\[data-paying-layout="scroll"\][^{]*\{[^}]*overflow-x: auto;/);
    expect(table).toMatch(/\.runes\[data-paying-layout="stacked"\] \{[^}]*overflow-x: auto;/);
    expect(table).toMatch(
      /\.runes\[data-paying-layout="stacked"\] > \.runeSlot > \.recycleButton \{[^}]*position: absolute;[^}]*bottom: 0;/,
    );
    expect(table).toMatch(/\.runeButton \{([^}]*)\bfont-family: var\(--font-text\);/);
    expect(table).toMatch(
      /\.runeButton\.recycleButton \{[^}]*background: var\(--color-surface\);[^}]*font-family: var\(--font-text\);[^}]*white-space: nowrap;/,
    );
    expect(table).not.toMatch(/\.runeSlot > \.runeButton \+ \.runeButton \{[^}]*top: calc\(-1/);
    const source = readFileSync(
      path.resolve(__dirname, "../../../src/components/table/RuneArea.tsx"),
      "utf8",
    );
    expect(source).toMatch(/const paying = \(mine\?\.picked \?\? null\) !== null;/);
    expect(source).toMatch(/const TWO_RUNE_TARGETS = 2 \* 44;/);
    expect(source).toMatch(/data-paying=\{paying \|\| undefined\}/);
    expect(source).toMatch(/data-paying-layout=\{payingLayout\}/);
    expect(source).toMatch(/data-recycle-label=""/);
    expect(source).toMatch(/styles\.recycleButton/);
  });
});
