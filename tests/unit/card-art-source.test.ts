import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

const catalog = JSON.parse(readFileSync("src/lib/sim/cards/data/catalog.json", "utf8")) as {
  imageUrl?: string | null;
}[];

describe("card art source (#596)", () => {
  it("every catalog card points at the RiftHunt large render, the single source", () => {
    const bad = catalog.filter(
      (c) =>
        !c.imageUrl || !/^https:\/\/images\.rifthunt\.com\/cards\/large\/front\//.test(c.imageUrl),
    );
    expect(bad).toEqual([]);
  });

  it("the image optimizer keeps q90 and has a step for the full 744px art", () => {
    const images = nextConfig.images;
    expect(images?.qualities).toEqual([90]);
    expect(images?.deviceSizes).toContain(744);
    expect(images?.remotePatterns).toEqual([
      expect.objectContaining({ hostname: "images.rifthunt.com" }),
    ]);
  });
});
