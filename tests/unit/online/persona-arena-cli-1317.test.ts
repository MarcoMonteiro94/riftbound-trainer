import { describe, expect, it } from "vitest";
import { PERSONAS, type PersonaPlayer } from "@/server/online/personas";
import { runPersonaFastBatch } from "@/server/online/personas/fast";
import {
  parsePersonaArenaArgs,
  resolvePersonaArenaBaseNow,
  resolvePersonaArenaDatabaseUrl,
} from "../../../tools/persona-arena";

const SUPABASE_URL = "postgresql://postgres:secret@db.project.supabase.co:5432/postgres";
const LOCALHOST_URL = "postgresql://postgres:postgres@localhost:5432/postgres";

const concedePlayer: PersonaPlayer = {
  name: "test-concede",
  choose(input) {
    return (
      input.legal.find((intent) => intent.type === "concede") ?? {
        type: "concede",
        seat: input.seat,
      }
    );
  },
};

describe("persona arena CLI guards (#1317)", () => {
  it("requires --allow-production for non-local postgres targets before connecting", () => {
    const refused = parsePersonaArenaArgs(["--store=postgres", `--database-url=${SUPABASE_URL}`]);
    expect(() => resolvePersonaArenaDatabaseUrl(refused)).toThrow(/allow-production/);

    const allowed = parsePersonaArenaArgs([
      "--store=postgres",
      "--allow-production",
      `--database-url=${SUPABASE_URL}`,
    ]);
    expect(allowed.allowProduction).toBe(true);
    expect(resolvePersonaArenaDatabaseUrl(allowed)).toBe(SUPABASE_URL);

    expect(
      resolvePersonaArenaDatabaseUrl({
        store: "postgres",
        databaseUrl: LOCALHOST_URL,
        allowProduction: false,
      }),
    ).toBe(LOCALHOST_URL);
    expect(
      resolvePersonaArenaDatabaseUrl({
        store: "memory",
        databaseUrl: SUPABASE_URL,
        allowProduction: false,
      }),
    ).toBeUndefined();
  });

  it("clamps the implicit base time and keeps explicit --now unchanged", () => {
    const nowMs = Date.UTC(2026, 11, 22, 12, 0, 0);
    expect(resolvePersonaArenaBaseNow("1700000000000", 0, 4, nowMs)).toBe(1_700_000_000_000);
    expect(resolvePersonaArenaBaseNow("1700000000000", 9, 4, nowMs)).toBe(1_700_000_000_000);
    expect(resolvePersonaArenaBaseNow(undefined, 0, 4, nowMs)).toBe(nowMs - 4_000);
    expect(resolvePersonaArenaBaseNow(undefined, 7, 4, nowMs)).toBe(nowMs - 11_000);
    expect(() => resolvePersonaArenaBaseNow("not-a-date", 0, 4, nowMs)).toThrow(/Invalid --now/);
  });

  it("records no match finishing after the current time with an implicit base", async () => {
    const nowMs = Date.UTC(2026, 11, 22, 12, 0, 0);
    const startIndex = 3;
    const games = 2;
    const baseNow = resolvePersonaArenaBaseNow(undefined, startIndex, games, nowMs);
    const result = await runPersonaFastBatch({
      personas: PERSONAS.slice(0, 2),
      games,
      startIndex,
      seed: 17,
      mode: "casual",
      now: baseNow,
      player: concedePlayer,
    });
    expect(result.finished).toBe(games);
    for (const record of result.records) {
      expect(record.history).not.toBeNull();
      expect(record.history!.finishedAt).toBeLessThanOrEqual(nowMs);
    }
  });
});
