/** #1362: placar e turno refeitos com `replay`, só as jogadas novas a cada leitura. */
import { describe, expect, it, vi } from "vitest";
import * as engine from "@/lib/sim/engine";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import { createLiveTableReader } from "@/server/admin/live-tables";
import { playedRow } from "./live-tables-fixture";

describe("live table reader", () => {
  it("answers without the score first and rebuilds it afterwards", async () => {
    const { row } = playedRow(7, 40);
    const reader = createLiveTableReader();
    const [first] = reader.read([row]);
    expect(first!.progress).toBe("pending");
    expect(first!.players.p2.nick).toBe("Alice");
    await reader.warm([row]);
    expect(reader.read([row])[0]!.progress).toMatchObject({ score: { p1: 0 } });
  });

  it("replays the log into score and turn, then applies only the new moves", async () => {
    const { row, result } = playedRow(7, 400);
    expect(row.intents.length).toBeGreaterThan(40);
    const reader = createLiveTableReader();
    const half = Math.floor(row.intents.length / 2);
    await reader.warm([{ ...row, intents: row.intents.slice(0, half) }]);

    const replay = vi.spyOn(engine, "replay");
    const [table] = reader.read([row]);

    expect(replay).not.toHaveBeenCalled();
    expect(table!.progress).toEqual({
      score: { p1: result.state.players.p1.points, p2: result.state.players.p2.points },
      turn: playerTurnNumber(result.state.turn),
    });
    expect(table!.players.p1).toEqual({ nick: "Kuroz7", legend: null });
    expect(JSON.stringify(table)).not.toMatch(/personaId|tokenHash/);
    replay.mockRestore();
  });

  it("reads Setup before the first turn", async () => {
    const { row } = playedRow(7, 1);
    const reader = createLiveTableReader();
    await reader.warm([row]);
    const [table] = reader.read([row]);
    expect(table!.progress).toEqual({ score: { p1: 0, p2: 0 }, turn: null });
  });

  it("keeps the row without a score when the match cannot be rebuilt", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { row } = playedRow(7, 20);
    const broken = {
      ...row,
      matchId: "broken",
      intents: [{ type: "endTurn", seat: "p1" }] as never,
    };
    const reader = createLiveTableReader();
    await reader.warm([broken, row]);
    const tables = reader.read([broken, row]);
    expect(tables[0]!.progress).toBeNull();
    expect(tables[1]!.progress).not.toBeNull();
    reader.read([broken, row]);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
