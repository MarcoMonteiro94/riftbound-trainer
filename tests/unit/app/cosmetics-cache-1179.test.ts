import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

describe("/cosmetics cache headers (#1179)", () => {
  it("keeps immutable caching only on static playmat and cardback assets", async () => {
    const entries = await nextConfig.headers!();
    const immutable = entries
      .flatMap((entry) => entry.headers.map((header) => ({ ...header, source: entry.source })))
      .filter((header) => header.key.toLowerCase() === "cache-control")
      .filter((header) => header.value.includes("immutable"));

    expect(immutable.map((header) => header.source).sort()).toEqual([
      "/cosmetics/cardbacks/:path*",
      "/cosmetics/playmats/:path*",
    ]);
    expect(immutable.some((header) => header.source === "/cosmetics/:path*")).toBe(false);
  });

  it("marks the authenticated /cosmetics page and its RSC requests private and no-store", async () => {
    const entries = await nextConfig.headers!();
    const pageRules = entries.filter((entry) => entry.source === "/cosmetics");
    expect(pageRules).toHaveLength(1);
    const cacheControl = pageRules[0]!.headers.find(
      (header) => header.key.toLowerCase() === "cache-control",
    );
    expect(cacheControl?.value).toContain("private");
    expect(cacheControl?.value).toContain("no-store");
  });
});
