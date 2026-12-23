"use client";

/** "Choose your deck" (#1301): busca, origem, azulejos com a arte da Legend. */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Dices, Plus, Search, TriangleAlert } from "lucide-react";
import { CardImage } from "@/components/cards/CardImage";
import type { PlayDeckView } from "./play-decks";
import { deckOrigin, deckProblem, SURPRISE_DECK } from "./play-model";
import { PlayWindow } from "./play-window";
import styles from "./deck-window.module.css";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "yours", label: "Yours" },
  { id: "starter", label: "Starter" },
  { id: "tournament", label: "Tournament" },
] as const;

type Filter = (typeof FILTERS)[number]["id"];

/** Ordem do protótipo: Starter, os seus, Tournament. */
const KIND_ORDER = { starter: 0, saved: 1, local: 1, tournament: 2 } as const;

function matches(deck: PlayDeckView, filter: Filter, query: string): boolean {
  const kind = deck.kind === "saved" || deck.kind === "local" ? "yours" : deck.kind;
  if (filter !== "all" && kind !== filter) return false;
  return `${deck.name} ${deck.legendName}`.toLowerCase().includes(query.trim().toLowerCase());
}

/** A leitura dos decks salvos falhou: tenta de novo sem sair da mesa. */
function SavedDecksFailed() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [retried, setRetried] = useState(false);
  const wasPending = useRef(false);
  // Se o aviso continua montado quando o refresh termina, a leitura segue fora.
  useEffect(() => {
    if (wasPending.current && !pending) setRetried(true);
    wasPending.current = pending;
  }, [pending]);
  return (
    <div className={styles.failed} role="alert" data-testid="play-decks-unavailable">
      <TriangleAlert aria-hidden="true" size={18} />
      <p>
        Couldn’t load your saved decks.
        {retried && !pending ? <span> Still unavailable.</span> : null}
      </p>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          setRetried(false);
          startTransition(() => router.refresh());
        }}
      >
        Try again
      </button>
    </div>
  );
}

export interface DeckWindowProps {
  readonly title: string;
  readonly decks: readonly PlayDeckView[];
  /** Id do deck escolhido, ou `surprise`. */
  readonly selected: string | null;
  /** O outro lado da mesa: decks ilegais ficam desabilitados. */
  readonly opponent: boolean;
  /** Só o deck do bot pode ser sorteado. */
  readonly surprise: boolean;
  /** Sala online: o servidor não aceita deck de torneio nem rascunho. */
  readonly onlineOnly?: boolean;
  readonly savedDecksUnavailable: boolean;
  readonly returnFocus: HTMLElement | null;
  readonly onPick: (id: string) => void;
  readonly onClose: () => void;
}

export function DeckWindow({
  title,
  decks,
  selected,
  opponent,
  surprise,
  onlineOnly = false,
  savedDecksUnavailable,
  returnFocus,
  onPick,
  onClose,
}: DeckWindowProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const shown = decks
    .filter((deck) => matches(deck, filter, query))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const showSurprise = surprise && filter === "all" && query.trim() === "";
  const empty = shown.length === 0 && !showSurprise;

  return (
    <PlayWindow title={title} onClose={onClose} returnFocus={returnFocus} testId="deck-window">
      <div className={styles.body}>
        <div className={styles.tools}>
          <label className={styles.field}>
            <span className={styles.sr}>Search deck</span>
            <Search aria-hidden="true" size={16} />
            <input
              className="input"
              type="search"
              placeholder="Search deck"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className={styles.seg} role="group" aria-label="Deck type">
            {FILTERS.filter(({ id }) => !onlineOnly || id !== "tournament").map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {savedDecksUnavailable ? <SavedDecksFailed /> : null}
        {!empty ? (
          <div className={styles.tiles}>
            {showSurprise ? (
              <button
                type="button"
                className={styles.tile}
                aria-pressed={selected === SURPRISE_DECK}
                data-testid="deck-tile-surprise"
                onClick={() => onPick(SURPRISE_DECK)}
              >
                <span className={`${styles.art} ${styles.dice}`}>
                  <Dices aria-hidden="true" size={34} />
                  {selected === SURPRISE_DECK ? <Picked /> : null}
                </span>
                <span className={styles.text}>
                  <b>Surprise me</b>
                  <small>A random deck each match</small>
                </span>
              </button>
            ) : null}
            {shown.map((deck) => {
              const problem = deckProblem(deck);
              return (
                <button
                  key={deck.id}
                  type="button"
                  className={styles.tile}
                  aria-pressed={selected === deck.id}
                  disabled={opponent && problem !== null}
                  data-testid={`deck-tile-${deck.id}`}
                  data-problem={problem?.kind}
                  onClick={() => onPick(deck.id)}
                >
                  <span className={styles.art}>
                    <CardImage src={deck.artUrls[0]} sizes="180px" frameClassName={styles.frame} />
                    {selected === deck.id ? <Picked /> : null}
                  </span>
                  <span className={styles.text}>
                    <b title={deck.name}>{deck.name}</b>
                    <small>
                      {problem === null ? (
                        deckOrigin(deck)
                      ) : (
                        <span className={styles.bad}>
                          {problem.kind === "short"
                            ? `${problem.count} of 40 cards`
                            : "Not legal yet"}
                        </span>
                      )}
                    </small>
                  </span>
                </button>
              );
            })}
            {!opponent ? (
              <Link href="/decks/new" className={`${styles.tile} ${styles.new}`}>
                <Plus aria-hidden="true" size={22} />
                <b>New deck</b>
              </Link>
            ) : null}
          </div>
        ) : query.trim() !== "" ? (
          <div className={styles.empty}>
            <h3>No deck found</h3>
            <p>Nothing matches “{query.trim()}”.</p>
            <button type="button" className="btn btn-secondary" onClick={() => setQuery("")}>
              Clear search
            </button>
          </div>
        ) : savedDecksUnavailable ? null : (
          <div className={styles.empty}>
            <h3>No deck found</h3>
            <p>You haven’t saved a deck yet.</p>
            <Link href="/decks/new" className="btn btn-secondary">
              <Plus aria-hidden="true" size={16} />
              New deck
            </Link>
          </div>
        )}
      </div>
    </PlayWindow>
  );
}

function Picked() {
  return (
    <span className={styles.picked}>
      <Check aria-hidden="true" size={14} />
    </span>
  );
}
