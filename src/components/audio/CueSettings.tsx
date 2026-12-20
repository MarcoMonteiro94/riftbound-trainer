"use client";

/**
 * Controles de som dos focus cues (#988): botão do header com ícone de
 * alto-falante, diálogo acessível (switch, volume, haptics opt-in, status de
 * autoplay, "Last cue" e Test por cue) e foco devolvido ao fechar/Escape.
 */

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { CUE_META } from "@/lib/sim/client/online/focus-cues";
import { formatCueTime, useCueController, type CueAudioStatus } from "./CueProvider";
import { writeCueEnabled, writeCueHaptics, writeCueVolume } from "./cue-store";
import styles from "./cue-settings.module.css";

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

function statusCopy(status: CueAudioStatus): string {
  switch (status) {
    case "off":
      return "Sound cues are off. Turn them on to preview cues.";
    case "ready":
      return "Audio ready. Cues play on focus changes.";
    case "locked":
    default:
      return "Audio locked — tap or press any key to unlock cues.";
  }
}

export interface CueSettingsButtonProps {
  readonly className?: string;
}

/** Botão 44px do header (alto-falante) que abre o diálogo de som. */
export function CueSettingsButton({ className }: CueSettingsButtonProps) {
  const controller = useCueController();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  if (controller === null) return null;
  const { prefs } = controller;
  const close = () => setOpen(false);
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`${styles.soundButton} ${className ?? ""}`}
        data-testid="cue-settings-toggle"
        aria-label={prefs.enabled ? "Sound cues on" : "Sound cues muted"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {prefs.enabled ? (
          <Volume2 aria-hidden="true" size={17} strokeWidth={1.9} />
        ) : (
          <VolumeX aria-hidden="true" size={17} strokeWidth={1.9} />
        )}
        <span data-label>Sound</span>
      </button>
      {open ? (
        <CueSettingsDialog onClose={close} returnFocus={() => buttonRef.current?.focus()} />
      ) : null}
    </>
  );
}

export function CueSettingsDialog({
  onClose,
  returnFocus,
}: {
  readonly onClose: () => void;
  readonly returnFocus?: () => void;
}) {
  const controller = useCueController();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const returnFocusRef = useRef(returnFocus);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    returnFocusRef.current = returnFocus;
  }, [returnFocus]);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.tabIndex !== -1 && !element.closest("[inert]"),
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const index = items.indexOf(active as HTMLElement);
      if (index === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const returnTo = returnFocusRef.current;
      if (returnTo !== undefined) returnTo();
      else if (previous !== null && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  if (controller === null) return null;
  const { prefs, audioStatus, lastCue, hapticsSupported, testCue } = controller;
  const percent = Math.round(prefs.volume * 100);
  return (
    <div
      className={styles.backdrop}
      data-testid="cue-settings-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="cue-settings-dialog"
      >
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            Sound cues
          </h2>
          <button
            ref={closeRef}
            type="button"
            className={styles.close}
            data-testid="cue-settings-close"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <div className={styles.scroll}>
          <p className={styles.note}>
            Focus cues, separate from background music. They play after your first tap or key press.
          </p>
          <div className={styles.controls}>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.enabled}
              className={styles.switchButton}
              data-testid="cue-toggle"
              onClick={() => writeCueEnabled(!prefs.enabled)}
            >
              <span>Sound cues</span>
              <span className={styles.track} aria-hidden="true">
                <span className={styles.thumb} />
              </span>
            </button>
            <label className={styles.volumeLabel}>
              Volume
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={percent}
                aria-label="Sound cue volume"
                data-testid="cue-volume"
                className={styles.range}
                onChange={(event) => writeCueVolume(Number(event.target.value) / 100)}
              />
              <output className={styles.output} data-testid="cue-volume-output">
                {percent}%
              </output>
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.haptics}
              className={styles.switchButton}
              data-testid="cue-haptics"
              onClick={() => writeCueHaptics(!prefs.haptics)}
            >
              <span>Haptics</span>
              <span className={styles.track} aria-hidden="true">
                <span className={styles.thumb} />
              </span>
            </button>
          </div>
          {!hapticsSupported ? (
            <p className={styles.note} data-testid="cue-haptics-note">
              Not available on this device.
            </p>
          ) : null}
          <p
            className={styles.status}
            data-testid="audio-status"
            data-state={audioStatus}
            role="status"
            aria-live="polite"
          >
            {statusCopy(audioStatus)}
          </p>
          <p className={styles.lastCue}>
            Last cue:{" "}
            <strong data-testid="cue-last" data-cue={lastCue?.id ?? ""}>
              {lastCue === null
                ? "—"
                : `${CUE_META.find((meta) => meta.id === lastCue.id)?.label ?? lastCue.id} · ${formatCueTime(lastCue.at)}`}
            </strong>
          </p>
          <ul className={styles.cueList}>
            {CUE_META.map((meta) => (
              <li key={meta.id} className={styles.cueRow}>
                <span className={styles.cueCopy}>
                  <span className={styles.cueName}>{meta.label}</span>
                  <span className={styles.cueDesc}>{meta.description}</span>
                </span>
                <button
                  type="button"
                  className={styles.testButton}
                  data-test-cue={meta.id}
                  aria-label={`Test ${meta.label}`}
                  onClick={() => testCue(meta.id)}
                >
                  Test
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
