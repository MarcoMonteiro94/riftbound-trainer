// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MUSIC_VOLUME,
  MUSIC_CHANGE_EVENT,
  MUSIC_ENABLED,
  MUSIC_STORAGE_ENABLED,
  MUSIC_STORAGE_VOLUME,
  normalizeMusicVolume,
  parseMusicEnabled,
  readMusicEnabled,
  readMusicVolume,
  writeMusicEnabled,
  writeMusicVolume,
} from "@/components/audio/music-store";

beforeEach(() => {
  window.localStorage.clear();
});

describe("music preferences", () => {
  it("keeps the feature flag off until a new track is chosen (#848)", () => {
    expect(MUSIC_ENABLED).toBe(false);
  });

  it("defaults to music on at a low volume", () => {
    expect(DEFAULT_MUSIC_VOLUME).toBeLessThanOrEqual(0.3);
    expect(readMusicEnabled()).toBe(true);
    expect(readMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
  });

  it("clamps and validates the stored volume", () => {
    expect(normalizeMusicVolume("0.6")).toBe(0.6);
    expect(normalizeMusicVolume("2")).toBe(1);
    expect(normalizeMusicVolume("-1")).toBe(0);
    expect(normalizeMusicVolume("loud")).toBe(DEFAULT_MUSIC_VOLUME);
    expect(normalizeMusicVolume(null)).toBe(DEFAULT_MUSIC_VOLUME);
  });

  it("keeps music on unless explicitly disabled", () => {
    expect(parseMusicEnabled(null)).toBe(true);
    expect(parseMusicEnabled("true")).toBe(true);
    expect(parseMusicEnabled("false")).toBe(false);
    expect(parseMusicEnabled("off")).toBe(false);
    expect(parseMusicEnabled("0")).toBe(false);
  });

  it("persists the toggle and volume and notifies listeners", () => {
    let calls = 0;
    const listener = () => {
      calls += 1;
    };
    window.addEventListener(MUSIC_CHANGE_EVENT, listener);
    writeMusicEnabled(false);
    writeMusicVolume(0.5);
    window.removeEventListener(MUSIC_CHANGE_EVENT, listener);
    expect(window.localStorage.getItem(MUSIC_STORAGE_ENABLED)).toBe("false");
    expect(window.localStorage.getItem(MUSIC_STORAGE_VOLUME)).toBe("0.5");
    expect(readMusicEnabled()).toBe(false);
    expect(readMusicVolume()).toBe(0.5);
    expect(calls).toBe(2);
  });

  it("survives unavailable storage", () => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    expect(readMusicEnabled()).toBe(true);
    expect(readMusicVolume()).toBe(DEFAULT_MUSIC_VOLUME);
    Storage.prototype.getItem = original;
  });
});
