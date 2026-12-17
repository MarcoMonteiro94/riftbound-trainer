import { describe, expect, it } from "vitest";
import { findTokenPrint } from "@/lib/sim/cards";

// #642: a Recruit at the Base showed a dark placeholder; tokens show their print.
describe("findTokenPrint", () => {
  it("finds the front face of a double-faced token print", () => {
    const recruit = findTokenPrint("Recruit");
    expect(recruit?.name).toBe("Recruit // Buff");
    expect(recruit?.imageUrl).toMatch(/^https:\/\//);
    expect(findTokenPrint("Sprite")?.name).toBe("Sprite // Buff");
  });

  it("prefers the single-faced print", () => {
    expect(findTokenPrint("Mech")?.name).toBe("Mech");
    expect(findTokenPrint("Bird")?.name).toBe("Bird");
  });

  it("finds nothing for a token with no print or a non-token name", () => {
    expect(findTokenPrint("Tentacle")).toBeUndefined();
    expect(findTokenPrint("Noxus Hopeful")).toBeUndefined();
    expect(findTokenPrint("Buff")?.supertype).toBe("token");
  });
});
