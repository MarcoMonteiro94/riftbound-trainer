"use client";

/**
 * Background music (#783): one looping track for the whole app. The audio file
 * is only loaded and played after the first user gesture (autoplay policy) and
 * only when the saved preference is on. Volume and toggle live in localStorage.
 */

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  DEFAULT_MUSIC_VOLUME,
  MUSIC_ENABLED,
  MUSIC_TRACK_URL,
  readMusicEnabled,
  readMusicVolume,
  subscribeMusic,
} from "./music-store";

const ACTIVATION_EVENTS = ["pointerdown", "mousedown", "touchstart", "keydown"] as const;

export function MusicProvider({ children }: { readonly children: ReactNode }) {
  if (!MUSIC_ENABLED) return <>{children}</>;
  return <MusicProviderActive>{children}</MusicProviderActive>;
}

function MusicProviderActive({ children }: { readonly children: ReactNode }) {
  const enabled = useSyncExternalStore(subscribeMusic, readMusicEnabled, () => true);
  const volume = useSyncExternalStore(subscribeMusic, readMusicVolume, () => DEFAULT_MUSIC_VOLUME);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    const activate = () => setActivated(true);
    for (const event of ACTIVATION_EVENTS) {
      window.addEventListener(event, activate, { capture: true, passive: true });
    }
    return () => {
      for (const event of ACTIVATION_EVENTS) {
        window.removeEventListener(event, activate, { capture: true });
      }
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio === null || !activated) return;
    if (!enabled) {
      audio.pause();
      return;
    }
    if (!audio.hasAttribute("src")) audio.setAttribute("src", MUSIC_TRACK_URL);
    audio.loop = true;
    audio.volume = volume;
    if (audio.paused) {
      try {
        const result = audio.play();
        if (result !== undefined && typeof result.catch === "function") {
          result.catch(() => {
            // Autoplay can still be refused (e.g. a gesture-less restore); stay silent.
          });
        }
      } catch {
        // Ignore a refused play; the next interaction tries again.
      }
    }
  }, [activated, enabled, volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio === null || !activated) return;
    audio.volume = volume;
    if (!enabled) audio.pause();
  }, [activated, enabled, volume]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  return (
    <>
      {children}
      <audio ref={audioRef} preload="none" loop data-testid="music-audio" aria-hidden="true" />
    </>
  );
}
