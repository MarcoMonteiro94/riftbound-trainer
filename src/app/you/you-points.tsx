"use client";

/**
 * Linha dos pontos Ranked de `/you` (#1311): a geometria é de `you-chart`; aqui
 * só se mede a largura e se desenha. A altura e o modo estreito vêm do CSS
 * (`--you-chart-h`, `--you-chart-stack`).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { rankFor } from "@/lib/sim/online/ranks";
import { layoutChart, type ChartLayout, type ChartNode } from "./you-chart";
import type { UserSeasonPoint } from "./you-data";
import { dayLabel, delta, formatNumber, seasonName } from "./you-text";
import { legendParts, monthName } from "../leaderboard/leaderboard-text";
import styles from "./you.module.css";

interface Size {
  readonly width: number;
  readonly height: number;
  readonly stacked: boolean;
}

/** Sem layout (teste) ou sem as variáveis: o desenho do desktop. */
const FALLBACK: Size = { width: 600, height: 236, stacked: false };

function useChartSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const next = {
        width: element.clientWidth || FALLBACK.width,
        height: parseFloat(style.getPropertyValue("--you-chart-h")) || FALLBACK.height,
        stacked: style.getPropertyValue("--you-chart-stack").trim() === "1",
      };
      setSize((previous) =>
        previous !== null &&
        previous.width === next.width &&
        previous.height === next.height &&
        previous.stacked === next.stacked
          ? previous
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

const tierColor = (rating: number) => `var(--color-rank-${rankFor(rating).tier.id})`;

function TipContent({ node, now }: { readonly node: ChartNode; readonly now: number }) {
  const match = node.match;
  if (match === null) {
    return (
      <>
        <b className="num">{formatNumber(node.rating)}</b>
        <small>{monthName(node.season)} starts</small>
      </>
    );
  }
  const change = delta(match.after - match.before);
  const legends = [match.yourLegend, match.opponentLegend]
    .map((name) => (name === null ? null : legendParts(name).name))
    .filter((name) => name !== null)
    .join(" vs ");
  return (
    <>
      <b className="num">{formatNumber(node.rating)}</b>{" "}
      <span className={`num ${change.tone === "up" ? styles.up : styles.down}`}>{change.text}</span>
      <small>
        {match.result === "win" ? "Win" : "Loss"} vs {match.opponentName ?? "Deleted player"}
      </small>
      <small>
        {dayLabel(match.date, now)}
        {legends === "" ? "" : `, ${legends}`}
      </small>
    </>
  );
}

function Tip({
  layout,
  node,
  now,
}: {
  readonly layout: ChartLayout;
  readonly node: ChartNode;
  readonly now: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current;
    if (tip === null) return;
    const width = tip.offsetWidth;
    const beside = node.x > layout.width / 2 ? -width - 12 : 12;
    tip.style.left = `${Math.max(4, Math.min(layout.width - width - 4, node.x + beside))}px`;
    tip.style.top = `${Math.max(4, Math.min(node.y - tip.offsetHeight / 2, 150))}px`;
  }, [layout, node]);
  return (
    <div ref={ref} className={styles.tip} data-testid="you-chart-tip">
      <TipContent node={node} now={now} />
    </div>
  );
}

function Plot({
  layout,
  hover,
  gradient,
}: {
  readonly layout: ChartLayout;
  readonly hover: ChartNode | null;
  readonly gradient: string;
}) {
  const { plot, width, height, stacked } = layout;
  return (
    <svg width={width} height={height} role="img" aria-label={layout.summary}>
      <defs>
        <linearGradient
          id={gradient}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={plot.top}
          y2={plot.bottom}
        >
          {layout.stops.map((stop, index) => (
            <stop
              key={index}
              offset={`${stop.offset.toFixed(2)}%`}
              stopColor={`var(--color-rank-${stop.tier})`}
            />
          ))}
        </linearGradient>
      </defs>
      {layout.gridlines.map((line) => (
        <g key={line.value}>
          <line x1={plot.left} x2={plot.right} y1={line.y} y2={line.y} className={styles.gl} />
          <text x={line.valueX} y={line.y + 4} className={`${styles.tx} num`} textAnchor="end">
            {line.value}
          </text>
          <text
            x={line.nameX}
            y={line.nameY}
            className={styles.tx}
            textAnchor={stacked ? "end" : "start"}
          >
            {line.name}
          </text>
        </g>
      ))}
      {layout.dividers.map((x) => (
        <line key={x} x1={x} x2={x} y1={plot.top} y2={plot.bottom} className={styles.gl} />
      ))}
      {layout.labels.map((label) => (
        <text
          key={`${label.text}-${label.x}`}
          x={label.x}
          y={height - 7}
          className={styles.tx}
          textAnchor="middle"
        >
          {label.text}
        </text>
      ))}
      {layout.paths.map((path, index) => (
        <path
          key={index}
          d={path}
          fill="none"
          stroke={`url(#${gradient})`}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      <circle
        cx={layout.end.x}
        cy={layout.end.y}
        r="5"
        className={styles.dot}
        style={{ fill: `var(--color-rank-${layout.end.tier})` }}
      />
      {hover ? (
        <g>
          <line x1={hover.x} x2={hover.x} y1={plot.top} y2={plot.bottom} className={styles.xh} />
          <circle
            cx={hover.x}
            cy={hover.y}
            r="5"
            className={styles.dot}
            style={{ fill: tierColor(hover.rating) }}
          />
        </g>
      ) : null}
    </svg>
  );
}

export function RankedPoints({
  points,
  season,
  now,
}: {
  readonly points: readonly UserSeasonPoint[];
  readonly season: string;
  readonly now: number;
}) {
  const { ref, size } = useChartSize();
  const gradient = useId().replace(/:/g, "");
  const [active, setActive] = useState<number | null>(null);
  const layout = size === null ? null : layoutChart({ points, now, ...size });
  const hover = active === null ? null : (layout?.nodes[active] ?? null);

  useEffect(() => {
    if (active === null) return;
    const close = (event: globalThis.PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [active, ref]);

  const point = (event: PointerEvent<HTMLDivElement>) => {
    if (layout === null) return;
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    layout.nodes.forEach((node, index) => {
      if (Math.abs(node.x - x) < Math.abs(layout.nodes[nearest]!.x - x)) nearest = index;
    });
    setActive(nearest);
  };

  return (
    <section className={`panel ${styles.cp}`} data-testid="you-chart">
      <header className={styles.ph}>
        <h2>Ranked points</h2>
        <span className={`${styles.note} ${styles.phr}`}>{seasonName(season)}</span>
      </header>
      <div className={styles.chartBox}>
        <div
          ref={ref}
          className={styles.chart}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") setActive(null);
          }}
        >
          {layout ? <Plot layout={layout} hover={hover} gradient={gradient} /> : null}
          {layout && hover ? <Tip layout={layout} node={hover} now={now} /> : null}
        </div>
      </div>
    </section>
  );
}
