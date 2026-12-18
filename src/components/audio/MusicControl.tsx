"use client";

import { Music2, Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_MUSIC_VOLUME,
  MUSIC_ENABLED,
  readMusicEnabled,
  readMusicVolume,
  subscribeMusic,
  writeMusicEnabled,
  writeMusicVolume,
} from "./music-store";
import styles from "./music.module.css";

export type MusicControlVariant = "menu" | "panel" | "drawer";

export function MusicControl({ variant = "panel" }: { readonly variant?: MusicControlVariant }) {
  if (!MUSIC_ENABLED) return null;
  return <MusicControlActive variant={variant} />;
}

function MusicControlActive({ variant = "panel" }: { readonly variant?: MusicControlVariant }) {
  const labelId = useId();
  const enabled = useSyncExternalStore(subscribeMusic, readMusicEnabled, () => true);
  const volume = useSyncExternalStore(subscribeMusic, readMusicVolume, () => DEFAULT_MUSIC_VOLUME);
  const percent = Math.round(volume * 100);

  return (
    <section
      className={`${styles.control} ${styles[variant]}`}
      data-testid="music-control"
      data-variant={variant}
      aria-labelledby={labelId}
    >
      <div className={styles.row}>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Background music"
          data-testid="music-toggle"
          className={styles.toggle}
          onClick={() => writeMusicEnabled(!enabled)}
        >
          {enabled ? (
            <Volume2 aria-hidden="true" size={16} strokeWidth={1.9} />
          ) : (
            <VolumeX aria-hidden="true" size={16} strokeWidth={1.9} />
          )}
          <span className={styles.state}>{enabled ? "On" : "Off"}</span>
        </button>
        <input
          id={labelId}
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent}
          aria-label="Music volume"
          data-testid="music-volume"
          className={styles.slider}
          onChange={(event) => writeMusicVolume(Number(event.target.value) / 100)}
        />
        <output className={styles.percent} htmlFor={labelId} aria-hidden="true">
          {percent}%
        </output>
      </div>
    </section>
  );
}

export function MusicPopover() {
  if (!MUSIC_ENABLED) return null;
  return <MusicPopoverActive />;
}

function MusicPopoverActive() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className={styles.popoverWrap} data-testid="music-menu">
      <button
        type="button"
        className={styles.menuButton}
        aria-label="Music"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="music-menu-toggle"
        onClick={() => setOpen((value) => !value)}
      >
        <Music2 aria-hidden="true" size={19} strokeWidth={1.8} />
      </button>
      {open ? (
        <div className={styles.popover} role="dialog" aria-label="Music settings">
          <MusicControl variant="menu" />
        </div>
      ) : null}
    </div>
  );
}
