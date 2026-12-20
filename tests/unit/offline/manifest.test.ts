import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file));

describe("PWA manifest and metadata (#997)", () => {
  const data = manifest();

  it("declares an installable standalone app with the design tokens' colors", () => {
    const tokens = read("src/app/tokens.css").toString();
    const darkBg = /--color-bg:\s*(#[0-9a-f]+)/.exec(tokens)?.[1];
    expect(data.name).toBe("Riftbound Trainer");
    expect(data.short_name).toBeTruthy();
    expect(data.display).toBe("standalone");
    expect(data.start_url).toBe("/play");
    expect(data.scope).toBe("/");
    expect(data.theme_color).toBe(darkBg);
    expect(data.background_color).toBe(darkBg);
    expect(data.description?.length ?? 0).toBeGreaterThan(20);
  });

  it("ships 192 and 512 icons plus a maskable icon that are real PNG files", () => {
    const icons = data.icons ?? [];
    const byPurpose = (purpose: string) =>
      icons.filter((icon) =>
        String(icon.purpose ?? "any")
          .split(" ")
          .includes(purpose),
      );
    const any = byPurpose("any");
    expect(any.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    const maskable = byPurpose("maskable");
    expect(maskable).toHaveLength(1);
    expect(maskable[0]?.sizes).toBe("512x512");
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      const file = path.join(ROOT, "public", String(icon.src));
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      const width = bytes.readUInt32BE(16);
      const height = bytes.readUInt32BE(20);
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
  });

  it("wires manifest, theme-color and apple-touch-icon in the layout", () => {
    const layout = read("src/app/layout.tsx").toString();
    expect(layout).toContain('manifest: "/manifest.webmanifest"');
    expect(layout).toContain("appleWebApp");
    expect(layout).toContain("/icons/apple-touch-icon.png");
    expect(layout).toContain("export const viewport");
    expect(layout).toContain("themeColor");
    expect(existsSync(path.join(ROOT, "public/icons/apple-touch-icon.png"))).toBe(true);
  });

  it("registers the service worker only in production", () => {
    const provider = read("src/components/offline/OfflineProvider.tsx").toString();
    expect(provider).toContain('process.env.NODE_ENV !== "production"');
    expect(provider).toContain("navigator.serviceWorker");
    expect(provider).toContain('register("/sw.js"');
  });
});
