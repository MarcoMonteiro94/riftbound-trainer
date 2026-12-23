"use client";

/**
 * A barra do replay (#1424): um trecho por turno (verde para quem assiste,
 * dourado para o oponente), os momentos e um `slider`. Arrastar muda a mesa na
 * hora, no máximo uma vez por quadro.
 */

import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Flag, Shield, Swords, Trophy } from "lucide-react";
import type { Seat } from "@/lib/sim/engine";
import {
  playAtStep,
  stepPercent,
  type ReplayModel,
  type ReplayMomentKind,
} from "@/lib/sim/replay/player-model";
import styles from "./replay.module.css";

const MARK_ICON = { conquer: Flag, hold: Shield, combat: Swords, end: Trophy } as const;

const tone = (seat: Seat | null, viewer: Seat) =>
  seat === null ? "none" : seat === viewer ? "me" : "them";

/** Trechos e momentos não mudam enquanto a barra anda. */
const Track = memo(function Track({
  model,
  viewer,
  outdated,
}: {
  readonly model: ReplayModel;
  readonly viewer: Seat;
  readonly outdated: boolean;
}) {
  const end = stepPercent(model, model.plays.at(-1)!.step);
  return (
    <>
      <div className={styles.track}>
        {model.turns.map((turn, index) => {
          const from = stepPercent(model, model.plays[turn.from]!.step);
          const next = model.turns[index + 1];
          const to = next ? stepPercent(model, model.plays[next.from]!.step) : end;
          return (
            <span
              key={turn.turn}
              className={styles.segment}
              data-seat={tone(turn.seat, viewer)}
              style={{ left: `${from}%`, width: `${to - from}%` }}
            >
              <b>{turn.number > 0 ? turn.number : ""}</b>
            </span>
          );
        })}
        {outdated ? (
          <span className={styles.lost} style={{ left: `${end}%` }}>
            <span>Not available: the rules changed after this match</span>
            <span>Rules changed</span>
          </span>
        ) : null}
      </div>
      {model.moments.map((moment) => {
        if (moment.kind === "turn") return null;
        const Icon = MARK_ICON[moment.kind as Exclude<ReplayMomentKind, "turn">];
        return (
          <i
            key={`${moment.kind}-${moment.play}-${moment.seat}`}
            className={styles.mark}
            data-kind={moment.kind}
            data-seat={tone(moment.seat, viewer)}
            style={{ left: `${stepPercent(model, model.plays[moment.play]!.step)}%` }}
            aria-hidden="true"
          >
            <Icon size={12} />
          </i>
        );
      })}
    </>
  );
});

export function ReplayTimelineBar({
  model,
  viewer,
  play,
  valueText,
  outdated,
  describe,
  onSeek,
  onScrubStart,
  onScrubEnd,
}: {
  readonly model: ReplayModel;
  readonly viewer: Seat;
  readonly play: number;
  readonly valueText: string;
  readonly outdated: boolean;
  /** O que o balão do mouse diz de uma jogada. */
  readonly describe: (play: number) => { readonly title: string; readonly text: string };
  readonly onSeek: (play: number) => void;
  readonly onScrubStart: () => void;
  readonly onScrubEnd: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const pending = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const [hover, setHover] = useState<{ play: number; left: number } | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const playAt = (clientX: number): number => {
    const box = bar.current!.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return playAtStep(model, Math.round(share * (model.totalSteps - 1)));
  };

  /** Uma atualização por quadro, sempre com a posição mais nova. */
  const schedule = (target: number) => {
    pending.current = target;
    frame.current ??= requestAnimationFrame(() => {
      frame.current = null;
      if (pending.current !== null) onSeek(pending.current);
    });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    bar.current!.setPointerCapture?.(event.pointerId);
    bar.current!.focus({ preventScroll: true });
    dragging.current = true;
    onScrubStart();
    schedule(playAt(event.clientX));
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragging.current) schedule(playAt(event.clientX));
    if (event.pointerType !== "mouse") return;
    const box = bar.current!.getBoundingClientRect();
    const left = Math.min(box.width - 130, Math.max(130, event.clientX - box.left));
    setHover({ play: playAt(event.clientX), left });
  };
  const release = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onScrubEnd();
  };
  const tip = hover ? describe(hover.play) : null;

  return (
    <div
      ref={bar}
      className={styles.timeline}
      role="slider"
      tabIndex={0}
      aria-label="Replay timeline"
      aria-valuemin={0}
      aria-valuemax={model.plays.length - 1}
      aria-valuenow={play}
      aria-valuetext={valueText}
      data-testid="replay-timeline"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={() => setHover(null)}
    >
      <Track model={model} viewer={viewer} outdated={outdated} />
      <i
        className={styles.handle}
        style={{ left: `${stepPercent(model, model.plays[play]!.step)}%` }}
        aria-hidden="true"
      />
      {tip && hover ? (
        <div className={styles.tip} style={{ left: hover.left }} aria-hidden="true">
          <b>{tip.title}</b>
          <span>{tip.text}</span>
        </div>
      ) : null}
    </div>
  );
}
