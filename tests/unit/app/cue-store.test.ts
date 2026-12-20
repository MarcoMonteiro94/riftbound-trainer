// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  CUE_CHANGE_EVENT,
  CUE_STORAGE_ENABLED,
  CUE_STORAGE_HAPTICS,
  CUE_STORAGE_VOLUME,
  DEFAULT_CUE_VOLUME,
  normalizeCueVolume,
  parseCueEnabled,
  parseCueHaptics,
  readCueEnabled,
  readCueHaptics,
  readCuePrefs,
  readCueVolume,
  subscribeCuePrefs,
  writeCueEnabled,
  writeCueHaptics,
  writeCueVolume,
} from "@/components/audio/cue-store";
import {
  MUSIC_STORAGE_ENABLED,
  MUSIC_STORAGE_VOLUME,
  readMusicEnabled,
  readMusicVolume,
  writeMusicEnabled,
  writeMusicVolume,
} from "@/components/audio/music-store";

beforeEach(() => {
  window.localStorage.clear();
});

describe("cue preferences store (#988)", () => {
  it("defaults to cues on at 0.4 volume and haptics off (opt-in)", () => {
    expect(DEFAULT_CUE_VOLUME).toBe(0.4);
    expect(readCueEnabled()).toBe(true);
    expect(readCueVolume()).toBe(DEFAULT_CUE_VOLUME);
    expect(readCueHaptics()).toBe(false);
    expect(readCuePrefs()).toEqual({ enabled: true, volume: 0.4, haptics: false });
  });

  it("parses the stored toggle and haptics strictly", () => {
    expect(parseCueEnabled(null)).toBe(true);
    expect(parseCueEnabled("true")).toBe(true);
    for (const off of ["false", "off", "0"]) expect(parseCueEnabled(off)).toBe(false);
    expect(parseCueHaptics(null)).toBe(false);
    expect(parseCueHaptics("false")).toBe(false);
    expect(parseCueHaptics("true")).toBe(true);
  });

  it("clamps and rounds the volume to two decimals, falling back on invalid values", () => {
    expect(normalizeCueVolume("0.6")).toBe(0.6);
    expect(normalizeCueVolume("0.456")).toBe(0.46);
    expect(normalizeCueVolume("2")).toBe(1);
    expect(normalizeCueVolume("-1")).toBe(0);
    expect(normalizeCueVolume("loud")).toBe(DEFAULT_CUE_VOLUME);
    expect(normalizeCueVolume("")).toBe(DEFAULT_CUE_VOLUME);
    expect(normalizeCueVolume(null)).toBe(DEFAULT_CUE_VOLUME);
    expect(normalizeCueVolume(Number.NaN)).toBe(DEFAULT_CUE_VOLUME);
  });

  it("persists each preference under its own key and notifies subscribers", () => {
    let calls = 0;
    const listener = () => {
      calls += 1;
    };
    window.addEventListener(CUE_CHANGE_EVENT, listener);
    writeCueEnabled(false);
    writeCueVolume(0.7);
    writeCueHaptics(true);
    window.removeEventListener(CUE_CHANGE_EVENT, listener);
    expect(window.localStorage.getItem(CUE_STORAGE_ENABLED)).toBe("false");
    expect(window.localStorage.getItem(CUE_STORAGE_VOLUME)).toBe("0.7");
    expect(window.localStorage.getItem(CUE_STORAGE_HAPTICS)).toBe("true");
    expect(readCuePrefs()).toEqual({ enabled: false, volume: 0.7, haptics: true });
    expect(calls).toBe(3);
  });

  it("keeps its keys independent from background music in both directions", () => {
    writeCueEnabled(false);
    writeCueVolume(0.2);
    writeCueHaptics(true);
    expect(window.localStorage.getItem(MUSIC_STORAGE_ENABLED)).toBeNull();
    expect(window.localStorage.getItem(MUSIC_STORAGE_VOLUME)).toBeNull();
    expect(readMusicEnabled()).toBe(true);
    expect(readMusicVolume()).not.toBe(0.2);

    writeMusicEnabled(false);
    writeMusicVolume(0.9);
    expect(window.localStorage.getItem(CUE_STORAGE_ENABLED)).toBe("false");
    expect(window.localStorage.getItem(CUE_STORAGE_VOLUME)).toBe("0.2");
    expect(readCuePrefs()).toEqual({ enabled: false, volume: 0.2, haptics: true });
  });

  it("notifies cross-tab listeners only for cue keys", () => {
    let calls = 0;
    const off = subscribeCuePrefs(() => {
      calls += 1;
    });
    window.dispatchEvent(new StorageEvent("storage", { key: MUSIC_STORAGE_VOLUME }));
    expect(calls).toBe(0);
    window.dispatchEvent(new StorageEvent("storage", { key: CUE_STORAGE_VOLUME }));
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(calls).toBe(2);
    off();
    window.dispatchEvent(new StorageEvent("storage", { key: CUE_STORAGE_ENABLED }));
    expect(calls).toBe(2);
  });

  it("survives unavailable storage with silent defaults", () => {
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
    try {
      expect(readCuePrefs()).toEqual({ enabled: true, volume: 0.4, haptics: false });
      expect(() => writeCueEnabled(false)).not.toThrow();
      expect(() => writeCueVolume(0.6)).not.toThrow();
      expect(() => writeCueHaptics(true)).not.toThrow();
    } finally {
      Storage.prototype.getItem = getItem;
      Storage.prototype.setItem = setItem;
    }
  });
});
