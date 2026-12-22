"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Info, LayoutGrid, List, Search as SearchIcon, User } from "lucide-react";
import Link from "next/link";
import { CardImage } from "@/components/cards";
import { findCatalogCard } from "@/lib/sim/cards";
import type { MetaPopularDeck } from "@/lib/stats/meta-contract";
import type {
  MetaCard,
  MetaLegendDetail,
  MetaOverview,
  MetaRecord,
} from "@/lib/stats/meta-contract";
import { compareText } from "@/lib/stats/order";
import {
  META_GROUP_DESCRIPTIONS,
  META_GROUP_LABELS,
  META_MIN_GAMES,
  cellHeatBackground,
  findCell,
  findMirror,
  formatMargin,
  formatPercent,
  groupTierRows,
  intervalPosition,
  marginOfError,
  matchupRows,
  metaGroup,
  mirrorFirstWinRate,
  mirrorSecondWinRate,
  sortTierRows,
  tierRows,
  tone,
  topLegends,
  type MetaGroup,
  type MetaMatchupRow,
  type MetaTierRow,
  type MetaTierSortKey,
  type MetaTone,
} from "@/lib/stats/meta-math";
import {
  deckBuilderHref,
  displayCardName,
  formatUpdatedClock,
  modeFilterLabel,
  periodFilterLabel,
  splitLegendName,
  type MetaStatsFilters,
  type MetaTab,
} from "./stats-data";
import styles from "./stats.module.css";

const cx = (...values: readonly (string | false | null | undefined)[]) =>
  values.filter(Boolean).join(" ");

const number = (value: number): string => value.toLocaleString("en-US");

function toneClass(value: MetaTone): string {
  if (value === "up") return styles.up ?? "";
  if (value === "down") return styles.down ?? "";
  if (value === "muted") return styles.muted ?? "";
  return "";
}

function plural(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}

function Chip({
  name,
  className,
  sizes,
  landscape,
}: {
  readonly name: string;
  readonly className?: string;
  readonly sizes: string;
  readonly landscape?: boolean;
}) {
  const card = findCatalogCard(name);
  return (
    <CardImage
      src={card?.imageUrl ?? null}
      sizes={sizes}
      landscape={landscape}
      frameClassName={cx(styles.cardFrame, className)}
      fallback={
        <span className={cx(styles.cardFrame, className, styles.artFallback)} aria-hidden="true" />
      }
    />
  );
}

function Pips({ legend }: { readonly legend: string }) {
  const card = findCatalogCard(legend);
  const domains = card?.domains ?? [];
  if (domains.length === 0) return null;
  return (
    <span className={styles.pips} aria-label={domains.join(" and ")}>
      {domains.map((domain) => (
        <i
          key={domain}
          className={styles.pip}
          title={domain}
          style={{ background: `var(--color-domain-${domain})` }}
        />
      ))}
    </span>
  );
}

export function InfoTip({ label, text }: { readonly label: string; readonly text: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number; above: boolean }>({
    left: 12,
    top: 12,
    above: false,
  });
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`[data-tip-id="${id}"]`) !== null) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, id]);

  function toggle() {
    if (!open && ref.current !== null) {
      const rect = ref.current.getBoundingClientRect();
      const width = Math.min(300, window.innerWidth - 24);
      const left = Math.max(
        12,
        Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2),
      );
      const above = rect.bottom + 120 > window.innerHeight;
      setPosition({
        left,
        top: above ? Math.max(12, rect.top - 8) : rect.bottom + 8,
        above,
      });
    }
    setOpen((value) => !value);
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={styles.i}
        aria-label={`About ${label}`}
        aria-expanded={open}
        data-tip-id={id}
        onClick={toggle}
      >
        <Info aria-hidden="true" size={14} strokeWidth={1.8} />
      </button>
      {open ? (
        <span
          role="tooltip"
          id={id}
          className={styles.tip}
          data-tip-id={id}
          style={{
            left: position.left,
            top: position.top,
            transform: position.above ? "translateY(-100%)" : undefined,
          }}
        >
          {text}
        </span>
      ) : null}
    </>
  );
}

/* ---------- header and sticky bar ---------- */

export function MetaStatsHeader({ overview }: { readonly overview: MetaOverview | null }) {
  return (
    <header className={styles.head}>
      <div className={styles.headIntro}>
        <h1>Meta stats</h1>
        <p>What people play, what wins, and how much the sample really tells you.</p>
      </div>
      {overview !== null ? (
        <div className={styles.sample} data-testid="stats-sample">
          <div className={styles.sampleLine}>
            <b>{number(overview.matches)}</b> {plural(overview.matches, "match", "matches")}{" "}
            <InfoTip
              label="the sample"
              text="Stats count online Casual and Ranked matches, including rooms with friends. Play vs Bot, practice and hot-seat games stay out."
            />
          </div>
          <span className={styles.sampleMeta} data-testid="stats-sample-meta">
            {modeFilterLabel(overview.mode)} · {periodFilterLabel(overview.period)} · Updated{" "}
            {formatUpdatedClock(overview.updatedAt)} UTC
          </span>
        </div>
      ) : null}
    </header>
  );
}

const TAB_ITEMS: readonly {
  readonly key: MetaTab;
  readonly label: string;
  readonly Icon: typeof List;
}[] = [
  { key: "tier", label: "Tier list", Icon: List },
  { key: "legend", label: "By Legend", Icon: User },
  { key: "matchups", label: "Matchups", Icon: LayoutGrid },
];

const MODE_ITEMS = [
  { key: "ranked", label: "Ranked" },
  { key: "casual", label: "Casual" },
  { key: "all", label: "All" },
] as const;

const PERIOD_ITEMS = [
  { key: "7d", label: "7d", selectLabel: "7 days" },
  { key: "30d", label: "30d", selectLabel: "30 days" },
  { key: "season", label: "Season", selectLabel: "Season" },
  { key: "all", label: "All time", selectLabel: "All time" },
] as const;

export interface MetaStatsBarProps {
  readonly tab: MetaTab;
  readonly mode: MetaStatsFilters["mode"];
  readonly period: MetaStatsFilters["period"];
  readonly onTab: (tab: MetaTab) => void;
  readonly onMode: (mode: MetaStatsFilters["mode"]) => void;
  readonly onPeriod: (period: MetaStatsFilters["period"]) => void;
}

export function MetaStatsBar({ tab, mode, period, onTab, onMode, onPeriod }: MetaStatsBarProps) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = barRef.current;
    if (element === null) return;
    const apply = () => {
      document.documentElement.style.setProperty("--stats-bar-h", `${element.offsetHeight}px`);
    };
    apply();
    window.addEventListener("resize", apply);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(apply);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", apply);
      document.documentElement.style.removeProperty("--stats-bar-h");
    };
  }, []);

  function onTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = TAB_ITEMS.findIndex((item) => item.key === tab);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % TAB_ITEMS.length;
    if (event.key === "ArrowLeft") next = (index - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = TAB_ITEMS.length - 1;
    const item = TAB_ITEMS[next]!;
    onTab(item.key);
    requestAnimationFrame(() => {
      document.getElementById(`meta-tab-${item.key}`)?.focus();
    });
  }

  return (
    <div className={styles.bar} ref={barRef} data-testid="stats-bar">
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Meta stats"
        onKeyDown={onTabKeyDown}
        data-testid="stats-tabs"
      >
        {TAB_ITEMS.map(({ key, label, Icon }) => (
          <button
            key={key}
            id={`meta-tab-${key}`}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls="stats-tabpanel"
            tabIndex={tab === key ? 0 : -1}
            className={styles.tab}
            data-testid={`stats-tab-${key}`}
            onClick={() => onTab(key)}
          >
            <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
            {label}
          </button>
        ))}
      </div>
      <div className={styles.filters}>
        <div
          className={`${styles.seg} ${styles.modeSeg}`}
          role="group"
          aria-label="Match mode"
          data-testid="stats-mode-filter"
        >
          {MODE_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={mode === item.key}
              data-testid={`stats-mode-${item.key}`}
              onClick={() => onMode(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <InfoTip
          label="the mode filter"
          text="Ranked is the cleanest signal. Casual has more experiments. All adds the two together."
        />
        <div
          className={`${styles.seg} ${styles.periodSeg}`}
          role="group"
          aria-label="Period"
          data-testid="stats-period-filter"
        >
          {PERIOD_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={period === item.key}
              data-testid={`stats-period-${item.key}`}
              onClick={() => onPeriod(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className={styles.periodSel}>
          <span className={styles.srOnly}>Period</span>
          <select
            className="select"
            aria-label="Period"
            value={period}
            data-testid="stats-period-select"
            onChange={(event) => onPeriod(event.target.value as MetaStatsFilters["period"])}
          >
            {PERIOD_ITEMS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.selectLabel}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

/* ---------- skeleton and full states ---------- */

export function MetaStatsSkeleton({ slow = false }: { readonly slow?: boolean }) {
  return (
    <div data-testid="stats-loading" aria-busy="true">
      {slow ? (
        <p
          className={`${styles.banner} ${styles.bannerInfo}`}
          role="status"
          data-testid="stats-slow"
          style={{ margin: "0 0 12px" }}
        >
          Still loading. This is taking longer than usual.
        </p>
      ) : null}
      <p className={styles.srOnly} role="status">
        Loading stats…
      </p>
      <div className={styles.tools} aria-hidden="true">
        <span className={styles.sk} style={{ width: "min(300px, 100%)", height: 44 }} />
      </div>
      <div className={styles.panelbox} aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <div key={index} className={styles.skRow} data-testid="stats-skeleton-row">
            <span className={styles.sk} style={{ width: 36, height: 50 }} />
            <span className={styles.skFill}>
              <span className={styles.sk} style={{ width: 90 + (index % 3) * 30, height: 14 }} />
            </span>
            <span className={styles.sk} style={{ width: 80, height: 14 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MetaMessageState({
  testId,
  title,
  body,
  role,
  children,
}: {
  readonly testId: string;
  readonly title: string;
  readonly body: string;
  readonly role?: "alert" | "status";
  readonly children: ReactNode;
}) {
  return (
    <section
      className={`${styles.panelbox} ${styles.empty}`}
      role={role}
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
    >
      <h2 id={`${testId}-title`}>{title}</h2>
      <p>{body}</p>
      <div className={styles.acts}>{children}</div>
    </section>
  );
}

export function emptyStateTitle(
  mode: MetaStatsFilters["mode"],
  period: MetaStatsFilters["period"],
): string {
  const modePart = mode === "all" ? "" : `${modeFilterLabel(mode)} `;
  return `No ${modePart}matches ${period === "all" ? "yet" : "in this period"}`;
}

export function MetaOfflineBanner({ overview }: { readonly overview: MetaOverview }) {
  return (
    <div className={styles.banner} role="status" data-testid="stats-offline">
      You&apos;re offline. These are the last numbers, from {formatUpdatedClock(overview.updatedAt)}{" "}
      UTC.
    </div>
  );
}

export function MetaBadLegendBanner() {
  return (
    <p
      className={styles.banner}
      role="alert"
      data-testid="stats-bad-legend"
      style={{ marginTop: 0 }}
    >
      We couldn&apos;t find that Legend. Showing the most played one instead.
    </p>
  );
}

/* ---------- tier list ---------- */

function IntervalBar({ row }: { readonly row: MetaTierRow }) {
  const left = intervalPosition(row.rawWinRate - row.margin);
  const right = 100 - intervalPosition(row.rawWinRate + row.margin);
  const position = intervalPosition(row.rawWinRate);
  return (
    <span
      className={cx(
        styles.ci,
        row.group === "fav" && styles.ciFav,
        row.group === "unf" && styles.ciUnf,
      )}
      aria-hidden="true"
    >
      <i style={{ left: `${left}%`, right: `${right}%` }} />
      <u style={{ left: `${position}%` }} />
    </span>
  );
}

function WinRateCell({ row }: { readonly row: MetaTierRow }) {
  if (row.games < META_MIN_GAMES) {
    const text =
      row.games > 0
        ? `${row.games} of ${META_MIN_GAMES} games`
        : `${number(row.mirrors)} mirror matches`;
    return (
      <span className={styles.wr} data-testid="stats-tier-rate">
        <span className={styles.wrv}>
          <span className={`${styles.num} ${styles.muted}`}>{text}</span>
        </span>
        <span className={styles.prog} aria-hidden="true">
          <i style={{ width: `${Math.min(100, (row.games / META_MIN_GAMES) * 100)}%` }} />
        </span>
      </span>
    );
  }
  return (
    <span className={styles.wr} data-testid="stats-tier-rate">
      <span className={styles.wrv}>
        <b className={`${styles.num} ${toneClass(row.tone)}`}>{formatPercent(row.winRate)}</b>
        <span className={styles.num}>{formatMargin(row.margin)}</span>
      </span>
      <IntervalBar row={row} />
    </span>
  );
}

function RecordCell({ record }: { readonly record: MetaRecord }) {
  if (record.games < META_MIN_GAMES) {
    return (
      <>
        <span className={`${styles.num} ${styles.muted}`}>–</span>
        <span className={`${styles.sub} ${styles.num}`}>{number(record.games)}</span>
      </>
    );
  }
  return (
    <>
      <span className={`${styles.num} ${toneClass(tone(record.wins, record.games))}`}>
        {formatPercent(record.wins / record.games)}
      </span>
      <span className={`${styles.sub} ${styles.num}`}>{number(record.games)}</span>
    </>
  );
}

function GroupHeading({ group, count }: { readonly group: MetaGroup; readonly count: number }) {
  return (
    <span className={styles.grpIn}>
      <span
        className={cx(
          styles.dot,
          group === "fav" && styles.dotFav,
          group === "unf" && styles.dotUnf,
          group === "few" && styles.dotFew,
        )}
      />
      {META_GROUP_LABELS[group]}{" "}
      <span className={`${styles.muted}`} style={{ fontWeight: 400 }}>
        {count} {plural(count, "Legend")}
      </span>
      <InfoTip label={META_GROUP_LABELS[group]} text={META_GROUP_DESCRIPTIONS[group]} />
    </span>
  );
}

export function TierListView({
  overview,
  query,
  onQueryChange,
  sortKey,
  onSortChange,
  onOpenLegend,
}: {
  readonly overview: MetaOverview;
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly sortKey: MetaTierSortKey;
  readonly onSortChange: (key: MetaTierSortKey) => void;
  readonly onOpenLegend: (legend: string) => void;
}) {
  const rows = tierRows(overview.legends, overview.cells);
  const sorted = sortTierRows(rows, sortKey);
  const needle = query.trim().toLocaleLowerCase("en-US");
  const filtered =
    needle === ""
      ? sorted
      : sorted.filter((row) => row.legend.toLocaleLowerCase("en-US").includes(needle));
  const groups = groupTierRows(filtered);

  const tools = (
    <div className={styles.tools}>
      <label className={styles.search}>
        <span className={styles.srOnly}>Search Legend</span>
        <SearchIcon aria-hidden="true" size={16} strokeWidth={1.8} />
        <input
          className={`input ${styles.searchInput}`}
          type="search"
          placeholder="Search Legend"
          value={query}
          data-testid="stats-search"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>
      <p className={styles.note}>Tick = 50%. Band = margin of error (95%).</p>
    </div>
  );

  if (filtered.length === 0) {
    return (
      <>
        {tools}
        <div className={styles.panelbox} data-testid="stats-search-empty">
          <div className={styles.empty}>
            <h2>No Legend matches “{query}”</h2>
            <p>Check the spelling, or clear the search to see all {rows.length} Legends.</p>
            <div className={styles.acts}>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="stats-clear-search"
                onClick={() => onQueryChange("")}
              >
                Clear search
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  const sortHeader = (key: MetaTierSortKey, label: string, tip?: string, className?: string) => (
    <th scope="col" aria-sort={sortKey === key ? "descending" : "none"} className={className}>
      <button
        type="button"
        className={styles.sort}
        data-on={sortKey === key}
        data-testid={`stats-sort-${key}`}
        onClick={() => onSortChange(key)}
      >
        {label}
        {sortKey === key ? <ChevronDown aria-hidden="true" size={12} /> : null}
      </button>
      {tip !== undefined ? (
        <>
          {" "}
          <InfoTip label={label} text={tip} />
        </>
      ) : null}
    </th>
  );

  const table = (
    <div className={`${styles.panelbox} ${styles.tierWrap}`}>
      <table className={styles.tier} data-testid="stats-tier-table">
        <caption className={styles.srOnly}>Legends by win rate group</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col" className={styles.lCell}>
              Legend
            </th>
            {sortHeader("games", "Games")}
            <th scope="col" className={styles.hidemd}>
              W–L
            </th>
            {sortHeader(
              "players",
              "Players",
              "Different people who played this Legend. In a small sample, one person can be most of the record.",
              styles.hidemd,
            )}
            {sortHeader(
              "wr",
              "Win rate",
              "Wins divided by games. The number after ± is how far the real value may be, with 95% confidence. Mirror matches don’t count.",
              styles.wCell,
            )}
            {sortHeader("first", "Going 1st")}
            {sortHeader("second", "Going 2nd")}
            {sortHeader(
              "adj",
              "Adjusted",
              "The win rate this Legend would have if it faced every opponent as often as people really play them.",
              styles.hidemd,
            )}
            {sortHeader(
              "use",
              "Play rate",
              "Out of every 100 decks you face, how many are this one.",
            )}
          </tr>
        </thead>
        <tbody>
          {groups.map(({ group, rows: groupRows }) => (
            <FragmentGroup key={group} group={group} count={groupRows.length}>
              {groupRows.map((row, index) => {
                const { name, epithet } = splitLegendName(row.legend);
                return (
                  <tr
                    key={row.legend}
                    className={styles.row}
                    data-testid="stats-tier-row"
                    data-group={group}
                    data-legend={row.legend}
                    onClick={() => onOpenLegend(row.legend)}
                  >
                    <td className={styles.num}>{index + 1}</td>
                    <td className={styles.lCell}>
                      <span className={styles.leg}>
                        <Chip name={row.legend} className={styles.thumbFrame} sizes="36px" />
                        <button
                          type="button"
                          data-testid="stats-tier-legend"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenLegend(row.legend);
                          }}
                        >
                          <b data-testid="stats-tier-legend-name">
                            {name}
                            <Pips legend={row.legend} />
                          </b>
                          {epithet === "" ? null : <small>{epithet}</small>}
                        </button>
                      </span>
                    </td>
                    <td className={`${styles.num} ${styles.numCell}`}>{number(row.games)}</td>
                    <td className={`${styles.num} ${styles.hidemd}`}>
                      {number(row.wins)}–{number(row.games - row.wins)}
                    </td>
                    <td className={`${styles.num} ${styles.hidemd}`}>{number(row.players)}</td>
                    <td className={styles.wCell}>
                      <WinRateCell row={row} />
                    </td>
                    <td className={styles.numCell}>
                      <RecordCell record={row.first} />
                    </td>
                    <td className={styles.numCell}>
                      <RecordCell record={row.second} />
                    </td>
                    <td className={`${styles.num} ${styles.hidemd}`}>
                      {row.group === "few" ? (
                        <span className={styles.muted}>–</span>
                      ) : (
                        formatPercent(row.adjusted)
                      )}
                    </td>
                    <td className={`${styles.num} ${styles.numCell}`}>
                      {formatPercent(row.playRate)}
                    </td>
                  </tr>
                );
              })}
            </FragmentGroup>
          ))}
        </tbody>
      </table>
    </div>
  );

  const phoneList = (
    <div className={styles.plist} data-testid="stats-tier-list">
      {groups.map(({ group, rows: groupRows }) => (
        <div key={group}>
          <h2 className={styles.pgrp}>
            <GroupHeading group={group} count={groupRows.length} />
          </h2>
          {groupRows.map((row, index) => {
            const { name, epithet } = splitLegendName(row.legend);
            const few = group === "few";
            return (
              <details
                key={row.legend}
                className={styles.prow}
                data-testid="stats-tier-phone-row"
                data-legend={row.legend}
              >
                <summary>
                  <span className={`${styles.num} ${styles.muted}`}>{index + 1}</span>
                  <Chip name={row.legend} className={styles.thumbFrame} sizes="36px" />
                  <span>
                    <span className={styles.pName} data-testid="stats-tier-phone-name">
                      {name}
                      <Pips legend={row.legend} />
                    </span>
                    <span className={styles.sub}>{epithet}</span>
                    {few ? null : (
                      <span className={styles.wrWide}>
                        <IntervalBar row={row} />
                      </span>
                    )}
                  </span>
                  <span className={`${styles.r} ${styles.num}`}>
                    {few ? (
                      <>
                        <b className={styles.muted}>
                          {row.games > 0 ? `${row.games}/${META_MIN_GAMES}` : number(row.mirrors)}
                        </b>
                        <span>{row.games > 0 ? "games" : "mirrors"}</span>
                      </>
                    ) : (
                      <>
                        <b className={toneClass(row.tone)}>{formatPercent(row.winRate)}</b>
                        <span>±{(row.margin * 100).toFixed(1)}</span>
                        <span>{number(row.games)} games</span>
                      </>
                    )}
                  </span>
                  <ChevronDown aria-hidden="true" size={16} strokeWidth={1.8} />
                </summary>
                <div className={styles.pd}>
                  <dl>
                    <div>
                      <dt>W–L</dt>
                      <dd className={styles.num}>
                        {number(row.wins)}–{number(row.games - row.wins)}
                      </dd>
                    </div>
                    <div>
                      <dt>Going 1st</dt>
                      <dd className={styles.num}>
                        {row.first.games < META_MIN_GAMES
                          ? "–"
                          : formatPercent(row.first.wins / row.first.games)}
                      </dd>
                    </div>
                    <div>
                      <dt>Going 2nd</dt>
                      <dd className={styles.num}>
                        {row.second.games < META_MIN_GAMES
                          ? "–"
                          : formatPercent(row.second.wins / row.second.games)}
                      </dd>
                    </div>
                    <div>
                      <dt>Play rate</dt>
                      <dd className={styles.num}>{formatPercent(row.playRate)}</dd>
                    </div>
                    <div>
                      <dt>Adjusted</dt>
                      <dd className={styles.num}>{few ? "–" : formatPercent(row.adjusted)}</dd>
                    </div>
                    <div>
                      <dt>Players</dt>
                      <dd className={styles.num}>{number(row.players)}</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onOpenLegend(row.legend)}
                  >
                    Open {name}
                  </button>
                </div>
              </details>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <>
      {tools}
      {table}
      {phoneList}
    </>
  );
}

function FragmentGroup({
  group,
  count,
  children,
}: {
  readonly group: MetaGroup;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <>
      <tr className={styles.grp}>
        <td colSpan={10}>
          <GroupHeading group={group} count={count} />
        </td>
      </tr>
      {children}
    </>
  );
}

/* ---------- by legend ---------- */

function Fact({
  label,
  tip,
  value,
  sub,
}: {
  readonly label: string;
  readonly tip?: string;
  readonly value: ReactNode;
  readonly sub: string;
}) {
  return (
    <div>
      <dt>
        {label}
        {tip !== undefined ? <InfoTip label={label} text={tip} /> : null}
      </dt>
      <dd className={styles.num}>
        {value}
        <small>{sub}</small>
      </dd>
    </div>
  );
}

function orderValue(
  row: MetaTierRow,
  record: MetaRecord,
): { readonly value: ReactNode; readonly sub: string } {
  if (!row.orderTracked) {
    return { value: "–", sub: "not tracked yet" };
  }
  if (record.games < META_MIN_GAMES) {
    return {
      value: "–",
      sub: `${number(record.games)} ${plural(record.games, "game")}`,
    };
  }
  return {
    value: (
      <span className={toneClass(tone(record.wins, record.games))}>
        {formatPercent(record.wins / record.games)}
      </span>
    ),
    sub: `${number(record.games)} ${plural(record.games, "game")}`,
  };
}

function DetailLoading() {
  return (
    <div className={styles.detailLoading} aria-busy="true" data-testid="stats-detail-loading">
      <p className={styles.srOnly} role="status">
        Loading Legend details…
      </p>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className={styles.panelbox} aria-hidden="true">
          <div className={styles.skRow}>
            <span className={styles.sk} style={{ width: 36, height: 50 }} />
            <span className={styles.skFill}>
              <span className={styles.sk} style={{ width: 120 + index * 24, height: 14 }} />
            </span>
            <span className={styles.sk} style={{ width: 80, height: 14 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function DetailError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <div className={styles.inlineError} role="alert" data-testid="stats-detail-error">
      <span>Couldn&apos;t load the deck details. The rest of the page is up to date.</span>
      <button
        type="button"
        className="btn btn-secondary"
        data-testid="stats-detail-retry"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

function NotTracked() {
  return (
    <div className={styles.inline} data-testid="stats-not-tracked">
      <span>
        Not tracked yet. Matches played before December 22 didn&apos;t save lists or hands. New
        matches fill this in.
      </span>
    </div>
  );
}

function FewMessage({ games }: { readonly games: number }) {
  return (
    <div className={styles.inline} data-testid="stats-few-message">
      <span>
        {games} of {META_MIN_GAMES} games. Cards, hands and decks show up after that.
      </span>
    </div>
  );
}

function CardGridCard({ card, lists }: { readonly card: MetaCard; readonly lists: number }) {
  const totalCopies = card.copies[0] + card.copies[1] + card.copies[2] || 1;
  const max = Math.max(card.copies[0], card.copies[1], card.copies[2], 1);
  const shares = card.copies.map((count) => count / totalCopies);
  return (
    <div className={`${styles.mu} ${styles.muStatic}`} data-testid="stats-card-item">
      <span className={styles.art}>
        <Chip name={card.card} className={styles.artFrame} sizes="96px" />
        <span className={styles.inc}>
          <b>{formatPercent(lists === 0 ? 0 : card.lists / lists, 0)}</b> of decks
        </span>
      </span>
      <span className={styles.b} data-testid="stats-tile-body">
        <span className={styles.t}>
          <span data-testid="stats-tile-title">{displayCardName(card.card)}</span>
        </span>
        <span
          className={styles.copies}
          role="img"
          aria-label={`1 copy ${formatPercent(shares[0] ?? 0, 0)}, 2 copies ${formatPercent(shares[1] ?? 0, 0)}, 3 copies ${formatPercent(shares[2] ?? 0, 0)}`}
        >
          {card.copies.map((count, index) => (
            <i
              key={index}
              className={count === max ? styles.top : undefined}
              style={{ height: `${Math.max(2, (count / totalCopies) * 100)}%` }}
            />
          ))}
        </span>
        <span className={`${styles.cl} ${styles.num}`}>
          <span>1</span>
          <span>2</span>
          <span>3</span>
        </span>
      </span>
    </div>
  );
}

function BattlefieldCard({ card, lists }: { readonly card: string; readonly lists: number }) {
  return (
    <div className={`${styles.mu} ${styles.muStatic}`} data-testid="stats-battlefield-item">
      <span className={styles.art}>
        <Chip name={card} className={styles.artFrame} sizes="96px" landscape />
        <span className={styles.inc}>
          <b>{formatPercent(lists, 0)}</b> of decks
        </span>
      </span>
      <span className={styles.b} data-testid="stats-tile-body">
        <span className={styles.t}>
          <span data-testid="stats-tile-title">{displayCardName(card)}</span>
        </span>
      </span>
    </div>
  );
}

function HandPanel({
  title,
  subtitle,
  cards,
  tracked,
  positive,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly cards: readonly {
    readonly card: string;
    readonly opening: number;
    readonly kept: number;
  }[];
  readonly tracked: number;
  readonly positive: boolean;
}) {
  return (
    <div className={`${styles.panelbox} ${styles.hand}`}>
      <h4>{title}</h4>
      <p className={styles.note}>{subtitle}</p>
      {cards.length === 0 ? (
        <p className={styles.note} style={{ marginTop: 12 }}>
          No cards moved this way.
        </p>
      ) : (
        <div className={styles.hrow}>
          {cards.map((entry) => {
            const share = tracked === 0 ? 0 : entry.opening / tracked;
            const delta = tracked === 0 ? 0 : (entry.kept - entry.opening) / tracked;
            const points = Math.round(Math.abs(delta) * 100);
            return (
              <figure key={entry.card}>
                <Chip name={entry.card} className={styles.handArt} sizes="72px" />
                <span className={styles.num}>{formatPercent(share, 0)}</span>
                <br />
                <span className={`${styles.num} ${positive ? styles.up : styles.down}`}>
                  {delta >= 0 ? "+" : "−"}
                  {points}
                </span>
                <figcaption className={styles.srOnly}>{entry.card}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DeckPanel({
  index,
  legend,
  deck,
}: {
  readonly index: number;
  readonly legend: string;
  readonly deck: MetaPopularDeck;
}) {
  const entries: { readonly card: string; readonly copies: number }[] = [];
  if (!deck.main.some((entry) => entry.card === deck.champion)) {
    entries.push({ card: deck.champion, copies: 1 });
  }
  for (const entry of deck.main) entries.push(entry);
  const title = `Deck ${index + 1}`;
  return (
    <div className={`${styles.panelbox} ${styles.deck}`} data-testid="stats-popular-deck">
      <div className={styles.dh}>
        <p>
          <b>{title}</b>
          {deck.games >= META_MIN_GAMES ? (
            <span>
              <span className={`${styles.num} ${toneClass(tone(deck.wins, deck.games))}`}>
                {formatPercent(deck.wins / deck.games)}
              </span>{" "}
              win rate
            </span>
          ) : (
            <span className={styles.muted}>
              <span className={styles.num}>{deck.games}</span> of {META_MIN_GAMES} games
            </span>
          )}
          <span className={styles.muted}>
            <span className={styles.num}>{number(deck.games)}</span> games
          </span>
          <span className={styles.muted}>
            <span className={styles.num}>{number(deck.players)}</span> players
          </span>
        </p>
        <Link
          href={deckBuilderHref(legend, deck)}
          className="btn btn-ghost"
          data-testid="stats-open-deck"
        >
          Open in deck builder
        </Link>
      </div>
      <div className={styles.dcards} tabIndex={0} aria-label={`${title} cards`}>
        {entries.map((entry) => (
          <span key={entry.card} title={entry.card}>
            <Chip name={entry.card} className={styles.deckArt} sizes="44px" />
            <b>{entry.copies}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function DeckSections({
  legend,
  row,
  detail,
}: {
  readonly legend: string;
  readonly row: MetaTierRow;
  readonly detail: MetaLegendDetail;
}) {
  const [showAllCards, setShowAllCards] = useState(false);
  const few = row.games < META_MIN_GAMES;
  const lists = detail.lists;
  const orderedCards = [...detail.cards].sort(
    (a, b) => b.lists - a.lists || b.totalCopies - a.totalCopies || compareText(a.card, b.card),
  );
  const visibleCards = showAllCards ? orderedCards : orderedCards.slice(0, 12);

  let cardsBody: ReactNode;
  if (few) {
    cardsBody = <FewMessage games={row.games} />;
  } else if (lists === 0) {
    cardsBody = <NotTracked />;
  } else if (lists < META_MIN_GAMES) {
    cardsBody = (
      <div className={styles.inline}>
        <span>
          {lists} of {META_MIN_GAMES} lists. Card shares show up after that.
        </span>
      </div>
    );
  } else {
    cardsBody = (
      <>
        <div className={`${styles.grid} ${styles.cardsGrid}`} data-testid="stats-cards-grid">
          {visibleCards.map((card) => (
            <CardGridCard key={card.card} card={card} lists={lists} />
          ))}
        </div>
        {orderedCards.length > 12 ? (
          <div className={styles.more}>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="stats-cards-more"
              onClick={() => setShowAllCards((value) => !value)}
            >
              {showAllCards ? "Show fewer" : `Show all ${orderedCards.length}`}
            </button>
          </div>
        ) : null}
      </>
    );
  }

  let fieldsBody: ReactNode = null;
  if (!few) {
    if (lists === 0) {
      fieldsBody = <NotTracked />;
    } else if (lists < META_MIN_GAMES) {
      fieldsBody = (
        <div className={styles.inline}>
          <span>
            {lists} of {META_MIN_GAMES} lists. Battlefield shares show up after that.
          </span>
        </div>
      );
    } else {
      fieldsBody = (
        <div className={`${styles.grid} ${styles.bfs}`} data-testid="stats-battlefields-grid">
          {detail.battlefields.map((entry) => (
            <BattlefieldCard key={entry.card} card={entry.card} lists={entry.lists / lists} />
          ))}
        </div>
      );
    }
  }

  let handBody: ReactNode;
  if (few) {
    handBody = <FewMessage games={row.games} />;
  } else if (detail.hands.tracked === 0) {
    handBody = <NotTracked />;
  } else if (detail.hands.tracked < META_MIN_GAMES) {
    handBody = (
      <div className={styles.inline}>
        <span>
          {detail.hands.tracked} of {META_MIN_GAMES} hands. Opening-hand shares show up after that.
        </span>
      </div>
    );
  } else {
    const tracked = detail.hands.tracked;
    const scored = detail.hands.cards.map((entry) => {
      const delta = (entry.kept - entry.opening) / tracked;
      const returnDelta = (entry.returned - entry.opening) / tracked;
      return { entry, delta, returnDelta };
    });
    const keptCards = scored
      .filter((item) => item.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 4)
      .map((item) => item.entry);
    const returnedCards = scored
      .filter((item) => item.returnDelta > 0)
      .sort((a, b) => b.returnDelta - a.returnDelta)
      .slice(0, 4)
      .map((item) => item.entry);
    handBody = (
      <div className={styles.hands} data-testid="stats-hands">
        <HandPanel
          title="Usually kept"
          subtitle="The mulligan makes these more common."
          cards={keptCards}
          tracked={tracked}
          positive
        />
        <HandPanel
          title="Usually returned"
          subtitle="The mulligan makes these less common."
          cards={returnedCards}
          tracked={tracked}
          positive={false}
        />
      </div>
    );
  }

  let decksBody: ReactNode;
  if (few) {
    decksBody = <FewMessage games={row.games} />;
  } else if (lists === 0) {
    decksBody = <NotTracked />;
  } else if (detail.popularDecks.length === 0) {
    decksBody = (
      <div className={styles.inline}>
        <span>No popular lists yet. A list shows here once 3 or more players use it.</span>
      </div>
    );
  } else {
    decksBody = (
      <>
        <p className={styles.note} style={{ marginBottom: 8 }}>
          Lists used by 3 or more people, without player names.
        </p>
        {detail.popularDecks.map((deck, index) => (
          <DeckPanel key={index} index={index} legend={legend} deck={deck} />
        ))}
      </>
    );
  }

  return (
    <>
      <section
        className={styles.sec}
        aria-labelledby="stats-cards-title"
        data-testid="stats-cards-section"
      >
        <div className={styles.sech}>
          <h3 id="stats-cards-title">Cards in the deck</h3>
          {!few && lists >= META_MIN_GAMES ? (
            <p className={styles.note}>
              Share of lists that run the card. The bars show how many copies those lists use.
            </p>
          ) : null}
        </div>
        {cardsBody}
      </section>

      {!few && fieldsBody !== null ? (
        <section
          className={styles.sec}
          aria-labelledby="stats-bfs-title"
          data-testid="stats-battlefields-section"
        >
          <div className={styles.sech}>
            <h3 id="stats-bfs-title">Battlefields</h3>
          </div>
          {fieldsBody}
        </section>
      ) : null}

      <section
        className={styles.sec}
        aria-labelledby="stats-hands-title"
        data-testid="stats-hands-section"
      >
        <div className={styles.sech}>
          <h3 id="stats-hands-title">Opening hand</h3>
          {!few && detail.hands.tracked >= META_MIN_GAMES ? (
            <p className={styles.note}>
              Share of opening hands with the card, and how many points the mulligan moved it.
            </p>
          ) : null}
        </div>
        {handBody}
      </section>

      <section
        className={styles.sec}
        aria-labelledby="stats-decks-title"
        data-testid="stats-decks-section"
      >
        <div className={styles.sech}>
          <h3 id="stats-decks-title">Popular decks</h3>
        </div>
        {decksBody}
      </section>
    </>
  );
}

function MatchupStrip({ row }: { readonly row: MetaMatchupRow }) {
  if (row.group === "few") {
    return (
      <span className={styles.ord}>
        <span>
          <em>1st</em>–
        </span>
        <span>
          <em>2nd</em>–
        </span>
      </span>
    );
  }
  if (!row.orderTracked) {
    return <span className={styles.ordMissing}>Not tracked yet</span>;
  }
  const half = (record: MetaRecord, label: string) => {
    const tracked = record.games >= META_MIN_GAMES;
    return (
      <span
        style={{
          background: tracked
            ? cellHeatBackground(record.wins, record.games)
            : "var(--color-surface-2)",
        }}
      >
        <em>{label}</em>
        {tracked ? formatPercent(record.wins / record.games, 0) : "–"}
      </span>
    );
  };
  return (
    <span className={styles.ord}>
      {half(row.first, "1st")}
      {half(row.second, "2nd")}
    </span>
  );
}

function MatchupsSection({
  overview,
  legend,
  row,
  onOpenLegend,
}: {
  readonly overview: MetaOverview;
  readonly legend: string;
  readonly row: MetaTierRow;
  readonly onOpenLegend: (legend: string) => void;
}) {
  const [groupFilter, setGroupFilter] = useState<MetaGroup | "">("");
  const [showAll, setShowAll] = useState(false);
  const ops = matchupRows(legend, overview.cells);
  const mirror = findMirror(overview.mirrors, legend);
  const counts = Object.fromEntries(
    (["fav", "even", "unf", "few"] as const).map((group) => [
      group,
      ops.filter((entry) => entry.group === group).length,
    ]),
  ) as Record<MetaGroup, number>;
  const selected = groupFilter === "" ? ops : ops.filter((entry) => entry.group === groupFilter);
  const visible = showAll ? selected : selected.slice(0, 11);
  const { name } = splitLegendName(legend);
  const { name: rowName } = splitLegendName(row.legend);

  let body: ReactNode;
  if (ops.length === 0) {
    body = (
      <div className={styles.inline}>
        <span>
          No matchups yet. {name || rowName} has only played mirror matches in this period.
        </span>
      </div>
    );
  } else {
    const mirrorFirst = mirror === undefined ? null : mirrorFirstWinRate(mirror);
    const mirrorSecond = mirror === undefined ? null : mirrorSecondWinRate(mirror);
    body = (
      <>
        <div className={styles.chips}>
          {(["fav", "even", "unf", "few"] as const)
            .filter((group) => counts[group] > 0)
            .map((group) => (
              <button
                key={group}
                type="button"
                className={styles.fchip}
                aria-pressed={groupFilter === group}
                data-testid={`stats-matchup-group-${group}`}
                onClick={() => setGroupFilter((current) => (current === group ? "" : group))}
              >
                <span
                  className={cx(
                    styles.dot,
                    group === "fav" && styles.dotFav,
                    group === "unf" && styles.dotUnf,
                    group === "few" && styles.dotFew,
                  )}
                />
                {group === "few" ? "Under 20 games" : META_GROUP_LABELS[group]}{" "}
                <span className={`${styles.num} ${styles.muted}`}>{counts[group]}</span>
              </button>
            ))}
        </div>
        <div className={styles.grid}>
          {groupFilter === "" && mirror !== undefined && mirror.matches > 0 ? (
            <div className={`${styles.mu} ${styles.muMirror}`} data-testid="stats-mirror-card">
              <span className={styles.art}>
                <Chip name={legend} className={styles.artFrame} sizes="96px" />
              </span>
              <span className={`${styles.ord} ${styles.hatch}`}>
                <span>
                  <em>1st</em>
                  {formatPercent(mirrorFirst, 0)}
                </span>
                <span>
                  <em>2nd</em>
                  {formatPercent(mirrorSecond, 0)}
                </span>
              </span>
              <span className={styles.b} data-testid="stats-tile-body">
                <span className={styles.t}>
                  <span data-testid="stats-tile-title">Mirror</span>
                </span>
                <span className={styles.s}>
                  <span>{mirror.medianTurns === null ? "" : `${mirror.medianTurns} turns`}</span>
                  <span className={styles.num}>{number(mirror.matches)}</span>
                </span>
              </span>
            </div>
          ) : null}
          {visible.map((entry) => {
            const few = entry.group === "few";
            const { name: opponentName } = splitLegendName(entry.opponent);
            const label = `${entry.opponent}: ${
              few
                ? `${entry.games} games, not enough for a win rate`
                : `${formatPercent(entry.winRate, 0)} win rate over ${entry.games} games`
            }`;
            return (
              <button
                key={entry.opponent}
                type="button"
                className={`${styles.mu} ${few ? styles.muFew : ""}`}
                aria-label={label}
                data-testid="stats-matchup-card"
                data-legend={entry.opponent}
                onClick={() => onOpenLegend(entry.opponent)}
              >
                <span className={styles.art}>
                  <Chip name={entry.opponent} className={styles.artFrame} sizes="96px" />
                </span>
                <MatchupStrip row={entry} />
                <span className={styles.b}>
                  <span className={styles.t}>
                    <span data-testid="stats-matchup-name">{opponentName}</span>
                    <span className={`${styles.num} ${few ? styles.muted : toneClass(entry.tone)}`}>
                      {few ? "–" : formatPercent(entry.winRate, 0)}
                    </span>
                  </span>
                  <span className={styles.s}>
                    <span>{entry.medianTurns === null ? "" : `${entry.medianTurns} turns`}</span>
                    <span className={styles.num}>
                      {number(entry.games)}
                      {few ? " of 20" : ""}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {selected.length > 11 ? (
          <div className={styles.more}>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="stats-matchups-more"
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Show fewer" : `Show all ${selected.length}`}
            </button>
            {showAll ? null : <span className={styles.note}>Showing the 11 most played.</span>}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <section
      className={styles.sec}
      aria-labelledby="stats-matchups-title"
      data-testid="stats-matchups-section"
    >
      <div className={styles.sech}>
        <h3 id="stats-matchups-title">
          Matchups
          <InfoTip
            label="Matchups"
            text="1st and 2nd are this Legend’s win rate when it plays first or second. Opponents under 20 games show no win rate."
          />
        </h3>
        <p className={styles.note}>
          How this Legend does against each opponent. Select one to open it.
        </p>
      </div>
      {body}
    </section>
  );
}

export interface LegendViewProps {
  readonly overview: MetaOverview;
  readonly row: MetaTierRow;
  readonly rows: readonly MetaTierRow[];
  readonly detail: MetaLegendDetail | null;
  readonly detailError: boolean;
  readonly onLegendChange: (legend: string) => void;
  readonly onOpenLegend: (legend: string) => void;
  readonly onRetryDetail: () => void;
}

export function LegendView({
  overview,
  row,
  rows,
  detail,
  detailError,
  onLegendChange,
  onOpenLegend,
  onRetryDetail,
}: LegendViewProps) {
  const legend = row.legend;
  const { name, epithet } = splitLegendName(legend);
  const few = row.games < META_MIN_GAMES;
  const pickerRows = [...rows].sort((a, b) => {
    const aParts = splitLegendName(a.legend);
    const bParts = splitLegendName(b.legend);
    return (
      compareText(aParts.name, bParts.name) ||
      compareText(aParts.epithet, bParts.epithet) ||
      compareText(a.legend, b.legend)
    );
  });

  const first = orderValue(row, row.first);
  const second = orderValue(row, row.second);
  let handsKept: { readonly value: ReactNode; readonly sub: string };
  if (detail === null) {
    handsKept = { value: "–", sub: detailError ? "unavailable" : "loading" };
  } else if (detail.hands.tracked === 0) {
    handsKept = { value: "–", sub: "not tracked yet" };
  } else if (few || detail.hands.tracked < META_MIN_GAMES) {
    handsKept = { value: "–", sub: `${detail.hands.tracked} of ${META_MIN_GAMES} hands` };
  } else {
    handsKept = {
      value: formatPercent(detail.hands.keptAll / detail.hands.tracked, 0),
      sub: "no card returned",
    };
  }

  return (
    <div className={styles.lp} data-testid="stats-legend-view">
      <aside className={styles.lside}>
        <label className="form-field">
          <span className={styles.note}>Choose a Legend</span>
          <select
            className="select"
            value={legend}
            data-testid="stats-legend-select"
            onChange={(event) => onLegendChange(event.target.value)}
          >
            {pickerRows.map((entry) => {
              const parts = splitLegendName(entry.legend);
              return (
                <option key={entry.legend} value={entry.legend}>
                  {parts.name}
                  {parts.epithet === "" ? "" : ` · ${parts.epithet}`}
                </option>
              );
            })}
          </select>
        </label>
        <div className={styles.lhero} data-testid="stats-legend-hero">
          <Chip name={legend} className={styles.heroFrame} sizes="160px" />
          <div>
            <h2>{name}</h2>
            <p className={styles.muted}>
              {epithet}
              <Pips legend={legend} />
            </p>
          </div>
        </div>
        <dl className={styles.facts}>
          {few ? (
            <Fact
              label="Win rate"
              value={
                <span className={styles.muted}>
                  {row.games} of {META_MIN_GAMES}
                </span>
              }
              sub="games to show a win rate"
            />
          ) : (
            <Fact
              label="Win rate"
              value={<span className={toneClass(row.tone)}>{formatPercent(row.winRate)}</span>}
              sub={formatMargin(row.margin)}
              tip="Wins divided by games. The number after ± is how far the real value may be, with 95% confidence. Mirror matches don’t count."
            />
          )}
          <Fact
            label="Adjusted"
            value={few ? "–" : formatPercent(row.adjusted)}
            sub={few ? "needs 20 games" : "if everyone met everyone"}
            tip="The win rate this Legend would have if it faced every opponent as often as people really play them."
          />
          <Fact label="Going 1st" value={first.value} sub={first.sub} />
          <Fact label="Going 2nd" value={second.value} sub={second.sub} />
          <Fact label="Play rate" value={formatPercent(row.playRate)} sub="of decks you face" />
          <Fact
            label="Games"
            value={number(row.games)}
            sub={`${number(row.players)} ${plural(row.players, "player")}`}
          />
          <Fact
            label="Match length"
            value={row.medianTurns === null ? "–" : `${row.medianTurns} turns`}
            sub={row.medianTurns === null ? "not tracked yet" : "median, both players"}
          />
          <Fact
            label="Opening hands kept"
            value={handsKept.value}
            sub={handsKept.sub}
            tip="Share of tracked opening hands where the player kept the whole hand without returning a card."
          />
        </dl>
      </aside>
      <div style={{ minWidth: 0 }}>
        <MatchupsSection
          key={legend}
          overview={overview}
          legend={legend}
          row={row}
          onOpenLegend={onOpenLegend}
        />
        {detailError ? (
          <section className={styles.sec}>
            <DetailError onRetry={onRetryDetail} />
          </section>
        ) : detail === null ? (
          <section className={styles.sec}>
            <DetailLoading />
          </section>
        ) : (
          <DeckSections legend={legend} row={row} detail={detail} />
        )}
      </div>
    </div>
  );
}

/* ---------- matchups ---------- */

function ToneSpan({
  wins,
  games,
  digits = 0,
}: {
  readonly wins: number;
  readonly games: number;
  readonly digits?: number;
}) {
  if (games < META_MIN_GAMES) {
    return <b className={styles.muted}>–</b>;
  }
  return (
    <b className={`${styles.num} ${toneClass(tone(wins, games))}`}>
      {formatPercent(wins / games, digits)}
    </b>
  );
}

export function MatchupsView({
  overview,
  rows,
  legend,
  onLegendChange,
  onOpenLegend,
  onSeeAllTime,
}: {
  readonly overview: MetaOverview;
  readonly rows: readonly MetaTierRow[];
  readonly legend: string | null;
  readonly onLegendChange: (legend: string) => void;
  readonly onOpenLegend: (legend: string) => void;
  readonly onSeeAllTime: () => void;
}) {
  const top = topLegends(rows, 12);
  if (top.length < 2) {
    return (
      <div className={`${styles.panelbox} ${styles.empty}`} data-testid="stats-matchups-too-few">
        <h2>Not enough Legends to compare</h2>
        <p>The grid needs at least two different Legends in this period.</p>
        <div className={styles.acts}>
          <button type="button" className="btn btn-secondary" onClick={onSeeAllTime}>
            See all time
          </button>
        </div>
      </div>
    );
  }

  const selectedLegend =
    legend !== null && top.some((row) => row.legend === legend) ? legend : top[0]!.legend;
  const selectedRow = rows.find((row) => row.legend === selectedLegend) ?? top[0]!;
  const pickerRows = [...rows].sort((a, b) => {
    const aParts = splitLegendName(a.legend);
    const bParts = splitLegendName(b.legend);
    return compareText(aParts.name, bParts.name) || compareText(a.legend, b.legend);
  });

  const keySwatch = (wins: number, games: number) => (
    <i className={styles.sw} style={{ background: cellHeatBackground(wins, games) }} />
  );

  const matrixCells = top.flatMap((row) =>
    top
      .filter((column) => column.legend !== row.legend)
      .map((column) => findCell(overview.cells, row.legend, column.legend))
      .filter((cell): cell is NonNullable<typeof cell> => cell !== undefined && cell.games > 0),
  );
  const orderMissingCount = matrixCells.filter(
    (cell) => cell.first.games + cell.second.games === 0,
  ).length;
  const allOrderMissing = matrixCells.length > 0 && orderMissingCount === matrixCells.length;

  const desk = (
    <>
      <p className={`${styles.note} ${styles.mxNote}`}>
        Read across: the row Legend’s win rate against each column. Below it, going 1st / going 2nd
        and the number of games.
      </p>
      <div className={styles.key} aria-hidden="true">
        <span>{keySwatch(7, 10)}Wins more</span>
        <span>
          <i className={styles.sw} style={{ background: "var(--color-surface-2)" }} />
          Near 50%
        </span>
        <span>{keySwatch(3, 10)}Loses more</span>
        <span>
          <i className={`${styles.sw} ${styles.hatch}`} />
          Mirror
        </span>
        <span>– Under 20 games</span>
      </div>
      {allOrderMissing ? (
        <p className={`${styles.note} ${styles.mxOrderNote}`} data-testid="stats-matrix-order-note">
          Going 1st / 2nd not tracked yet for these matches.
        </p>
      ) : null}
      <div
        className={styles.mx}
        tabIndex={0}
        aria-label="Matchup grid, scrolls sideways"
        data-testid="stats-matchup-grid"
      >
        <table>
          <caption className={styles.srOnly}>
            Win rate of the row Legend against the column Legend
          </caption>
          <thead>
            <tr>
              <th scope="col" className={styles.rh}>
                <span className={styles.srOnly}>Legend</span>
              </th>
              {top.map((column) => {
                const parts = splitLegendName(column.legend);
                return (
                  <th key={column.legend} scope="col" title={column.legend}>
                    <Chip name={column.legend} className={styles.thumbFrame} sizes="36px" />
                    {parts.name}
                  </th>
                );
              })}
              <th scope="col">vs top {top.length}</th>
            </tr>
          </thead>
          <tbody>
            {top.map((row) => {
              const parts = splitLegendName(row.legend);
              let vsGames = 0;
              let vsWins = 0;
              const cells = top.map((column) => {
                if (column.legend === row.legend) {
                  return (
                    <td key={column.legend} className={styles.hatch}>
                      <span className={styles.o}>Mirror</span>
                      {(() => {
                        const mirror = findMirror(overview.mirrors, row.legend);
                        if (mirror === undefined || mirror.matches === 0) {
                          return <span className={`${styles.n} ${styles.num}`}>0</span>;
                        }
                        return (
                          <>
                            {mirror.matches >= META_MIN_GAMES ? (
                              mirror.first.games === 0 ? (
                                allOrderMissing ? null : (
                                  <span className={`${styles.o} ${styles.num}`}>– / –</span>
                                )
                              ) : mirrorFirstWinRate(mirror) === null ? (
                                <span className={`${styles.o} ${styles.num}`}>1st –</span>
                              ) : (
                                <span className={`${styles.o} ${styles.num}`}>
                                  1st {formatPercent(mirrorFirstWinRate(mirror), 0)}
                                </span>
                              )
                            ) : null}
                            <span className={`${styles.n} ${styles.num}`}>
                              {number(mirror.matches)}
                            </span>
                          </>
                        );
                      })()}
                    </td>
                  );
                }
                const cell = findCell(overview.cells, row.legend, column.legend);
                const games = cell?.games ?? 0;
                const wins = cell?.wins ?? 0;
                vsGames += games;
                vsWins += wins;
                if (games < META_MIN_GAMES) {
                  return (
                    <td key={column.legend} className={styles.few} data-testid="stats-matrix-cell">
                      <b>–</b>
                      <span className={`${styles.n} ${styles.num}`}>{games} of 20</span>
                    </td>
                  );
                }
                const orderTracked = cell !== undefined && cell.first.games + cell.second.games > 0;
                return (
                  <td
                    key={column.legend}
                    style={{ background: cellHeatBackground(wins, games) }}
                    data-testid="stats-matrix-cell"
                    data-legend={column.legend}
                  >
                    <b className={styles.num}>{formatPercent(wins / games, 0)}</b>
                    {!orderTracked || cell === undefined ? (
                      allOrderMissing ? null : (
                        <span className={`${styles.o} ${styles.num}`}>– / –</span>
                      )
                    ) : cell.first.games < META_MIN_GAMES &&
                      cell.second.games < META_MIN_GAMES ? null : (
                      <span className={`${styles.o} ${styles.num}`} title="Going 1st / going 2nd">
                        {cell.first.games < META_MIN_GAMES
                          ? "–"
                          : formatPercent(cell.first.wins / cell.first.games, 0).slice(0, -1)}{" "}
                        /{" "}
                        {cell.second.games < META_MIN_GAMES
                          ? "–"
                          : formatPercent(cell.second.wins / cell.second.games, 0).slice(0, -1)}
                      </span>
                    )}
                    <span className={`${styles.n} ${styles.num}`}>{number(games)}</span>
                  </td>
                );
              });
              return (
                <tr key={row.legend}>
                  <th scope="row" className={styles.rh}>
                    <button
                      type="button"
                      aria-label={row.legend}
                      data-testid="stats-matrix-row-button"
                      onClick={() => onOpenLegend(row.legend)}
                    >
                      <Chip name={row.legend} className={styles.thumbFrame} sizes="36px" />
                      <span>{parts.name}</span>
                    </button>
                  </th>
                  {cells}
                  <td className={styles.vs} data-testid="stats-matrix-vs">
                    <ToneSpan wins={vsWins} games={vsGames} />
                    <span className={`${styles.n} ${styles.num} ${styles.muted}`}>
                      {number(vsGames)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );

  const ops = top.filter((row) => row.legend !== selectedLegend);
  const phone = (
    <div className={styles.mp} data-testid="stats-matchup-phone">
      <label className="form-field">
        <span className={styles.note}>Your Legend</span>
        <select
          className="select"
          value={selectedLegend}
          data-testid="stats-matchup-legend-select"
          onChange={(event) => onLegendChange(event.target.value)}
        >
          {pickerRows.map((entry) => {
            const parts = splitLegendName(entry.legend);
            return (
              <option key={entry.legend} value={entry.legend}>
                {parts.name}
                {parts.epithet === "" ? "" : ` · ${parts.epithet}`}
              </option>
            );
          })}
        </select>
      </label>
      <p className={`${styles.note} ${styles.mpNote}`}>
        {splitLegendName(selectedRow.legend).name} against the {ops.length} most played Legends.
      </p>
      <div className={styles.panelbox}>
        {ops.map((entry) => {
          const cell = findCell(overview.cells, selectedLegend, entry.legend);
          const games = cell?.games ?? 0;
          const wins = cell?.wins ?? 0;
          const few = games < META_MIN_GAMES;
          const orderTracked = cell !== undefined && cell.first.games + cell.second.games > 0;
          const record = cell === undefined ? { games: 0, wins: 0 } : { games, wins };
          const rowForBar: MetaTierRow = {
            legend: selectedLegend,
            source: entry.source,
            games: record.games,
            wins: record.wins,
            mirrors: 0,
            players: 0,
            first: cell?.first ?? { games: 0, wins: 0 },
            second: cell?.second ?? { games: 0, wins: 0 },
            medianTurns: cell?.medianTurns ?? null,
            winRate: few ? null : wins / games,
            rawWinRate: games === 0 ? 0 : wins / games,
            margin: marginOfError(wins, games),
            group: metaGroup(wins, games),
            tone: tone(wins, games),
            adjusted: null,
            playRate: 0,
            orderTracked,
          };
          const firstPct =
            cell !== undefined && cell.first.games >= META_MIN_GAMES
              ? formatPercent(cell.first.wins / cell.first.games, 0)
              : "–";
          const secondPct =
            cell !== undefined && cell.second.games >= META_MIN_GAMES
              ? formatPercent(cell.second.wins / cell.second.games, 0)
              : "–";
          return (
            <div key={entry.legend} className={styles.mprow} data-testid="stats-matchup-phone-row">
              <Chip name={entry.legend} className={styles.thumbFrame} sizes="36px" />
              <span>
                <b style={{ fontWeight: 600 }}>{splitLegendName(entry.legend).name}</b>
                <span className={`${styles.sub} ${styles.num}`}>
                  {few
                    ? `${games} of 20 games`
                    : `${orderTracked ? `1st ${firstPct} · 2nd ${secondPct} · ` : "Not tracked yet · "}${number(games)} games`}
                </span>
                {few ? null : <IntervalBar row={rowForBar} />}
              </span>
              <span className={`${styles.r} ${styles.num}`}>
                {few ? (
                  <b className={styles.muted}>–</b>
                ) : (
                  <b className={toneClass(tone(wins, games))}>{formatPercent(wins / games, 0)}</b>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {desk}
      {phone}
    </>
  );
}

/* ---------- invalid filters (RSC) ---------- */

export function StatsInvalidFilters({ message }: { readonly message: string }) {
  return (
    <div data-testid="stats-invalid-filters">
      <header className={styles.head}>
        <div className={styles.headIntro}>
          <h1>Meta stats</h1>
          <p>What people play, what wins, and how much the sample really tells you.</p>
        </div>
      </header>
      <section className={styles.errorState} role="alert" aria-labelledby="stats-invalid-title">
        <h2 id="stats-invalid-title">Check your filters</h2>
        <p>{message}</p>
        <div className={styles.errorActions}>
          <Link href="/stats" className="btn btn-primary" data-testid="stats-invalid-reset">
            Reset filters
          </Link>
        </div>
      </section>
    </div>
  );
}
