/**
 * Layer 2 — declarative card scripts. Each card's behaviour is data in a small
 * DSL (the AST in `@/lib/sim/engine/dsl`) validated with Zod and interpreted
 * by the engine. Same purity rules as the engine.
 *
 * `buildScriptMap` runs every module through `scriptMapSchema` (structure +
 * `validateScript`), so a malformed script fails at import time and in the
 * unit tests, never mid-match.
 */

import { z } from "zod";

import { cardScriptSchema, type CardScript } from "./schema";
import { validateScript } from "./validate";

export * from "./schema";
export * from "./validate";

export type ScriptMap = Readonly<Record<string, CardScript>>;

/** Scripts keyed by card name; each one also passes `validateScript`. */
export const scriptMapSchema = z.record(z.string(), cardScriptSchema).superRefine((map, ctx) => {
  for (const [key, script] of Object.entries(map)) {
    if (key !== script.name) {
      ctx.addIssue({
        code: "custom",
        path: [key, "name"],
        message: `key "${key}" does not match script name "${script.name}"`,
      });
    }
    for (const issue of validateScript(script)) {
      ctx.addIssue({
        code: "custom",
        path: [key, ...issue.path.split(".")],
        message: issue.message,
      });
    }
  }
});

/**
 * Parses script modules into a `ScriptMap` keyed by card name. Throws on
 * duplicate names and on every structural or semantic issue, listing them all
 * with their path.
 */
export function buildScriptMap(modules: readonly unknown[]): ScriptMap {
  const entries: Record<string, unknown> = {};
  const lines: string[] = [];
  modules.forEach((candidate, i) => {
    const name =
      typeof candidate === "object" && candidate !== null && "name" in candidate
        ? candidate.name
        : undefined;
    if (typeof name !== "string") {
      lines.push(`module #${i}: missing card name`);
      return;
    }
    if (Object.hasOwn(entries, name)) lines.push(`duplicate card script: "${name}"`);
    entries[name] = candidate;
  });
  const parsed = scriptMapSchema.safeParse(entries);
  if (!parsed.success) {
    lines.push(...parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`));
  }
  if (lines.length > 0 || !parsed.success) {
    throw new Error(`Invalid card scripts:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
