"use client";

/**
 * O que abre dentro da linha da partida (#1311): mão inicial, ordem de turno,
 * duração, como acabou, pontos, battlefields e deck. O que a partida antiga não
 * salvou não é inventado.
 */
import { Play, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useCardPreview, type PreviewCard } from "@/components/cards/CardPreview";
import { matchReplayPath, type UserMatchDetail } from "./you-data";
import { Note } from "./you-message";
import { endedLabel, formatNumber, matchLength, plural } from "./you-text";
import styles from "./you.module.css";

export type DetailState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ok"; readonly data: UserMatchDetail };

/** Carta da mão: o zoom que o site já tem. O catálogo só é baixado aqui. */
function HandCard({ name }: { readonly name: string }) {
  const [card, setCard] = useState<PreviewCard | null>(null);
  useEffect(() => {
    let live = true;
    void import("@/components/cards/catalog-preview").then(({ catalogPreview }) => {
      if (live) setCard(catalogPreview(name));
    });
    return () => {
      live = false;
    };
  }, [name]);
  const { bind, portal } = useCardPreview(card, { clickToOpen: true, hover: false });
  return (
    <li>
      <button
        type="button"
        className={styles.hc}
        aria-label={`${name}, see card`}
        aria-haspopup="dialog"
        {...bind}
      >
        {card?.imageUrl ? (
          <Image src={card.imageUrl} alt="" fill sizes="104px" quality={90} />
        ) : null}
      </button>
      {portal}
    </li>
  );
}

function Fact({
  term,
  className,
  children,
}: {
  readonly term: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={className}>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Facts({ match }: { readonly match: UserMatchDetail }) {
  const { details } = match;
  const points = details?.points ?? match.ratings?.you ?? null;
  const battlefields = details
    ? [...new Set([details.battlefields.you, details.battlefields.opponent])].filter(
        (name) => name !== null,
      )
    : [];
  return (
    <dl className={styles.fx}>
      {details ? (
        <Fact term="Turn order">You went {details.firstPlayer === "you" ? "first" : "second"}</Fact>
      ) : null}
      <Fact term="Length">{matchLength(details ? match.turns : null, match.durationMs)}</Fact>
      <Fact term="Ended">{endedLabel(match.reason, match.result, match.score)}</Fact>
      {points ? (
        <Fact term="Points" className={styles.nu}>
          {formatNumber(points.before)} → {formatNumber(points.after)}
        </Fact>
      ) : null}
      {battlefields.length > 0 ? (
        <Fact term="Battlefields" className={styles.wd}>
          {battlefields.join(", ")}
        </Fact>
      ) : null}
      <Fact term="Your deck" className={styles.wd}>
        {details && !details.deckExists ? (
          <>
            {match.yourDeck.name} <span className={styles.mut}>(deleted)</span>
          </>
        ) : (
          <Link href="/decks" className={styles.lnk}>
            {match.yourDeck.name}
          </Link>
        )}
      </Fact>
    </dl>
  );
}

const Bone = ({ width, height }: { readonly width: number; readonly height: number }) => (
  <span className={styles.sk} style={{ width, height }} />
);

export function MatchDetailPanel({
  state,
  onRetry,
}: {
  readonly state: DetailState;
  readonly onRetry: () => void;
}) {
  if (state.status === "loading") {
    return (
      <div
        className={styles.md}
        role="status"
        aria-label="Loading the match"
        data-testid="you-match-panel"
        data-state="loading"
      >
        <div>
          <h3>
            <Bone width={130} height={14} />
          </h3>
          <ul className={styles.hand}>
            {[0, 1, 2, 3].map((index) => (
              <li key={index}>
                <span className={`${styles.hc} ${styles.sk}`} />
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className={styles.fx}>
            {[0, 1, 2, 3].map((index) => (
              <div key={index}>
                <Bone width={70} height={12} />
                <Bone width={96} height={16} />
              </div>
            ))}
            {[190, 150].map((width) => (
              <div key={width} className={styles.wd}>
                <Bone width={90} height={12} />
                <Bone width={width} height={16} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className={styles.md} data-testid="you-match-panel" data-state="error">
        <div className={styles.wide}>
          <Note
            kind="warn"
            icon={TriangleAlert}
            action={
              <button type="button" className="btn btn-secondary" onClick={onRetry}>
                Try again
              </button>
            }
          >
            Couldn’t load this match.
          </Note>
        </div>
      </div>
    );
  }
  const match = state.data;
  const { details } = match;
  return (
    <div className={styles.md} data-testid="you-match-panel" data-state="ready">
      {details ? (
        <div>
          <h3>
            Opening hand
            <small>
              {" "}
              {details.mulliganCount > 0
                ? `after replacing ${plural(details.mulliganCount, "card")}`
                : "kept as dealt"}
            </small>
          </h3>
          <ul className={styles.hand}>
            {details.openingHand.map((name, index) => (
              <HandCard key={`${index}-${name}`} name={name} />
            ))}
          </ul>
        </div>
      ) : (
        <p className={`${styles.note} ${styles.wide}`}>
          Played before we started saving scores, turns and hands.
        </p>
      )}
      <div>
        <Facts match={match} />
        {match.hasReplay ? (
          <Link
            href={matchReplayPath(match.matchId)}
            className={`btn btn-secondary ${styles.watch}`}
            data-testid="you-watch-replay"
          >
            <Play aria-hidden="true" size={16} />
            Watch replay
          </Link>
        ) : null}
      </div>
    </div>
  );
}
