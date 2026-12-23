/** #1440: tamanho e tempo dos passos guardados numa partida de 300 jogadas. */
import { describe, expect, it } from "vitest";
import { encodeFrozenReplay, decodeFrozenReplay } from "@/lib/db/frozen-replay-codec";
import { playMatch, randomBot, type Bot } from "@/lib/sim/ai";
import { createMatchReplay, deckListsFromConfig } from "@/lib/sim/replay";
import { freezeReplay } from "@/lib/sim/replay/freeze";
import { pack, replayForReader } from "@/lib/sim/replay/frozen";
import { randomMatch } from "../engine/fixtures/random-match";

/** Não move unidades: sem pontos, a partida vai longe. */
const turtleBot: Bot = {
  name: "turtle",
  choose(input) {
    const legal = input.legal.filter((intent) => intent.type !== "standardMove");
    return randomBot.choose({ ...input, legal });
  },
};

describe("stored replay steps of a long match (#1440)", () => {
  it("stays small, and quick to build and to read", async () => {
    const { config, defs } = randomMatch(["Annie - Dark Child", "Garen - Might of Demacia"], 2);
    const match = playMatch(
      config,
      defs,
      { p1: turtleBot, p2: turtleBot },
      { maxSteps: 300, botSeed: 2 },
    );
    expect(match.log).toHaveLength(300);
    const replay = await createMatchReplay({
      config,
      defs,
      players: { p1: "Marco", p2: "Rival" },
      deckLists: deckListsFromConfig(config, defs),
      intents: match.log,
      engineVersion: "test",
    });

    const buildStart = performance.now();
    const frozen = (await freezeReplay(replay, defs))!;
    const bytes = await encodeFrozenReplay(frozen);
    const buildMs = performance.now() - buildStart;
    const readStart = performance.now();
    const reader = pack(replayForReader(await decodeFrozenReplay(bytes), "p1", false));
    const readMs = performance.now() - readStart;
    const responseBytes = Buffer.byteLength(JSON.stringify(reader));
    console.info(
      `[#1440] 300 plays: stored ${bytes.length} B, response ${responseBytes} B, ` +
        `build ${buildMs.toFixed(0)} ms, read ${readMs.toFixed(0)} ms`,
    );

    expect(frozen.steps).toHaveLength(301);
    expect(bytes.length).toBeLessThan(150_000);
    // Limite do corpo de uma função na Vercel: 4,5 MB, somado ao replay.
    expect(responseBytes).toBeLessThan(3_000_000);
    // Folgados: o CI divide a máquina; os números reais vão no log.
    expect(buildMs).toBeLessThan(30_000);
    expect(readMs).toBeLessThan(5_000);
  }, 90_000);
});
