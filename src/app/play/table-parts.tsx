"use client";

/**
 * As peças da mesa do Play que a sala com amigo também usa (#1303): abas,
 * o seu lado e os links de baixo. Uma mesa só, para `/play` e `/online/room`.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  BookOpen,
  Bot,
  Globe,
  History,
  Monitor,
  RefreshCw,
  TriangleAlert,
  Trophy,
  Users,
} from "lucide-react";
import { CardImage } from "@/components/cards/CardImage";
import { DomainGlyphs } from "@/app/decks/deck-art";
import { MatchHistory } from "./match-history";
import type { PlayDeckView } from "./play-decks";
import { deckOrigin, deckProblem, type PlayTab } from "./play-model";
import { PlayWindow } from "./play-window";
import styles from "./play-screen.module.css";

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

export const domainColor = (deck: PlayDeckView | undefined) =>
  deck?.domains[0] ? `var(--color-domain-${deck.domains[0]})` : "var(--color-border-hover)";

export const noEffect = (count: number) =>
  `${count === 1 ? "1 card has" : `${count} cards have`} no effect in the game yet.`;

const TABS = [
  { tab: "online", label: "Online", Icon: Globe },
  { tab: "friend", label: "Friend", Icon: Users },
  { tab: "bot", label: "Bot", Icon: Bot },
  { tab: "seat", label: "Same device", Icon: Monitor },
] as const;

export function TableHeader({
  tab,
  disabled,
  onChoose,
}: {
  readonly tab: PlayTab;
  readonly disabled: boolean;
  readonly onChoose?: (tab: PlayTab) => void;
}) {
  return (
    <header className={styles.head}>
      <h1>Play</h1>
      <div className={cx(styles.seg, styles.tabs)} role="group" aria-label="Play against">
        {TABS.map(({ tab: id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            disabled={disabled}
            onClick={() => onChoose?.(id)}
          >
            <Icon aria-hidden="true" size={16} />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </header>
  );
}

/** A linha embaixo do nome do seu deck: problema, carta sem efeito ou origem. */
function DeckLine({ deck }: { readonly deck: PlayDeckView }) {
  const [list, setList] = useState<HTMLElement | null>(null);
  const problem = deckProblem(deck);
  const editHref = deck.editHref ?? "/decks";
  return (
    <>
      <p className={styles.note}>
        {problem !== null ? (
          <>
            <span className={styles.down}>
              {problem.kind === "short" ? `${problem.count} of 40 cards.` : "Not legal yet."}
            </span>{" "}
            <Link href={editHref} className={styles.lnk}>
              {problem.kind === "short" ? `Add ${problem.missing}` : "Fix deck"}
            </Link>
          </>
        ) : deck.unscriptedCount > 0 ? (
          <>
            <span className={styles.wn}>
              <TriangleAlert aria-hidden="true" size={15} />
              {noEffect(deck.unscriptedCount)}
            </span>{" "}
            <button
              type="button"
              className={styles.lnk}
              onClick={(event) => setList(event.currentTarget)}
            >
              See which
            </button>
          </>
        ) : (
          <>
            {deckOrigin(deck)}
            <span className={styles.domains}>
              <DomainGlyphs domains={deck.domains} />
            </span>
          </>
        )}
      </p>
      {list !== null ? (
        <PlayWindow
          title="Cards with no effect yet"
          returnFocus={list}
          onClose={() => setList(null)}
        >
          <ul className={styles.unscripted}>
            {(deck.unscriptedCards ?? []).map((card) => (
              <li key={card.name}>
                <span>{card.name}</span>
                <span className="mono">×{card.count}</span>
              </li>
            ))}
          </ul>
        </PlayWindow>
      ) : null}
    </>
  );
}

export function MySide({
  deck,
  kicker = "You",
  canChange,
  onChange,
  extra,
  testId = "play-you",
  data = {},
}: {
  readonly deck: PlayDeckView;
  readonly kicker?: string;
  /** `false` esconde a troca sem mudar o tamanho da coluna. */
  readonly canChange: boolean;
  readonly onChange: (trigger: HTMLElement) => void;
  readonly extra?: ReactNode;
  readonly testId?: string;
  readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
  return (
    <div className={cx(styles.side, styles.me)} data-testid={testId} {...data}>
      <div className={styles.text}>
        <p className={styles.who}>{kicker}</p>
        <h2 data-testid="selected-deck-name" title={deck.name}>
          {deck.name}
        </h2>
        <DeckLine key={deck.id} deck={deck} />
        {extra}
        <button
          type="button"
          className={cx("btn", "btn-secondary", !canChange && styles.ghost)}
          disabled={!canChange}
          data-testid="deck-change"
          onClick={(event) => onChange(event.currentTarget)}
        >
          <RefreshCw aria-hidden="true" size={16} />
          Change deck
        </button>
      </div>
      <div className={styles.art}>
        <CardImage src={deck.artUrls[0]} sizes="220px" priority frameClassName={styles.frame} />
        {canChange ? (
          <button
            type="button"
            className={styles.artButton}
            aria-label={`Change your deck: ${deck.name}`}
            onClick={(event) => onChange(event.currentTarget)}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Tutorial, History e Leaderboard embaixo da mesa. */
export function RecordLinks({
  betaAccess,
  tutorial,
}: {
  readonly betaAccess: boolean;
  /** `null` esconde o link (primeira visita: o aviso do alto já leva ao tutorial). */
  readonly tutorial: "new" | "inProgress" | "done" | null;
}) {
  const [history, setHistory] = useState<HTMLElement | null>(null);
  return (
    <>
      {tutorial === null ? null : (
        <Link
          href="/tutorial"
          className={styles.lnk2}
          data-testid="guided-tutorial-cta"
          data-status={tutorial}
        >
          <BookOpen aria-hidden="true" size={16} />
          {tutorial === "inProgress" ? "Resume tutorial" : "Tutorial"}
        </Link>
      )}
      <button
        type="button"
        className={styles.lnk2}
        data-testid="play-history"
        onClick={(event) => setHistory(event.currentTarget)}
      >
        <History aria-hidden="true" size={16} />
        History
      </button>
      {betaAccess ? (
        <Link href="/leaderboard" className={styles.lnk2} data-testid="play-leaderboard-link">
          <Trophy aria-hidden="true" size={16} />
          Leaderboard
        </Link>
      ) : null}
      {history !== null ? (
        <PlayWindow title="Match history" returnFocus={history} onClose={() => setHistory(null)}>
          <MatchHistory
            showFullHistory={betaAccess}
            empty={<p className={styles.note}>No matches yet. Finished matches show up here.</p>}
          />
        </PlayWindow>
      ) : null}
    </>
  );
}
