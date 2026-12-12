import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

describe("engine does not import the scripts layer", () => {
  it("flags an engine file importing @/lib/sim/scripts (alias or relative)", async () => {
    const eslint = new ESLint();
    const code = [
      'import { buildScriptMap } from "@/lib/sim/scripts";',
      'import { stepSchema } from "../scripts/schema";',
      "export const used = [buildScriptMap, stepSchema];",
      "",
    ].join("\n");
    const [result] = await eslint.lintText(code, { filePath: "src/lib/sim/engine/probe.ts" });
    const restricted = result?.messages.filter((m) => m.ruleId === "no-restricted-imports");
    expect(restricted).toHaveLength(2);
  }, 60_000);

  it("allows the engine's own imports", async () => {
    const eslint = new ESLint();
    const code = 'import { opponentOf } from "../types";\nexport const used = opponentOf;\n';
    const [result] = await eslint.lintText(code, { filePath: "src/lib/sim/engine/dsl/probe.ts" });
    expect(result?.messages.filter((m) => m.ruleId === "no-restricted-imports")).toEqual([]);
  }, 60_000);
});
