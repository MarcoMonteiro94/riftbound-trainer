"use client";

/**
 * Barras de margem e linhas do painel de evolução (#1319). Vão no JavaScript
 * público: só desenham o que recebem, sem nomear nada.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Change, Rate, RoundPoint } from "./evolution-types";
import styles from "./evolution.module.css";

const clamp = (value: number) => Math.max(0, Math.min(100, value));

const tones = { up: styles.up, down: styles.down, flat: styles.flat, none: styles.flat } as const;

/** Mudança em torno do zero, de `-limit` a `+limit`. */
export function ChangeBar({
  change,
  limit,
  big = false,
}: {
  readonly change: Change;
  readonly limit: number;
  readonly big?: boolean;
}) {
  const x = (value: number) => clamp(((value + limit) / (2 * limit)) * 100);
  const from = x(change.low);
  const to = x(change.high);
  return (
    <span
      className={`${styles.bar} ${big ? styles.barBig : ""} ${tones[change.tone]}`}
      role="img"
      aria-label={`Change ${change.text} points, 95% margin ${change.range}`}
    >
      <i className={styles.zero} />
      <i
        className={styles.margin}
        style={{ left: `${from}%`, width: `${Math.max(1, to - from)}%` }}
      />
      <i className={styles.dot} style={{ left: `${x(change.value)}%` }} />
    </span>
  );
}

/** Taxa de 0 a 100%, com a margem. */
export function RateBar({ rate }: { readonly rate: Rate }) {
  const low = Math.round(rate.low);
  const high = Math.round(rate.high);
  return (
    <span
      className={`${styles.bar} ${rate.hollow ? styles.hollow : ""}`}
      role="img"
      aria-label={`${Math.round(rate.value)}%, 95% margin ${low}% to ${high}%`}
    >
      <i className={styles.zero} />
      <i
        className={styles.margin}
        style={{ left: `${rate.low}%`, width: `${rate.high - rate.low}%` }}
      />
      <i className={styles.dot} style={{ left: `${rate.value}%` }} />
    </span>
  );
}

/** Os gráficos são desenhados na largura real, para o texto não esticar. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function RoundChart({
  bot,
  dates,
  points,
  tone,
  domain,
}: {
  readonly bot: string;
  readonly dates: readonly string[];
  readonly points: readonly (RoundPoint | null)[];
  readonly tone: Change["tone"];
  readonly domain: readonly [number, number];
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const height = 132;
  const [left, right, top, bottom] = [30, 10, 8, 20];
  const [min, max] = domain;
  const x = (index: number) =>
    left + ((width - left - right) * index) / Math.max(1, points.length - 1);
  const y = (value: number) =>
    top + (height - top - bottom) * (1 - (value - min) / Math.max(1, max - min));
  const line = points.flatMap((point, index) => (point?.complete ? [{ point, index }] : []));
  const last = line.at(-1);
  const step = max - min > 40 ? 20 : 10;
  const ticks = Array.from(
    { length: Math.floor((max - min) / step) + 1 },
    (_, i) => min + i * step,
  );
  const path = (values: readonly (readonly [number, number])[]) =>
    values.map(([i, v]) => `${x(i)},${y(v)}`).join("L");

  const show = (index: number) => setActive(Math.max(0, Math.min(points.length - 1, index)));
  const onPointer = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    show(
      Math.round(
        ((event.clientX - box.left - left) / Math.max(1, width - left - right)) *
          (points.length - 1),
      ),
    );
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") return setActive(null);
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const move = event.key === "ArrowRight" ? 1 : -1;
    show(active === null ? points.length - 1 : active + move);
  };
  const shown = active === null ? undefined : points[active];

  return (
    <div
      ref={ref}
      className={styles.chart}
      tabIndex={0}
      role="img"
      aria-label={`Win rate against ${bot}: ${points
        .map((point, i) => `${dates[i]} ${point ? `${Math.round(point.rate)}%` : "not measured"}`)
        .join(", ")}`}
      onPointerMove={onPointer}
      onPointerDown={onPointer}
      onPointerLeave={(event) => event.pointerType !== "touch" && setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={onKey}
    >
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true">
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                className={styles.grid}
                x1={left}
                x2={width - right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text className={styles.tick} x={left - 6} y={y(tick) + 4} textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {line.length > 1 ? (
            <>
              <path
                className={styles.band}
                d={`M${path(line.map((p) => [p.index, p.point.high]))}L${path(
                  line.map((p) => [p.index, p.point.low] as const).reverse(),
                )}Z`}
              />
              <line
                className={styles.start}
                x1={x(line[0]!.index)}
                x2={width - right}
                y1={y(line[0]!.point.rate)}
                y2={y(line[0]!.point.rate)}
              />
              <path
                className={styles.line}
                d={`M${path(line.map((p) => [p.index, p.point.rate]))}`}
              />
            </>
          ) : null}
          {points.map((point, index) =>
            point === null || point.complete ? null : (
              <g key={index}>
                <line
                  className={styles.partial}
                  x1={x(index)}
                  x2={x(index)}
                  y1={y(point.low)}
                  y2={y(point.high)}
                />
                <circle className={styles.hole} cx={x(index)} cy={y(point.rate)} r={4} />
              </g>
            ),
          )}
          {last ? (
            <circle
              className={`${styles.end} ${tones[tone]}`}
              cx={x(last.index)}
              cy={y(last.point.rate)}
              r={5}
            />
          ) : null}
          {active !== null ? (
            <line
              className={styles.cross}
              x1={x(active)}
              x2={x(active)}
              y1={top}
              y2={height - bottom}
            />
          ) : null}
          <text className={styles.tick} x={left} y={height - 4}>
            {dates[0]}
          </text>
          {points.length > 1 ? (
            <text className={styles.tick} x={width - 2} y={height - 4} textAnchor="end">
              {dates.at(-1)}
            </text>
          ) : null}
        </svg>
      ) : null}
      {active !== null && width > 0 ? (
        <span
          className={styles.tip}
          style={{ left: Math.max(0, Math.min(width - 170, x(active) - 85)) }}
        >
          <b>
            {dates[active]}: {shown ? `${Math.round(shown.rate)}%` : "not measured"}
          </b>
          {shown ? (
            <small>
              {Math.round(shown.low)}% to {Math.round(shown.high)}% · {shown.decks} of 8 decks
            </small>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export function PointsChart({
  series,
}: {
  readonly series: readonly { readonly date: string; readonly value: number }[];
}) {
  const [ref, width] = useWidth();
  const height = 74;
  const values = series.map((point) => point.value);
  const min = Math.min(...values) - 8;
  const max = Math.max(...values) + 8;
  const x = (index: number) => 6 + ((width - 12) * index) / (series.length - 1);
  const y = (value: number) => 6 + (height - 28) * (1 - (value - min) / (max - min));
  const first = series[0]!;
  const last = series.at(-1)!;
  return (
    <div
      ref={ref}
      className={styles.points}
      role="img"
      aria-label={`Ranked points: ${series.map((p) => `${p.date} ${p.value}`).join(", ")}`}
    >
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true">
          <path
            className={styles.line}
            d={`M${series.map((p, i) => `${x(i)},${y(p.value)}`).join("L")}`}
          />
          <circle className={styles.end} cx={x(series.length - 1)} cy={y(last.value)} r={5} />
          <text className={styles.tick} x={0} y={height - 4}>
            {first.date}: {first.value.toLocaleString("en-US")}
          </text>
          <text className={styles.tick} x={width} y={height - 4} textAnchor="end">
            {last.date}
          </text>
        </svg>
      ) : null}
    </div>
  );
}
