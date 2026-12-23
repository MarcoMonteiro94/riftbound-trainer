"use client";

/**
 * The "Auto resolve" group of the match Setup (#1296): Off, On or Hold, with the
 * help of the choice. Real radios; saved on this device and applied at once.
 */

import { useSyncExternalStore } from "react";
import type { AutoResolveMode } from "@/lib/sim/client";
import { AUTO_RESOLVE_CHANGE_EVENT, storeAutoResolve, storedAutoResolve } from "./practice-params";
import styles from "./auto-resolve-control.module.css";

const OPTIONS: readonly {
  readonly mode: AutoResolveMode;
  readonly name: string;
  readonly help: string;
}[] = [
  { mode: "off", name: "Off", help: "You resolve everything yourself." },
  { mode: "on", name: "On", help: "Your own Chain resolves by itself." },
  {
    mode: "hold",
    name: "Hold",
    help: "Your own Chain resolves after 2 seconds. Press Hold to stop it.",
  },
];

function subscribe(onChange: () => void): () => void {
  window.addEventListener(AUTO_RESOLVE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(AUTO_RESOLVE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The saved choice (#1296), read after hydration. */
export function useAutoResolve(): readonly [AutoResolveMode, (mode: AutoResolveMode) => void] {
  const mode = useSyncExternalStore(subscribe, storedAutoResolve, () => "on" as const);
  return [mode, storeAutoResolve];
}

export function AutoResolveControl() {
  const [mode, setMode] = useAutoResolve();
  return (
    <section className={styles.section} data-testid="auto-resolve-control">
      <fieldset className={styles.fieldset}>
        <legend className={styles.title}>Auto resolve</legend>
        <div className={styles.options}>
          {OPTIONS.map((option) => (
            <label key={option.mode} className={styles.option}>
              <input
                type="radio"
                name="auto-resolve"
                value={option.mode}
                checked={mode === option.mode}
                onChange={() => setMode(option.mode)}
              />
              <span>{option.name}</span>
            </label>
          ))}
        </div>
        <p className={styles.help} aria-live="polite">
          {OPTIONS.find((option) => option.mode === mode)?.help}
        </p>
      </fieldset>
    </section>
  );
}
