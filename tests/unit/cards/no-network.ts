import { afterAll, beforeAll, vi } from "vitest";

/** Fails any test that tries to reach the network: the catalog tests read recorded data only. */
export function forbidNetwork(): void {
  beforeAll(() => {
    vi.stubGlobal("fetch", () => {
      throw new Error("network access is not allowed in tests: use the recorded fixture");
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });
}
