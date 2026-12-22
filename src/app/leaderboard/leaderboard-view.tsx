"use client";

/**
 * Pódio de `/leaderboard` (#1300): apresentação do payload público. Os três
 * primeiros com a arte da Legend, o seu cartão e a lista do 4º ao 100º. As
 * regras de posição e texto ficam em `leaderboard-board` e `leaderboard-text`.
 */
import { ChevronDown, ChevronUp, Play, Trophy, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { layoutBoard, TOP_ROWS, type BoardRow } from "./leaderboard-board";
import { LeaderboardHeader } from "./leaderboard-header";
import {
  endsInLabel,
  formatNumber,
  lastMatchLabel,
  legendOptions,
  legendParts,
  loadedAtLabel,
  monthAfter,
  monthName,
  nextUp,
  pointsWord,
  previousSeason,
  rankBar,
  winRate,
} from "./leaderboard-text";
import styles from "./leaderboard.module.css";

/** Arte das Legends por nome canônico (vem do catálogo, no servidor). */
export type LegendArt = Readonly<Record<string, string>>;

const PLAY_RANKED = "/online?mode=ranked";

const cx = (...classes: readonly (string | false | undefined)[]) =>
  classes.filter(Boolean).join(" ") || undefined;

const count = (value: number, noun: string) =>
  `${formatNumber(value)} ${value === 1 ? noun : `${noun}s`}`;

function Art({
  src,
  alt,
  sizes,
  eager = false,
}: {
  readonly src: string;
  readonly alt: string;
  readonly sizes: string;
  readonly eager?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      quality={90}
      loading={eager ? "eager" : "lazy"}
      onError={() => setFailed(src)}
    />
  );
}

function Medal({ position }: { readonly position: number }) {
  if (position > 3) return <span className={cx("num", styles.pos)}>{position}</span>;
  const label = position === 1 ? "First" : position === 2 ? "Second" : "Third";
  return (
    <span
      className={cx(styles.medal, styles[`m${position}`])}
      role="img"
      aria-label={`${label} place`}
    >
      <span className="num">{position}</span>
    </span>
  );
}

function Thumb({ legend, art }: { readonly legend: string | null; readonly art: LegendArt }) {
  const src = legend === null ? undefined : art[legend];
  if (src === undefined) {
    return (
      <span className={cx(styles.lt, styles.noLegend)}>
        <User aria-hidden="true" size={14} strokeWidth={1.8} />
      </span>
    );
  }
  return (
    <span className={styles.lt}>
      <Art src={src} alt="" sizes="96px" />
    </span>
  );
}

function Winrate({ entry }: { readonly entry: LeaderboardEntry }) {
  return (
    winRate(entry.wins, entry.games) ?? (
      <span className={styles.mut} title="Shows from 10 games">
        –
      </span>
    )
  );
}

function Bar({ rating }: { readonly rating: number }) {
  const bar = rankBar(rating);
  return (
    <span className={styles.bar} role="img" aria-label={bar.label}>
      <i style={{ width: `${bar.percent}%`, background: `var(--color-rank-${bar.tier})` }} />
    </span>
  );
}

function PlayRanked({ disabled }: { readonly disabled: boolean }) {
  const content = (
    <>
      <Play aria-hidden="true" strokeWidth={1.8} />
      Play Ranked
    </>
  );
  return disabled ? (
    <button type="button" className="btn btn-primary" disabled>
      {content}
    </button>
  ) : (
    <Link href={PLAY_RANKED} className="btn btn-primary" data-testid="leaderboard-play">
      {content}
    </Link>
  );
}

function Podium({
  slots,
  art,
  mineId,
}: {
  readonly slots: readonly (BoardRow | null)[];
  readonly art: LegendArt;
  readonly mineId: number | null;
}) {
  return (
    <ol className={styles.podium} data-testid="leaderboard-podium">
      {/* O 1º no meio: 2º, 1º, 3º. */}
      {[1, 0, 2].map((slot) => {
        const row = slots[slot] ?? null;
        const height = styles[`p${slot + 1}`];
        if (row === null) {
          return (
            <li key={slot} className={cx(styles.pd, height, styles.open)} data-testid="podium-slot">
              <span className={styles.pa}>
                <Medal position={slot + 1} />
              </span>
              <span className={styles.pb}>
                <b className={styles.pn}>Open spot</b>
                <span className={styles.note}>No one yet</span>
              </span>
            </li>
          );
        }
        const { entry, position } = row;
        const mine = row.id === mineId;
        const legend = entry.legend === null ? null : legendParts(entry.legend).name;
        const src = entry.legend === null ? undefined : art[entry.legend];
        const tier = rankBar(entry.rating);
        return (
          <li
            key={slot}
            className={cx(styles.pd, height, mine && styles.me)}
            data-testid="podium-slot"
            data-me={mine ? "true" : undefined}
          >
            <span className={styles.pa}>
              {src === undefined ? null : (
                <Art src={src} alt={legend ?? ""} sizes="(max-width: 979px) 33vw, 290px" eager />
              )}
              <Medal position={position} />
            </span>
            <span className={styles.pb}>
              <b className={cx(styles.pn, styles.ell)} title={entry.displayName}>
                {entry.displayName}
              </b>
              <span className={cx(styles.pp, "num")}>{formatNumber(entry.rating)}</span>
              <span className={cx(styles.note, styles.ell)}>
                <span className={styles.pe} title={tier.name}>
                  <RankEmblem tier={tier.tier} size={16} />
                </span>
                <span className={styles.sr}>{tier.name}, </span>
                {legend ?? "—"}
                <span className={cx(styles.wide, "num")}>
                  {" "}
                  · {entry.wins}–{entry.losses}
                </span>
                {mine ? <span className={styles.sr}>, you</span> : null}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function MyCard({
  data,
  art,
  offline,
  onSeason,
}: {
  readonly data: LeaderboardPayload;
  readonly art: LegendArt;
  readonly offline: boolean;
  readonly onSeason: (season: string) => void;
}) {
  const me = data.me;
  const past = data.season !== data.currentSeason;
  const seeCurrent = (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => onSeason(data.currentSeason)}
    >
      See this season
    </button>
  );
  if (me === null) {
    return (
      <div className={cx(styles.mecard, styles.fresh)} data-testid="leaderboard-me">
        <div>
          <span className={styles.nem}>
            <RankEmblem tier="silver" size={44} />
          </span>
          <b>
            {past ? "You didn’t play Ranked that season" : "You haven’t played Ranked this season"}
          </b>
          <p className={styles.note}>
            {past ? "This is the final result." : "Everyone starts at 1,500 points, in Silver."}
          </p>
        </div>
        {past ? seeCurrent : <PlayRanked disabled={offline} />}
      </div>
    );
  }

  const bar = rankBar(me.rating);
  const next = nextUp(data.entries, me, data.ahead);
  return (
    <div className={styles.mecard} data-testid="leaderboard-me">
      <div className={styles.mt}>
        <RankEmblem tier={bar.tier} size={52} />
        <div>
          <p className={styles.note}>{past ? "Your final position" : "Your position"}</p>
          <p className={styles.mpos}>
            <span className="num">#{me.rank}</span> <b>{bar.name}</b>
          </p>
        </div>
        <span className={cx("num", styles.mp)}>{formatNumber(me.rating)}</span>
      </div>
      <div>
        <Bar rating={me.rating} />
        <p className={cx(styles.note, styles.mpn, "num")}>
          <span>{formatNumber(bar.floor)}</span>
          <span>
            {bar.next ? (
              <>
                <b>{bar.next.points}</b> to {bar.next.name}
              </>
            ) : (
              "Top rank"
            )}
          </span>
        </p>
      </div>
      {past ? (
        <div className={styles.nextup}>
          <p>
            Peak <b className="num">{formatNumber(me.peakRating)}</b>, {me.wins}–{me.losses} in{" "}
            {count(me.games, "game")}
            <small className={styles.note}>
              Points went back to 1,500 on {monthAfter(data.season)} 1
            </small>
          </p>
        </div>
      ) : next ? (
        <div className={styles.nextup}>
          <Thumb legend={next.player.legend} art={art} />
          {next.kind === "lead" ? (
            <p>
              You lead by <b className="num">{next.points}</b> {pointsWord(next.points)}
              <small className={styles.note}>{next.player.displayName} is right behind</small>
            </p>
          ) : (
            <p>
              {next.kind === "tied" ? (
                "Tied with"
              ) : (
                <>
                  <b className="num">{next.points}</b> {pointsWord(next.points)} behind
                </>
              )}{" "}
              <b>{next.player.displayName}</b>
              <small className={styles.note}>#{next.player.rank}, the next one to pass</small>
            </p>
          )}
        </div>
      ) : null}
      {past ? seeCurrent : <PlayRanked disabled={offline} />}
    </div>
  );
}

function Row({
  row,
  mine,
  open,
  art,
  past,
  now,
  onToggle,
}: {
  readonly row: BoardRow;
  readonly mine: boolean;
  readonly open: boolean;
  readonly art: LegendArt;
  readonly past: boolean;
  readonly now: number;
  readonly onToggle: () => void;
}) {
  const details = useId();
  const { entry, position } = row;
  const tier = rankBar(entry.rating);
  const legend = entry.legend === null ? null : legendParts(entry.legend);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <li
      className={cx(mine && styles.me)}
      data-testid="leaderboard-row"
      data-me={mine ? "true" : undefined}
    >
      <button
        type="button"
        className={styles.br}
        aria-expanded={open}
        aria-controls={open ? details : undefined}
        onClick={onToggle}
      >
        <Medal position={position} />
        <span className={styles.who}>
          <Thumb legend={entry.legend} art={art} />
          <span>
            <b className={styles.ell} title={entry.displayName}>
              {entry.displayName}
            </b>
            <small className={styles.ell}>{legend?.name ?? "—"}</small>
          </span>
          {mine ? <span className="chip chip-gold">You</span> : null}
        </span>
        <span className={styles.rk} title={tier.name}>
          <RankEmblem tier={tier.tier} size={20} />
          <span>{tier.name}</span>
        </span>
        <span className={cx("num", styles.r, styles.pt)}>{formatNumber(entry.rating)}</span>
        <span className={cx("num", styles.r, styles.c1)}>
          {entry.wins}–{entry.losses}
        </span>
        <span className={cx("num", styles.r, styles.c2)}>
          <Winrate entry={entry} />
        </span>
        <Chevron aria-hidden="true" size={16} strokeWidth={1.8} />
      </button>
      {open ? (
        <dl className={styles.bx} id={details}>
          <div>
            <dt>Peak</dt>
            <dd className="num">{formatNumber(entry.peakRating)}</dd>
          </div>
          <div>
            <dt>Games</dt>
            <dd className="num">{entry.games}</dd>
          </div>
          <div className={styles.c3}>
            <dt>W–L</dt>
            <dd className="num">
              {entry.wins}–{entry.losses}
            </dd>
          </div>
          <div className={styles.c3}>
            <dt>Win rate</dt>
            <dd className="num">
              <Winrate entry={entry} />
            </dd>
          </div>
          <div>
            <dt>Most played</dt>
            <dd>{legend ? [legend.name, legend.epithet].filter(Boolean).join(", ") : "—"}</dd>
          </div>
          <div>
            <dt>Last match</dt>
            <dd>{lastMatchLabel(entry.lastMatchAt, { now, past }) ?? "—"}</dd>
          </div>
        </dl>
      ) : null}
    </li>
  );
}

/** Painel de estado inteiro: ícone, título, texto e ações. */
export function LeaderboardMessage({
  icon,
  title,
  children,
  actions,
  testId,
  alert = false,
}: {
  readonly icon: "cup" | "user";
  readonly title: string;
  readonly children: ReactNode;
  readonly actions: ReactNode;
  readonly testId: string;
  readonly alert?: boolean;
}) {
  const Icon = icon === "cup" ? Trophy : User;
  return (
    <div
      className={cx("panel", styles.empty)}
      role={alert ? "alert" : undefined}
      data-testid={testId}
    >
      <Icon aria-hidden="true" size={34} strokeWidth={1.8} />
      <h2>{title}</h2>
      <p>{children}</p>
      <div className={styles.acts}>{actions}</div>
    </div>
  );
}

export function MissingSeason({
  currentSeason,
  onSeason,
}: {
  readonly currentSeason: string;
  readonly onSeason: (season: string) => void;
}) {
  return (
    <LeaderboardMessage
      icon="cup"
      testId="invalid-season"
      title="That season doesn’t exist"
      actions={
        <button type="button" className="btn btn-secondary" onClick={() => onSeason(currentSeason)}>
          See this season
        </button>
      }
    >
      The link points to a season with no Ranked matches.
    </LeaderboardMessage>
  );
}

export interface LeaderboardViewProps {
  readonly data: LeaderboardPayload;
  readonly art: LegendArt;
  /** Quando os dados chegaram: base do "ends in" e das datas. */
  readonly now: number;
  readonly legend: string;
  readonly search: string;
  /** Hora dos dados quando o navegador está sem internet; null quando online. */
  readonly offlineSince: number | null;
  /** A próxima temporada está a caminho; a tabela atual fica esmaecida. */
  readonly refreshing: boolean;
  /** Temporada escolhida no seletor, enquanto a tabela ainda é a anterior. */
  readonly selectedSeason?: string;
  readonly onSearch: (search: string) => void;
  readonly onLegend: (legend: string) => void;
  readonly onSeason: (season: string) => void;
  readonly onClear: () => void;
}

export function LeaderboardView(props: LeaderboardViewProps) {
  const { data, art, now, legend, search, offlineSince, refreshing, onSeason } = props;
  const [open, setOpen] = useState<number | null>(null);
  const past = data.season !== data.currentSeason;
  const missing = past && data.players === 0;
  const offline = offlineSince !== null;
  const catalogLegends = Object.keys(art);
  const options = missing ? [] : legendOptions(data.entries, legend, catalogLegends);
  // Um slug que não é Legend nenhuma (link quebrado) não filtra nada.
  const filter = options.some((option) => option.slug === legend) ? legend : "";
  const header = (
    <LeaderboardHeader
      titleSeason={missing ? data.currentSeason : data.season}
      summary={
        missing
          ? undefined
          : {
              players: count(data.players, "player"),
              timing: past ? "final result" : endsInLabel(data.season, now),
            }
      }
      season={missing ? data.currentSeason : (props.selectedSeason ?? data.season)}
      seasons={[...new Set([...data.seasons, props.selectedSeason ?? data.season])]
        .sort()
        .reverse()}
      legend={filter}
      legends={options}
      search={search}
      onSearch={props.onSearch}
      onLegend={props.onLegend}
      onSeason={onSeason}
    />
  );

  if (missing) {
    return (
      <>
        {header}
        <MissingSeason currentSeason={data.currentSeason} onSeason={onSeason} />
      </>
    );
  }

  if (data.players === 0) {
    const previous = previousSeason(data.seasons, data.currentSeason);
    return (
      <>
        {header}
        <LeaderboardMessage
          icon="cup"
          testId="leaderboard-empty"
          title="No Ranked matches this season yet"
          actions={
            <>
              <PlayRanked disabled={offline} />
              {previous === null ? null : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onSeason(previous)}
                >
                  See {monthName(previous)}
                </button>
              )}
            </>
          }
        >
          The season started on {monthName(data.season)} 1. The first player to finish a match takes
          first place.
        </LeaderboardMessage>
      </>
    );
  }

  const searching = search.trim() !== "";
  const { podium, rows, mineId, total } = layoutBoard(data.entries, {
    me: data.me,
    ahead: data.ahead,
    legend: filter,
    search,
  });
  // Quantos jogadores o filtro tem: sem filtro, a temporada inteira.
  const everyone = filter === "" && !searching ? data.players : total;
  const wholeSeason = data.entries.length >= data.players;
  const filteredName =
    filter === "" ? null : (options.find((option) => option.slug === filter)?.label ?? null);

  return (
    <>
      {header}
      {offlineSince === null ? null : (
        <p className={styles.banner} role="status">
          You’re offline. This is the last ranking, from {loadedAtLabel(offlineSince, now)}.
        </p>
      )}
      <div
        className={cx(refreshing && styles.rf1)}
        aria-busy={refreshing}
        data-testid="leaderboard-board"
      >
        {podium === null || total === 0 ? null : (
          <div className={styles.btop}>
            <Podium slots={podium} art={art} mineId={mineId} />
            <MyCard data={data} art={art} offline={offline} onSeason={onSeason} />
          </div>
        )}
        {rows.length > 0 ? (
          <ul className={cx("panel", styles.bl)} data-testid="leaderboard-list">
            <li className={styles.bh} aria-hidden="true">
              <span>#</span>
              <span>Player</span>
              <span>Rank</span>
              <span className={styles.r}>Points</span>
              <span className={styles.r}>W–L</span>
              <span className={styles.r}>Win rate</span>
              <span />
            </li>
            {rows.map((row) =>
              row === "gap" ? (
                <li key="gap" className={styles.gap} aria-hidden="true">
                  ···
                </li>
              ) : (
                <Row
                  key={row.id}
                  row={row}
                  mine={row.id === mineId}
                  open={open === row.id}
                  art={art}
                  past={past}
                  now={now}
                  onToggle={() => setOpen(open === row.id ? null : row.id)}
                />
              ),
            )}
            {!searching && everyone > TOP_ROWS ? (
              <li className={styles.bf}>
                Showing the top {TOP_ROWS} of {formatNumber(everyone)}.{" "}
                {wholeSeason
                  ? "Search finds everyone."
                  : `Search covers the top ${formatNumber(data.entries.length)}.`}
              </li>
            ) : null}
          </ul>
        ) : total === 0 ? (
          <div className={cx("panel", styles.empty)} data-testid="leaderboard-none">
            <h2>No players found</h2>
            <p>
              {searching ? `No one called “${search.trim()}”` : "No one"}
              {filteredName === null ? "" : ` played ${filteredName} most`} this season.
            </p>
            <button type="button" className="btn btn-secondary" onClick={props.onClear}>
              Clear filters
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
