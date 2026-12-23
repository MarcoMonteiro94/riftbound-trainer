"use client";

/** O registro do replay (#1424): as jogadas por turno; clicar leva a mesa até a linha. */

import { memo, useEffect, useRef } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { SeatNames } from "@/lib/sim/client/seat-names";
import { headline, type ReplayModel, type ReplayPlay } from "@/lib/sim/replay/player-model";
import type { ReplayLine } from "@/lib/sim/replay/timeline";
import styles from "./replay.module.css";

/** A linha com o nome da carta em destaque. */
export function LineText({ line }: { readonly line: ReplayLine }) {
  const name = line.card?.name;
  const at = name ? line.text.indexOf(name) : -1;
  if (name === undefined || at < 0) return <>{line.text}</>;
  return (
    <>
      {line.text.slice(0, at)}
      <b>{name}</b>
      {line.text.slice(at + name.length)}
    </>
  );
}

const Row = memo(function Row({
  play,
  index,
  seat,
  now,
  future,
  viewer,
  onSelect,
}: {
  readonly play: ReplayPlay;
  readonly index: number;
  readonly seat: "me" | "them" | "none";
  readonly now: boolean;
  readonly future: boolean;
  readonly viewer: Seat;
  readonly onSelect: (play: number) => void;
}) {
  const main = headline(play)!;
  const mine = play.score[viewer];
  const theirs = play.score[viewer === "p1" ? "p2" : "p1"];
  return (
    <button
      type="button"
      className={styles.row}
      data-seat={seat}
      data-play={index}
      data-future={future || undefined}
      aria-current={now ? "step" : undefined}
      onClick={() => onSelect(index)}
    >
      <span>
        <LineText line={main} />
      </span>
      {play.lines
        .filter((line) => line !== main)
        .map((line, i) => (
          <small key={i}>{line.text}</small>
        ))}
      {play.scored ? (
        <em aria-label={`Score ${mine} to ${theirs}`}>
          {mine}–{theirs}
        </em>
      ) : null}
    </button>
  );
});

export function ReplayLog({
  model,
  viewer,
  names,
  current,
  open,
  outdated,
  onSelect,
}: {
  readonly model: ReplayModel;
  readonly viewer: Seat;
  readonly names: SeatNames;
  readonly current: number;
  /** No celular o registro é um painel: ao abrir, volta à linha atual. */
  readonly open: boolean;
  readonly outdated: boolean;
  readonly onSelect: (play: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  // A linha atual (ou a anterior com texto) fica visível, sem rolar a página.
  useEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (list && row) list.scrollTop = row.offsetTop - list.clientHeight * 0.45;
  }, [current, open]);

  let shown = current;
  while (shown > 0 && model.plays[shown]!.lines.length === 0) shown -= 1;

  return (
    <div ref={box} className={styles.log} data-testid="replay-log" tabIndex={0}>
      {model.turns.map((turn) => {
        const seat = turn.seat === null ? "none" : turn.seat === viewer ? "me" : "them";
        return (
          <section key={turn.turn}>
            <h3 data-seat={seat}>
              {turn.seat === null ? "Setup" : `Turn ${turn.number} · ${names[turn.seat]}`}
            </h3>
            {model.plays.slice(turn.from, turn.to + 1).map((play, offset) => {
              const index = turn.from + offset;
              return play.lines.length === 0 ? null : (
                <Row
                  key={play.step}
                  play={play}
                  index={index}
                  seat={seat}
                  now={index === shown}
                  future={index > current}
                  viewer={viewer}
                  onSelect={onSelect}
                />
              );
            })}
          </section>
        );
      })}
      {outdated ? (
        <p className={styles.stop}>The rules changed after this match. The replay stops here.</p>
      ) : null}
    </div>
  );
}
