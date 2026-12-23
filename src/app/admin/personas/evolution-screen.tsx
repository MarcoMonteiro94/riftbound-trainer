"use client";

/**
 * Painel de evolução do admin (#1319): busca o painel montado pelo servidor e
 * desenha. Este arquivo vai no JavaScript público, então não nomeia o que mede:
 * a rota e os textos que nomeiam chegam do servidor.
 */
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Minus,
  Ruler,
  User,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { redirectToLogin } from "@/lib/auth/client";
import { ChangeBar, PointsChart, RateBar, RoundChart } from "./evolution-charts";
import type {
  Banner,
  BotTile,
  Detail,
  EvolutionView,
  ReadyView,
  Row,
  Section,
  Tone,
  VersionEntry,
  WhatChanged,
} from "./evolution-types";
import styles from "./evolution.module.css";

export function EvolutionScreen({ endpoint }: { readonly endpoint: string }) {
  const online = useIsOnline();
  const [view, setView] = useState<EvolutionView | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (response.status === 401) return redirectToLogin();
        if (!response.ok) throw new Error("request failed");
        const data = (await response.json()) as EvolutionView;
        if (data.state !== "ready" && data.state !== "empty") throw new Error("bad answer");
        setView(data);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [attempt, endpoint, online]);

  const state = view ? view.state : !online ? "offline" : failed ? "error" : "loading";

  return (
    <div className={styles.root} data-testid="evolution" data-state={state}>
      {state === "loading" ? <Skeleton /> : null}
      {state === "offline" ? (
        <Message title="You’re offline">The evolution loads when the connection is back.</Message>
      ) : null}
      {state === "error" ? (
        <Message
          alert
          title="Couldn’t load the evolution"
          action={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </button>
          }
        >
          The server didn’t answer. Matches keeps working.
        </Message>
      ) : null}
      {view?.state === "empty" ? <Empty {...view} /> : null}
      {view?.state === "ready" ? <Ready view={view} /> : null}
    </div>
  );
}

function Empty({
  title,
  body,
  command,
  note,
}: Extract<EvolutionView, { readonly state: "empty" }>) {
  const [copied, setCopied] = useState(false);
  return (
    <Message
      title={title}
      action={
        <>
          <p className={styles.command}>
            <code>{command}</code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(command).then(() => setCopied(true));
              }}
            >
              <Copy aria-hidden="true" />
              {copied ? "Copied" : "Copy"}
            </button>
          </p>
          <p className={styles.note}>{note}</p>
        </>
      }
    >
      {body}
    </Message>
  );
}

function Ready({ view }: { readonly view: ReadyView }) {
  const { verdict } = view;
  return (
    <>
      {view.banner ? <Notice banner={view.banner} /> : null}
      <section className={`panel ${styles.verdict}`}>
        <div className={styles.answer} data-testid="evolution-verdict">
          <h2>{verdict.title}</h2>
          <p className={styles.sentence}>{verdict.body}</p>
          {verdict.change ? (
            <div className={styles.scale}>
              <span className={styles.ends}>
                <i>Worse</i>
                <i>Same</i>
                <i>Better</i>
              </span>
              <ChangeBar change={verdict.change} limit={verdict.limit} big />
              <span className={`${styles.ends} ${styles.num}`}>
                <i>−{verdict.limit}</i>
                <i>0</i>
                <i>+{verdict.limit}</i>
              </span>
            </div>
          ) : null}
          {verdict.notes.map((note) => (
            <p key={note} className={styles.need}>
              {note}
            </p>
          ))}
        </div>
        <dl className={styles.facts}>
          {view.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd className={fact.warn ? styles.warn : undefined}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <Bots view={view} />
      <People view={view} />
    </>
  );
}

function Notice({ banner }: { readonly banner: Banner }) {
  const Icon = banner.kind === "incomplete" ? Info : Ruler;
  return (
    <div
      className={`${styles.notice} ${banner.kind === "incomplete" ? styles.noticeWarn : ""}`}
      data-testid="evolution-notice"
    >
      <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
      <span>
        <b>{banner.strong}</b> {banner.text}
      </span>
      {banner.link ? (
        <Link
          className="btn btn-secondary"
          href={
            banner.link.ruler === null
              ? "?tab=evolution"
              : `?tab=evolution&ruler=${encodeURIComponent(banner.link.ruler)}`
          }
        >
          {banner.link.label}
        </Link>
      ) : null}
    </div>
  );
}

const TONE_ICON = { up: ArrowUp, down: ArrowDown, flat: Minus, none: Minus } as const;
const toneText = {
  up: styles.upText,
  down: styles.downText,
  flat: undefined,
  none: undefined,
} as const;

function Chip({ tone, text }: VersionEntry["chip"]) {
  if (tone === "muted" || tone === "dashed") {
    return <span className={`chip chip-${tone}`}>{text}</span>;
  }
  const Icon = TONE_ICON[tone];
  const kind = tone === "up" ? styles.chipUp : tone === "down" ? "chip-danger" : "chip-muted";
  return (
    <span className={`chip ${kind}`}>
      <Icon aria-hidden="true" />
      {text}
    </span>
  );
}

function domainOf(tiles: readonly BotTile[]): [number, number] {
  const points = tiles.flatMap((tile) => tile.points).filter((point) => point !== null);
  if (points.length === 0) return [0, 100];
  return [
    Math.floor(Math.min(...points.map((p) => p.low)) / 10) * 10,
    Math.ceil(Math.max(...points.map((p) => p.high)) / 10) * 10,
  ];
}

function Bots({ view }: { readonly view: ReadyView }) {
  const [table, setTable] = useState(false);
  const domain = domainOf(view.tiles);
  const charts = view.compared && view.roundDates.length > 1;
  return (
    <section className="panel" aria-labelledby="evolution-bots">
      <div className={styles.panelHead}>
        <h2 id="evolution-bots">Win rate against each fixed bot</h2>
        {charts ? (
          <>
            <span className={styles.legend}>
              <i className={styles.keyBand} /> 95% margin <i className={styles.keyStart} /> start
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={table}
              onClick={() => setTable(!table)}
            >
              {table ? "Show charts" : "Show table"}
            </button>
          </>
        ) : (
          <span className={styles.legend}>{view.botsNote}</span>
        )}
      </div>
      {table && charts ? (
        <BotTable view={view} />
      ) : (
        <div className={styles.tiles}>
          {view.tiles.map((tile) => (
            <Tile
              key={tile.bot}
              tile={tile}
              dates={view.roundDates}
              charts={charts}
              domain={domain}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Tile({
  tile,
  dates,
  charts,
  domain,
}: {
  readonly tile: BotTile;
  readonly dates: readonly string[];
  readonly charts: boolean;
  readonly domain: readonly [number, number];
}) {
  const change = tile.change;
  const Icon = change ? TONE_ICON[change.tone] : Minus;
  return (
    <article className={styles.tile} data-testid="bot-tile">
      <header>
        <h3>{tile.bot}</h3>
        <b className={styles.rate}>{tile.rate ? `${Math.round(tile.rate.value)}%` : "–"}</b>
        {change ? (
          <span className={`${styles.delta} ${toneText[change.tone] ?? ""}`}>
            <Icon aria-hidden="true" size={14} />
            <b>{change.text}</b> <small>{change.margin}</small>
          </span>
        ) : null}
      </header>
      {charts ? (
        <RoundChart
          bot={tile.bot}
          dates={dates}
          points={tile.points}
          tone={change?.tone ?? "none"}
          domain={domain}
        />
      ) : (
        <>
          {tile.rate ? <RateBar rate={tile.rate} /> : null}
          <span className={styles.axis} aria-hidden="true">
            <i>0%</i>
            <i>even</i>
            <i>100%</i>
          </span>
        </>
      )}
      {tile.notes.map((note) => (
        <small key={note} className={tile.warn ? styles.warn : undefined}>
          {note}
        </small>
      ))}
    </article>
  );
}

function BotTable({ view }: { readonly view: ReadyView }) {
  return (
    <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="Win rate table">
      <table className={styles.table}>
        <caption className={styles.sr}>Win rate by measurement, with the 95% margin</caption>
        <thead>
          <tr>
            <th scope="col">Bot</th>
            {view.roundDates.map((date, index) => (
              <th scope="col" key={index}>
                {date}
              </th>
            ))}
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {view.tiles.map((tile) => (
            <tr key={tile.bot}>
              <th scope="row">{tile.bot}</th>
              {tile.points.map((point, index) =>
                point === null ? (
                  <td key={index}>–</td>
                ) : (
                  <td key={index} className={point.complete ? undefined : styles.faded}>
                    <b>{Math.round(point.rate)}%</b>
                    <small>
                      {Math.round(point.low)}%–{Math.round(point.high)}%
                      {point.complete ? "" : ", incomplete"}
                    </small>
                  </td>
                ),
              )}
              <td>
                <b>{tile.change?.text ?? "–"}</b>
                <small>{tile.change?.range}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function People({ view }: { readonly view: ReadyView }) {
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean>>>({});
  const { list } = view;
  return (
    <section className="panel" aria-labelledby="evolution-list">
      <div className={styles.panelHead}>
        <h2 id="evolution-list">{list.title}</h2>
        <span className={styles.legend}>{list.note}</span>
      </div>
      <div className={styles.axisHead} aria-hidden="true">
        <span />
        <span />
        <span className={styles.axisLabels}>
          <i>{view.compared ? `−${list.limit}` : "0%"}</i>
          <i>{view.compared ? "0" : "50%"}</i>
          <i>{view.compared ? `+${list.limit}` : "100%"}</i>
        </span>
      </div>
      {list.none ? <p className={styles.none}>{list.none}</p> : null}
      {list.sections.map((section) => (
        <Group
          key={section.key}
          section={section}
          limit={list.limit}
          open={open}
          onOpen={setOpen}
          expanded={expanded[section.key] ?? false}
          onExpand={() =>
            setExpanded((value) => ({ ...value, [section.key]: !value[section.key] }))
          }
        />
      ))}
    </section>
  );
}

function Group({
  section,
  limit,
  open,
  onOpen,
  expanded,
  onExpand,
}: {
  readonly section: Section;
  readonly limit: number;
  readonly open: string | null;
  readonly onOpen: (id: string | null) => void;
  readonly expanded: boolean;
  readonly onExpand: () => void;
}) {
  const { rows, initial } = section;
  // Esconder uma linha só não vale um botão.
  const fits = initial > 0 && rows.length <= initial + 1;
  const visible = expanded || fits ? rows : rows.slice(0, initial);
  const rest = rows.length - initial;
  return (
    <div className={styles.group} data-testid={`evolution-group-${section.key}`}>
      <h3>
        {section.title} {section.key === "start" ? null : <span>{rows.length}</span>}
      </h3>
      {visible.length > 0 ? (
        <ul>
          {visible.map((row) => (
            <Person
              key={row.id}
              row={row}
              limit={limit}
              open={open === row.id}
              onToggle={() => onOpen(open === row.id ? null : row.id)}
            />
          ))}
        </ul>
      ) : null}
      {fits ? null : (
        <button type="button" className={`btn btn-ghost ${styles.more}`} onClick={onExpand}>
          {expanded
            ? "Show fewer"
            : initial === 0
              ? `Show the ${rows.length}`
              : `Show the other ${rest}`}
        </button>
      )}
    </div>
  );
}

const rowTone: Record<Tone, string | undefined> = toneText;

function Person({
  row,
  limit,
  open,
  onToggle,
}: {
  readonly row: Row;
  readonly limit: number;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <li className={open ? styles.openRow : undefined} data-testid="evolution-row">
      <button type="button" className={styles.row} aria-expanded={open} onClick={onToggle}>
        <Thumb src={row.art} />
        <span className={styles.name}>
          <b title={row.nick}>{row.nick}</b>
          <small>{row.sub}</small>
        </span>
        <span className={styles.rowBar}>
          {row.change ? <ChangeBar change={row.change} limit={limit} /> : null}
          {row.rate ? <RateBar rate={row.rate} /> : null}
        </span>
        <span className={`${styles.value} ${rowTone[row.tone] ?? ""}`}>
          <b>{row.main}</b>
          <small>{row.small}</small>
        </span>
        <Chevron aria-hidden="true" size={16} />
      </button>
      {open ? <Open detail={row.detail} /> : null}
    </li>
  );
}

function Thumb({ src, small = false }: { readonly src: string | null; readonly small?: boolean }) {
  return (
    <span className={`${styles.thumb} ${small ? styles.thumbSmall : ""}`}>
      {src === null ? (
        <User aria-hidden="true" size={14} strokeWidth={1.8} />
      ) : (
        <Image src={src} alt="" fill sizes="96px" quality={90} />
      )}
    </span>
  );
}

function Change({ what }: { readonly what: WhatChanged }) {
  return (
    <ul className={styles.what}>
      {what.items.map((item, index) => (
        <li key={index}>
          <b>{what.label}</b>
          {what.kind === "rollback" ? null : item.name ? <span>{item.name}</span> : null}
          {what.kind === "rollback" ? (
            <span>
              {item.name} {item.to}
            </span>
          ) : (
            <>
              {what.kind === "deck" ? <Thumb src={item.fromArt} small /> : null}
              <span>{item.from}</span>
              <ArrowRight aria-label="to" size={13} />
              {what.kind === "deck" ? <Thumb src={item.toArt} small /> : null}
              <span>{item.to}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Points({ points }: { readonly points: Detail["points"] }) {
  const [table, setTable] = useState(false);
  return (
    <>
      <div className={styles.pointsHead}>
        <h4>Ranked points {points.latest ? <b>{points.latest}</b> : null}</h4>
        {points.series.length > 0 ? (
          <button
            type="button"
            className="btn btn-ghost"
            aria-pressed={table}
            onClick={() => setTable(!table)}
          >
            {table ? "Show chart" : "Show points"}
          </button>
        ) : null}
      </div>
      {points.series.length === 0 ? null : table ? (
        <div className={styles.pointsTable} tabIndex={0} role="region" aria-label="Points table">
          <table className={styles.botRows}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              {points.series.map((point, index) => (
                <tr key={index}>
                  <th scope="row">{point.date}</th>
                  <td>{point.value.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <PointsChart series={points.series} />
      )}
      {points.empty ? <p className={styles.note}>{points.empty}</p> : null}
      <p className={styles.note}>{points.note}</p>
    </>
  );
}

function Open({ detail }: { readonly detail: Detail }) {
  return (
    <div className={styles.detail} data-testid="evolution-detail">
      <section>
        <h4>Versions</h4>
        <ol className={styles.versions}>
          {detail.versions.map((version) => (
            <li key={version.label}>
              <div>
                <b>{version.label}</b>
                {version.date ? <small>{version.date}</small> : null}
                <Chip {...version.chip} />
              </div>
              {version.what ? <Change what={version.what} /> : null}
              {version.note ? <p className={styles.note}>{version.note}</p> : null}
              {version.result ? <p>{version.result}</p> : null}
            </li>
          ))}
        </ol>
        {detail.footnote ? <p className={styles.note}>{detail.footnote}</p> : null}
      </section>
      <section>
        <h4>Against each bot</h4>
        <table className={styles.botRows}>
          <thead>
            <tr>
              <th scope="col">Bot</th>
              <th scope="col">Start</th>
              {detail.showNow ? <th scope="col">Now</th> : null}
              <th scope="col">{detail.showNow ? "Now, with margin" : "Margin"}</th>
            </tr>
          </thead>
          <tbody>
            {detail.bots.map((bot) => (
              <tr key={bot.bot}>
                <th scope="row">{bot.bot}</th>
                <td>{bot.start ?? "–"}</td>
                {detail.showNow ? <td>{bot.now ?? "–"}</td> : null}
                <td>{bot.rate ? <RateBar rate={bot.rate} /> : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Points points={detail.points} />
      </section>
    </div>
  );
}

function Message({
  title,
  children,
  action,
  alert = false,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
  readonly alert?: boolean;
}) {
  return (
    <div className={`panel ${styles.message}`} role={alert ? "alert" : "status"}>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

const bone = (width: string, height: number) => (
  <span className={styles.bone} style={{ width, height }} />
);

/** As mesmas caixas do painel pronto, para a troca não fazer a página pular. */
function Skeleton() {
  return (
    <div className={styles.root} role="status" aria-label="Loading the evolution" aria-busy="true">
      <section className={`panel ${styles.verdict}`} aria-hidden="true">
        <div className={styles.answer}>
          {bone("320px", 34)}
          {bone("90%", 48)}
          {bone("100%", 64)}
        </div>
        <div className={styles.facts}>{bone("100%", 120)}</div>
      </section>
      <section className="panel" aria-hidden="true">
        <div className={styles.tiles}>
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className={styles.tile}>
              {bone("100%", 198)}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
