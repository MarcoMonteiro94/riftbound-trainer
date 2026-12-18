import { describe, expect, it } from "vitest";
import { playerChoiceLabel } from "@/lib/sim/client";

// Cast through the optional third argument so this test still type-checks on main's 2-arg
// signature (the red-first job builds main's src with this PR's tests).
type Label = (
  option: string,
  viewer: Parameters<typeof playerChoiceLabel>[1],
  opponent?: "Opponent" | "Bot",
) => string;
const label = playerChoiceLabel as unknown as Label;

describe("#836: playerChoiceLabel names the other seat Bot against the bot", () => {
  it("keeps You for the deciding seat and Opponent by default", () => {
    expect(label("p1", "p1")).toBe("You");
    expect(label("p2", "p1")).toBe("Opponent");
    expect(label("p2", "p2")).toBe("You");
    expect(label("p1", "p2")).toBe("Opponent");
  });

  it("uses Bot when the opponent is the bot", () => {
    expect(label("p1", "p1", "Bot")).toBe("You");
    expect(label("p2", "p1", "Bot")).toBe("Bot");
    expect(label("p1", "p2", "Bot")).toBe("Bot");
    expect(label("p2", "p2", "Bot")).toBe("You");
  });
});
