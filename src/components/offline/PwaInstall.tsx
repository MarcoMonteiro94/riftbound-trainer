"use client";

/**
 * Install state of the PWA (#997): listens to `beforeinstallprompt` and
 * offers the native install prompt when the browser allows it. When the app is
 * already running standalone, says so; otherwise renders nothing.
 */

import { useEffect, useState } from "react";
import styles from "./offline.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const navigatorStandalone = (window.navigator as Navigator & { standalone?: boolean })
      .standalone;
    return window.matchMedia("(display-mode: standalone)").matches || navigatorStandalone === true;
  } catch {
    return false;
  }
}

export function PwaInstall() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setInstalled(isStandalone());
    });
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPrompt(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return (
      <p className={styles.packNote} role="status" data-testid="pwa-installed-state">
        Installed as an app.
      </p>
    );
  }

  if (prompt === null) return null;

  const install = async () => {
    const current = prompt;
    setPrompt(null);
    try {
      await current.prompt();
      const choice = await current.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      // The browser dismissed the prompt; the app stays usable in the tab.
    }
  };

  return (
    <button
      type="button"
      className="btn btn-secondary"
      data-testid="pwa-install-button"
      onClick={() => void install()}
    >
      Install app
    </button>
  );
}
