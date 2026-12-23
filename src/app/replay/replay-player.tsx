"use client";

/**
 * A tela que toca um replay pronto (#1424): a mesa da partida sem ações, a
 * barra, os controles e o registro. O assento de quem assiste fica embaixo.
 * Esconder a mão do oponente troca a projeção, então a carta escondida não
 * chega ao DOM.
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  List,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { PlayerNamesProvider } from "@/components/table/player-names";
import { Table } from "@/components/table/Table";
import { useBoardCanvas } from "@/components/table/use-board-canvas";
import { CardImage } from "@/components/cards/CardImage";
import type { SeatNames } from "@/lib/sim/client/seat-names";
import type { CardDefinitionMap, GameState, Seat } from "@/lib/sim/engine";
import type { MatchReplay } from "@/lib/sim/replay/format";
import {
  headline,
  momentFrom,
  REPLAY_PLAY_MS,
  REPLAY_SPEEDS,
  turnOfPlay,
  type ReplayModel,
  type ReplaySpeed,
} from "@/lib/sim/replay/player-model";
import { replayTable } from "@/lib/sim/replay/table";
import type { ReplayTimeline } from "@/lib/sim/replay/timeline";
import matchStyles from "@/app/practice/match-table.module.css";
import watchStyles from "@/app/online/online-watch.module.css";
import { LineText, ReplayLog } from "./replay-log";
import { ReplayTimelineBar } from "./replay-timeline-bar";
import styles from "./replay.module.css";

export interface ReplayPlayerProps {
  readonly replay: MatchReplay;
  readonly timeline: ReplayTimeline;
  readonly model: ReplayModel;
  readonly defs: CardDefinitionMap;
  readonly names: SeatNames;
  /** O assento de baixo. */
  readonly viewer: Seat;
  /** Quem assiste não jogou (admin). */
  readonly spectator: boolean;
  readonly backHref: string;
}

/** O item de cima da Chain: a mesa não o desenha, e jogar uma carta não pode passar em branco. */
function chainCard(view: GameState, defs: CardDefinitionMap) {
  const source = view.chain.items.at(-1)?.sourceId;
  const name = source === undefined ? undefined : defs[view.cards[source]?.defId ?? ""]?.name;
  return name === undefined ? null : catalogPreview(name);
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

const previewIsOpen = () =>
  document.querySelector(
    '[data-testid="card-preview"][data-mode="dialog"], [data-testid="card-preview"][data-mode="touch"]',
  ) !== null;

export function ReplayPlayer(props: ReplayPlayerProps) {
  const { replay, timeline, model, defs, names, viewer, spectator, backHref } = props;
  const last = model.plays.length - 1;
  const outdated = timeline.status === "outdated";
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);
  const [openHands, setOpenHands] = useState(true);
  const [logOpen, setLogOpen] = useState(false);
  const [resultHidden, setResultHidden] = useState(false);
  const visible = usePageVisible();
  const observeField = useBoardCanvas();
  const resume = useRef(false);
  const current = model.plays[index]!;
  const done = index === last;
  const opponent: Seat = viewer === "p1" ? "p2" : "p1";

  const seek = useCallback(
    (target: number) => {
      setIndex(Math.min(last, Math.max(0, target)));
      setResultHidden(false);
    },
    [last],
  );
  const jump = useCallback(
    (target: number) => {
      setPlaying(false);
      seek(target);
    },
    [seek],
  );
  const toggle = useCallback(() => {
    if (!playing && done) seek(0);
    setPlaying(!playing);
  }, [playing, done, seek]);
  const pause = useCallback(() => setPlaying(false), []);

  // Um relógio por jogada; para com a aba escondida e volta de onde estava.
  useEffect(() => {
    if (!playing || !visible) return;
    const timer = setTimeout(() => {
      seek(index + 1);
      if (index + 1 >= last) setPlaying(false);
    }, REPLAY_PLAY_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, visible, index, speed, last, seek]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (previewIsOpen()) return;
      const target = event.target as HTMLElement;
      if (target.matches?.("input, select, textarea")) return;
      if (event.key === " ") {
        // Space é sempre tocar/pausar; um botão focado é acionado com Enter.
        event.preventDefault();
        toggle();
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        jump(event.shiftKey ? momentFrom(model, index, direction) : index + direction);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        jump(event.key === "Home" ? 0 : last);
      } else if (event.key === "Escape") {
        setLogOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [model, index, last, jump, toggle]);

  const { view, table } = useMemo(
    () => replayTable(timeline.stateAt(current.step), { replay, defs, names, viewer, openHands }),
    [timeline, current.step, replay, defs, names, viewer, openHands],
  );
  const plates = useMemo(() => ({ p1: { name: names.p1 }, p2: { name: names.p2 } }), [names]);
  const onChain = chainCard(view, defs);

  const describe = useCallback(
    (play: number) => {
      const turn = turnOfPlay(model, play);
      return {
        title: turn.seat === null ? "Setup" : `Turn ${turn.number} · ${names[turn.seat]}`,
        text: headline(model.plays[play]!)?.text ?? "",
      };
    },
    [model, names],
  );
  const turn = turnOfPlay(model, index);
  // Uma jogada sem linha própria repete a última que teve.
  let spoken = index;
  while (spoken > 0 && model.plays[spoken]!.lines.length === 0) spoken -= 1;
  const line = headline(model.plays[spoken]!);
  const turnText = turn.seat === null ? "Setup" : `Turn ${turn.number}, ${names[turn.seat]}`;
  const caption = line?.card ? catalogPreview(line.card.name) : null;
  const detail = current.lines.find((other) => other !== headline(current))?.text;

  const winner = view.status.kind === "finished" ? view.status.winner : null;
  /** A linha que decidiu a partida: o último ponto ou a desistência. */
  const reason = useMemo(
    () =>
      model.plays
        .flatMap((play) => play.lines)
        .findLast((item) => /scored|conceded/.test(item.text))?.text ?? "",
    [model],
  );
  const final = model.plays[last]!;
  const showResult = done && !resultHidden;
  const playLabel = playing ? "Pause (Space)" : done ? "Watch again (Space)" : "Play (Space)";

  const transport = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    disabled: boolean,
  ) => (
    <button
      type="button"
      className={styles.icon}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  return (
    <main
      className={`${matchStyles.table} ${watchStyles.watchTable} ${styles.screen}`}
      data-testid="replay"
      data-play={index}
      data-step={current.step}
      data-done={done || undefined}
      lang="en"
    >
      <h1 className={styles.srOnly}>Match replay</h1>
      <Link href={backHref} className={styles.back} aria-label="Back to matches">
        <ArrowLeft size={20} aria-hidden="true" />
      </Link>

      <div
        ref={observeField}
        className={`${matchStyles.field} ${watchStyles.watchField} ${styles.field}`}
        data-testid="replay-board"
        // Abrir uma carta grande pausa.
        onPointerDownCapture={(event) => {
          if ((event.target as Element).closest("[data-card-id], button")) pause();
        }}
      >
        <div className={watchStyles.boardWrap}>
          <PlayerNamesProvider plates={plates}>
            <Table table={table} spectator />
          </PlayerNamesProvider>
        </div>
        {onChain ? (
          <figure
            className={styles.chain}
            data-landscape={onChain.landscape || undefined}
            data-testid="replay-chain"
          >
            <ViewCardButton card={onChain}>
              <CardImage
                src={onChain.imageUrl}
                alt={onChain.name}
                sizes="112px"
                landscape={onChain.landscape}
                fallback={<span>{onChain.name}</span>}
              />
            </ViewCardButton>
          </figure>
        ) : null}
        {showResult ? (
          <section
            className={styles.result}
            data-testid="replay-result"
            aria-labelledby="replay-result-title"
          >
            <button
              type="button"
              className={`${styles.icon} ${styles.resultClose}`}
              aria-label="View board"
              title="View board"
              onClick={() => setResultHidden(true)}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <h2 id="replay-result-title">
              {outdated || winner === null
                ? "The replay stops here"
                : winner === viewer && names[winner] === "You"
                  ? "You win"
                  : `${names[winner]} wins`}
            </h2>
            <p>
              {outdated
                ? `A card or rule changed after this match, so the next turns would not be the ones ${spectator ? "that were" : "you"} played.`
                : reason}
            </p>
            <p className={styles.finalScore}>
              <span data-seat="me">{names[viewer]}</span>
              <b data-testid="replay-score-bottom">{final.score[viewer]}</b>
              <i>–</i>
              <b data-testid="replay-score-top">{final.score[opponent]}</b>
              <span data-seat="them">{names[opponent]}</span>
            </p>
            <div className={styles.resultActions}>
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                onClick={() => {
                  seek(0);
                  setPlaying(true);
                }}
              >
                Watch again
              </button>
              <Link href={backHref} className={styles.button}>
                Back to matches
              </Link>
            </div>
          </section>
        ) : null}
      </div>

      <div className={styles.barGround} aria-hidden="true" />
      <div className={styles.caption} data-testid="replay-caption">
        {caption ? (
          <span className={styles.thumb} data-landscape={caption.landscape || undefined}>
            <span onPointerDownCapture={pause}>
              <ViewCardButton card={caption}>
                <CardImage
                  src={caption.imageUrl}
                  alt=""
                  sizes="43px"
                  landscape={caption.landscape}
                  fallback={<span />}
                />
              </ViewCardButton>
            </span>
          </span>
        ) : null}
        <div>
          <p>{line ? <LineText line={line} /> : "Match start"}</p>
          <p>
            {turnText}
            <span className={styles.captionDetail}>{detail ? ` · ${detail}` : ""}</span>
            <span className={styles.captionScore}>
              {" "}
              · {current.score[viewer]}–{current.score[opponent]}
            </span>
          </p>
        </div>
      </div>

      <div className={styles.timelineArea}>
        <ReplayTimelineBar
          model={model}
          viewer={viewer}
          play={index}
          valueText={`${turnText}${line ? `, ${line.text}` : ""}`}
          outdated={outdated}
          describe={describe}
          onSeek={seek}
          onScrubStart={() => {
            resume.current = playing;
            setPlaying(false);
          }}
          onScrubEnd={() => setPlaying(resume.current)}
        />
      </div>

      <div className={styles.transport}>
        {transport(
          "Previous moment (Shift+←)",
          <SkipBack size={20} aria-hidden="true" />,
          () => jump(momentFrom(model, index, -1)),
          index === 0,
        )}
        {transport(
          "Previous play (←)",
          <ChevronLeft size={22} aria-hidden="true" />,
          () => jump(index - 1),
          index === 0,
        )}
        <button
          type="button"
          className={styles.playButton}
          data-quiet={showResult || undefined}
          aria-label={playLabel}
          title={playLabel}
          onClick={toggle}
        >
          {playing ? (
            <Pause size={24} aria-hidden="true" />
          ) : done ? (
            <RotateCcw size={24} aria-hidden="true" />
          ) : (
            <Play size={24} aria-hidden="true" />
          )}
        </button>
        {transport(
          "Next play (→)",
          <ChevronRight size={22} aria-hidden="true" />,
          () => jump(index + 1),
          done,
        )}
        {transport(
          "Next moment (Shift+→)",
          <SkipForward size={20} aria-hidden="true" />,
          () => jump(momentFrom(model, index, 1)),
          done,
        )}
      </div>

      <div className={styles.speeds} role="group" aria-label="Speed">
        {REPLAY_SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={speed === value}
            onClick={() => setSpeed(value)}
          >
            {value}x
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.speedButton}
        aria-label={`Speed ${speed}x`}
        onClick={() =>
          setSpeed(REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(speed) + 1) % REPLAY_SPEEDS.length]!)
        }
      >
        {speed}x
      </button>
      <button
        type="button"
        className={`${styles.icon} ${styles.logButton}`}
        aria-label="Match log"
        aria-expanded={logOpen}
        aria-controls="replay-panel"
        onClick={() => setLogOpen((open) => !open)}
      >
        <List size={22} aria-hidden="true" />
      </button>

      <aside
        id="replay-panel"
        className={styles.panel}
        aria-label="Match log"
        data-open={logOpen || undefined}
      >
        <header className={styles.versus}>
          <Link href={backHref} className={styles.icon} aria-label="Back to matches">
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
          <p>
            <b data-seat="me">{names[viewer]}</b> vs <b data-seat="them">{names[opponent]}</b>
          </p>
        </header>
        <div className={styles.logHead}>
          <h2>Match log</h2>
          <button
            type="button"
            className={styles.icon}
            aria-pressed={openHands}
            aria-label="Opponent’s hand"
            title="Opponent’s hand"
            onClick={() => setOpenHands((open) => !open)}
          >
            {openHands ? (
              <Eye size={20} aria-hidden="true" />
            ) : (
              <EyeOff size={20} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className={`${styles.icon} ${styles.logClose}`}
            aria-label="Close the log"
            onClick={() => setLogOpen(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <ReplayLog
          model={model}
          viewer={viewer}
          names={names}
          current={index}
          open={logOpen}
          outdated={outdated}
          onSelect={jump}
        />
        <p className={styles.keys}>
          <span>
            <kbd>Space</kbd>play
          </span>
          <span>
            <kbd>←</kbd>
            <kbd>→</kbd>one play
          </span>
          <span>
            <kbd>Shift</kbd>+ arrow, moment
          </span>
        </p>
      </aside>
    </main>
  );
}
