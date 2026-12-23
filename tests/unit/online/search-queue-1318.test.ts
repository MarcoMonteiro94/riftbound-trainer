/**
 * #1318: a busca das personas roda em fatias, uma por vez no processo.
 */
import { describe, expect, it } from "vitest";
import { SearchQueue } from "@/server/online/search-queue";

function harness(sliceMs = 8) {
  let time = 0;
  const events: string[] = [];
  const queue = new SearchQueue({
    sliceMs,
    now: () => time,
    yieldToLoop: () => {
      events.push("yield");
      return Promise.resolve();
    },
  });
  /** `steps` passos de `stepMs` cada. */
  function* work(name: string, steps: number, stepMs: number): Generator<void, string, void> {
    for (let step = 0; step < steps; step += 1) {
      time += stepMs;
      events.push(`${name}${step}`);
      yield;
    }
    return name;
  }
  return { queue, events, work };
}

describe("#1318 fila de busca", () => {
  it("devolve o controle ao loop a cada fatia", async () => {
    const { queue, events, work } = harness();
    const result = await queue.run(() => work("a", 10, 3));
    expect(result).toMatchObject({ value: "a", busyMs: 30, maxSliceMs: 9, slices: 4 });
    expect(events.slice(0, 5)).toEqual(["yield", "a0", "a1", "a2", "yield"]);
    expect(events.filter((event) => event === "yield")).toHaveLength(4);
  });

  it("roda uma busca por vez, na ordem em que chegaram", async () => {
    const { queue, events, work } = harness();
    const [a, b] = await Promise.all([
      queue.run(() => work("a", 6, 3)),
      queue.run(() => work("b", 3, 3)),
    ]);
    expect([a?.value, b?.value]).toEqual(["a", "b"]);
    const steps = events.filter((event) => event !== "yield");
    expect(steps.indexOf("b0")).toBeGreaterThan(steps.indexOf("a5"));
  });

  it("larga a busca cancelada antes de começar ou entre fatias", async () => {
    const { queue, events, work } = harness();
    expect(
      await queue.run(
        () => work("never", 3, 3),
        () => true,
      ),
    ).toBeNull();
    expect(events.filter((event) => event !== "yield")).toEqual([]);
    let slices = 0;
    const cancelled = await queue.run(
      () => work("cut", 30, 3),
      () => (slices += 1) > 2,
    );
    expect(cancelled).toBeNull();
    expect(events.filter((event) => event.startsWith("cut")).length).toBeLessThan(30);
  });

  it("segue depois de uma busca que falha", async () => {
    const { queue, work } = harness();
    const failing = queue.run<string>(() => {
      throw new Error("boom");
    });
    const next = queue.run(() => work("b", 1, 1));
    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toMatchObject({ value: "b" });
  });
});
