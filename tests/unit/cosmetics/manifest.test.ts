import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CARDBACKS,
  CARDBACK_IDS,
  DEFAULT_CARDBACK_ID,
  DEFAULT_PLAYMAT_ID,
  DEFAULT_SEAT_COSMETICS,
  PLAYMATS,
  PLAYMAT_IDS,
  cardbackAssetUrl,
  cardbackOption,
  isCardbackId,
  isPlaymatId,
  normalizeSeatCosmetics,
  playmatAssetUrl,
  playmatOption,
} from "@/lib/cosmetics";

describe("cosmetics manifest (#1019)", () => {
  it("has 7 playmats and 7 card backs with Archive Gold defaults", () => {
    expect(PLAYMAT_IDS).toHaveLength(7);
    expect(CARDBACK_IDS).toHaveLength(7);
    expect(new Set(PLAYMAT_IDS).size).toBe(7);
    expect(new Set(CARDBACK_IDS).size).toBe(7);
    expect(DEFAULT_PLAYMAT_ID).toBe("playmat-archive-gold");
    expect(DEFAULT_CARDBACK_ID).toBe("cardback-archive-gold");
    expect(PLAYMATS[0]?.isDefault).toBe(true);
    expect(CARDBACKS[0]?.isDefault).toBe(true);
    expect(playmatOption("playmat-fury").name).toBe("Fury Ember");
    expect(cardbackOption("cardback-chaos").name).toBe("Chaos Prism");
    expect(DEFAULT_SEAT_COSMETICS).toEqual({
      playmat: "playmat-archive-gold",
      cardback: "cardback-archive-gold",
    });
  });

  it("ships the SVG assets in public/cosmetics and maps theme variants", () => {
    const root = process.cwd();
    for (const id of PLAYMAT_IDS) {
      expect(fs.existsSync(path.join(root, "public", playmatAssetUrl(id, "dark"))), id).toBe(true);
      expect(fs.existsSync(path.join(root, "public", playmatAssetUrl(id, "light"))), id).toBe(true);
    }
    for (const id of CARDBACK_IDS) {
      expect(fs.existsSync(path.join(root, "public", cardbackAssetUrl(id))), id).toBe(true);
    }
    expect(playmatAssetUrl("playmat-fury", "light")).toBe(
      "/cosmetics/playmats/playmat-fury-light.svg",
    );
  });

  it("validates ids and falls back to Archive Gold for unknown values", () => {
    expect(isPlaymatId("playmat-mind")).toBe(true);
    expect(isPlaymatId("/etc/passwd")).toBe(false);
    expect(isCardbackId("cardback-body")).toBe(true);
    expect(isCardbackId("https://evil.example/x.svg")).toBe(false);
    expect(normalizeSeatCosmetics({ playmat: "playmat-order", cardback: "cardback-fury" })).toEqual(
      { playmat: "playmat-order", cardback: "cardback-fury" },
    );
    expect(normalizeSeatCosmetics({ playmat: "https://evil.example/x.svg", cardback: 42 })).toEqual(
      DEFAULT_SEAT_COSMETICS,
    );
    expect(normalizeSeatCosmetics(null)).toEqual(DEFAULT_SEAT_COSMETICS);
  });
});
