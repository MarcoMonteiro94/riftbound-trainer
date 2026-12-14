/**
 * Benchmark do `legalIntents` (#126): `pnpm bench:legal`.
 *
 * Estados fixos (início do turno, Main com mão cheia, Showdown, decisão
 * pendente) de partidas scriptadas de seed fixo (`rolloutStates`). Cada estado
 * roda o caminho normal e o rápido (`trusted`) e compara com o baseline
 * registrado antes do #126 (`legal-intents.baseline.json`, médias em ms do
 * `legalIntents` normal daquela época). Os números dependem da máquina: o
 * ganho que vale é a razão entre o baseline e o caminho rápido medidos na
 * mesma máquina (meça o commit anterior com este mesmo arquivo para refazer o
 * baseline). O NODE_ENV é "test", então o `assertConservation` por candidato
 * do caminho normal está ligado, como em dev.
 */

import { describe, test } from "vitest";
import { applyIntent, legalIntents } from "@/lib/sim/engine";
import baseline from "./legal-intents.baseline.json";
import { rolloutStates } from "../unit/engine/fixtures/rollout";

const { defs, states } = rolloutStates();

describe("legalIntents", () => {
  for (const { name, state, seat } of states) {
    test(name, async ({ bench }) => {
      const result = await bench.compare(
        bench("normal", () => {
          legalIntents(state, seat, defs);
        }),
        bench("trusted", () => {
          legalIntents(state, seat, defs, undefined, { trusted: true });
        }),
      );
      const normal = result.get("normal").latency.mean;
      const trusted = result.get("trusted").latency.mean;
      const before = baseline.legalIntentsMs[name as keyof typeof baseline.legalIntentsMs];
      console.log(
        `legalIntents "${name}": baseline ${before} ms, normal ${normal.toFixed(1)} ms, ` +
          `trusted ${trusted.toFixed(1)} ms, gain over baseline ${(before / trusted).toFixed(1)}x`,
      );
    });
  }
});

describe("applyIntent", () => {
  test("the first legal intent that is not concede, in the full-hand Main", async ({ bench }) => {
    const { state, seat } = states.find((entry) => entry.name === "main, full hand")!;
    const intent = legalIntents(state, seat, defs).find((it) => it.type !== "concede")!;
    const result = await bench.compare(
      bench("normal", () => {
        applyIntent(state, intent, defs);
      }),
      bench("trusted", () => {
        applyIntent(state, intent, defs, undefined, { trusted: true });
      }),
    );
    const normal = result.get("normal").latency.mean;
    const trusted = result.get("trusted").latency.mean;
    const before = baseline.applyIntentMs;
    console.log(
      `applyIntent: baseline ${before} ms, normal ${normal.toFixed(2)} ms, ` +
        `trusted ${trusted.toFixed(2)} ms, gain over baseline ${(before / trusted).toFixed(1)}x`,
    );
  });
});
