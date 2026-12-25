/** `bestOf=3` no link do /practice (#1498): só o bot joga melhor de 3. */
import { describe, expect, it } from "vitest";
import {
  isBotSeries,
  parsePracticeParams,
  practiceHref,
  practiceSetupHref,
  type PracticeSetup,
} from "@/app/practice/practice-params";
import { practiceMatchKey } from "@/app/practice/practice-persistence";

const parse = (query: string) => parsePracticeParams(new URLSearchParams(query)) as PracticeSetup;

describe("bestOf=3", () => {
  it("opens a best of 3 against the bot, and survives the link round trip", () => {
    const setup = parse("seed=4&bestOf=3");
    expect(isBotSeries(setup)).toBe(true);
    expect(practiceSetupHref(setup)).toBe("/practice?seed=4&bestOf=3");
    expect(practiceHref(4, undefined, "bot", "normal", undefined, undefined, 3)).toBe(
      "/practice?seed=4&bestOf=3",
    );
  });

  it("is another match than the single game of the same link", () => {
    expect(practiceMatchKey(parse("seed=4&bestOf=3"))).not.toBe(practiceMatchKey(parse("seed=4")));
  });

  it("is one game for an old link, hot-seat, a scenario and any other value", () => {
    for (const query of [
      "seed=4",
      "seed=4&bestOf=1",
      "seed=4&bestOf=5",
      "seed=4&vs=hotseat&bestOf=3",
      "scenario=combat&bestOf=3",
    ]) {
      const setup = parsePracticeParams(new URLSearchParams(query));
      expect(
        setup.kind === "seed" || setup.kind === "scenario" ? isBotSeries(setup) : false,
        query,
      ).toBe(false);
    }
  });
});
