import { describe, expect, it } from "vitest";
import { supersample } from "@/components/cards/CardImage";

describe("supersample (#596)", () => {
  it("doubles px and vw widths and leaves media conditions alone", () => {
    expect(supersample("128px")).toBe("256px");
    expect(supersample("(max-width: 720px) 55vw, 280px")).toBe("(max-width: 720px) 110vw, 560px");
    expect(supersample("(min-width: 900px) 160px, 120px")).toBe("(min-width: 900px) 320px, 240px");
  });
});
