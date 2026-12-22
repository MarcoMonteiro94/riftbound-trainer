"use client";

import {
  ArrowRight,
  BookOpen,
  ChartColumn,
  Check,
  GraduationCap,
  LibraryBig,
  Play,
  Plus,
  Trophy,
  User,
  Users,
} from "lucide-react";
import Link from "next/link";
import { MatchHistory } from "./match-history";
import { GuidedTutorialBlock } from "./guided-tutorial-block";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { DeckCover, DomainGlyphs, domainList } from "@/app/decks/deck-art";
import { PersistenceNotice } from "@/app/decks/persistence-notice";
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import { placementLabel, tournamentDateLabel } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import { useLocalDecks } from "@/app/decks/local-deck";
import {
  BOT_LEVEL_CHANGE_EVENT,
  BOT_LEVEL_LABELS,
  DEFAULT_BOT_LEVEL,
  storedBotLevel,
} from "@/app/practice/practice-params";
import { replayTips } from "@/lib/sim/client/onboarding-store";
import {
  EQUIPPED_DECK_CHANGE_EVENT,
  normalizeEquippedDeck,
  opponentDeckFor,
  playPracticeHref,
  readEquippedDeck,
  writeEquippedDeck,
} from "./equipped-deck";
import { OfflinePack } from "@/components/offline/OfflinePack";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { DeckSnapshotSync, useOfflineDeckSnapshot } from "@/components/offline/DeckSnapshotSync";
import { localPlayDecks, type PlayDeckView } from "./play-decks";
import { FIRST_MATCH_DONE_EVENT, hasCompletedFirstMatch, tutorialPracticeHref } from "./tutorial";
import styles from "./play.module.css";

const deckCounts = (deck: PlayDeckView) =>
  `${deck.mainCount} main · ${deck.runeCount} runes · ${deck.battlefieldCount} battlefields`;

const OPPONENT_DEFAULT = "default";
const OPPONENT_SURPRISE = "surprise";
type FirstChoice = "random" | Seat;
const FIRST_CHOICES: readonly { value: FirstChoice; label: string }[] = [
  { value: "random", label: "Random" },
  { value: "p1", label: "Me" },
  { value: "p2", label: "Bot" },
];

function unscriptedWarning(count: number): string {
  return count === 1
    ? "1 card has no rules script and will play without rules text."
    : `${count} cards have no rules scripts and will play without rules text.`;
}

function subscribeBotLevel(onChange: () => void): () => void {
  window.addEventListener(BOT_LEVEL_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(BOT_LEVEL_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export interface PlayHubProps {
  readonly decks: readonly PlayDeckView[];
  readonly savedDecksUnavailable: boolean;
  /** Conta beta (#1209): links de You/Stats/Leaderboard e Ranked só para beta. */
  readonly betaAccess?: boolean;
}

function subscribeEquipped(onChange: () => void): () => void {
  window.addEventListener(EQUIPPED_DECK_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(EQUIPPED_DECK_CHANGE_EVENT, onChange);
}

function subscribeTutorial(onChange: () => void): () => void {
  window.addEventListener(FIRST_MATCH_DONE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FIRST_MATCH_DONE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function PlayHub({
  decks: serverDecks,
  savedDecksUnavailable,
  betaAccess = true,
}: PlayHubProps) {
  // Local drafts live in this browser's storage, so they join after hydration.
  const localRecords = useLocalDecks();
  const online = useIsOnline();
  // Offline: fill decks missing from the cached HTML with the IndexedDB snapshot.
  const snapshotDecks = useOfflineDeckSnapshot(!online);
  const catalogDecks = useMemo(() => {
    if (online || snapshotDecks === null) return serverDecks;
    const known = new Set(serverDecks.map((deck) => deck.id));
    return [...serverDecks, ...snapshotDecks.filter((deck) => !known.has(deck.id))];
  }, [online, serverDecks, snapshotDecks]);
  const allDecks = useMemo(
    () => [...catalogDecks, ...(localRecords ? localPlayDecks(localRecords) : [])],
    [catalogDecks, localRecords],
  );
  // Drafts are listed under "Saved decks" but cannot be equipped or played.
  const decks = useMemo(() => allDecks.filter((deck) => deck.isLegal), [allDecks]);
  const deckIds = useMemo(() => decks.map((deck) => deck.id), [decks]);
  const equippedId = useSyncExternalStore(
    subscribeEquipped,
    () => readEquippedDeck(deckIds),
    () => normalizeEquippedDeck(null, deckIds),
  );

  const completedFirstMatch = useSyncExternalStore(
    subscribeTutorial,
    hasCompletedFirstMatch,
    () => false,
  );

  // #1126: a direct /play#saved-decks load can stream past the browser's own
  // fragment scroll; re-run it once the hub is hydrated, honoring scroll-margin-top.
  useEffect(() => {
    const raw = window.location.hash.slice(1);
    if (raw === "") return;
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch {
      // Keep the raw fragment when it is not valid percent-encoding.
    }
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);

  const equipped = decks.find((deck) => deck.id === equippedId) ?? decks[0];
  const starters = decks.filter((deck) => deck.kind === "starter");
  const tournamentDecks = decks.filter((deck) => deck.kind === "tournament");
  const yourDecks = decks.filter((deck) => deck.kind === "saved" || deck.kind === "local");
  const opponentOptionLabel = (deck: PlayDeckView) =>
    deck.kind === "tournament" && deck.tournament !== undefined
      ? `${deck.name} · ${placementLabel(deck.tournament.placement)} · ${deck.tournament.event}`
      : deck.name;

  // Pre-match setup for the bot match: opponent deck, difficulty, First Player.
  const [opponentChoice, setOpponentChoice] = useState<string>(OPPONENT_DEFAULT);
  const [levelChoice, setLevelChoice] = useState<BotLevel | null>(null);
  const [firstChoice, setFirstChoice] = useState<FirstChoice>("random");
  const storedLevel = useSyncExternalStore(subscribeBotLevel, storedBotLevel, () => null);
  const level = levelChoice ?? storedLevel ?? DEFAULT_BOT_LEVEL;
  // "Surprise me" is rolled when it is picked (render stays free of randomness).
  const [surpriseRoll, setSurpriseRoll] = useState<number | null>(null);
  const defaultOpponentId = opponentDeckFor(equippedId);
  const surpriseId =
    surpriseRoll === null || decks.length === 0
      ? defaultOpponentId
      : decks[Math.floor(surpriseRoll * decks.length)]!.id;
  const opponentId =
    opponentChoice === OPPONENT_DEFAULT
      ? defaultOpponentId
      : opponentChoice === OPPONENT_SURPRISE
        ? surpriseId
        : decks.some((deck) => deck.id === opponentChoice)
          ? opponentChoice
          : defaultOpponentId;
  const opponent = decks.find((deck) => deck.id === opponentId);

  // Every bot shortcut (Play vs Bot, starter links and each deck's Play) carries the same
  // visible Match setup; only the player's deck changes per shortcut. With the default
  // opponent the other starter follows the chosen deck, as before.
  const botLink = {
    opponent: "bot" as const,
    equippedId,
    level,
    ...(firstChoice === "random" ? {} : { first: firstChoice }),
    ...(opponentChoice === OPPONENT_DEFAULT ? {} : { p2: opponentId }),
  };
  const hrefFor = (p1?: string) =>
    playPracticeHref({
      ...botLink,
      ...(p1 ? { p1 } : {}),
    });
  const botHref = playPracticeHref(botLink);
  const hotseatHref = playPracticeHref({
    opponent: "hotseat",
    equippedId,
  });
  const tutorialHref = tutorialPracticeHref(equippedId);

  const equip = (id: string) => {
    writeEquippedDeck(id);
  };

  const localPackCards = useMemo(() => {
    const records = localRecords ?? [];
    const names: string[] = [];
    for (const id of [equipped?.id, opponent?.id]) {
      const record = records.find((entry) => entry.id === id);
      if (!record) continue;
      const list = record.list;
      names.push(list.legend, list.champion);
      for (const entry of list.mainDeck) names.push(entry.name);
      for (const entry of list.runes) names.push(entry.name);
      for (const entry of list.sideboard ?? []) names.push(entry.name);
      names.push(...list.battlefields);
    }
    return names.filter((name) => name !== "");
  }, [localRecords, equipped?.id, opponent?.id]);

  return (
    <main className={styles.page} data-testid="play-hub">
      <DeckSnapshotSync decks={serverDecks} />
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <p className={styles.overline}>Play</p>
          <h1>Choose your mode</h1>
          <p className={styles.sub}>
            Play online 1v1 first, or train offline against the bot and hot-seat. Every mode runs on
            your equipped deck — swap it any time from your saved decks.
          </p>
          <p className={styles.stats}>
            <span className={styles.statNumber}>{starters.length}</span> starter decks ·{" "}
            <span className={styles.statNumber}>{decks.length}</span> decks ready to play
          </p>
          {betaAccess ? (
            <nav
              className={styles.recordLinks}
              aria-label="Your record and community stats"
              data-testid="play-record-links"
            >
              <Link href="/you" className={styles.recordLink} data-testid="play-you-link">
                <User aria-hidden="true" size={15} strokeWidth={1.8} />
                Your match history
              </Link>
              <Link href="/stats" className={styles.recordLink} data-testid="play-stats-link">
                <ChartColumn aria-hidden="true" size={15} strokeWidth={1.8} />
                Global stats
              </Link>
              <Link
                href="/leaderboard"
                className={styles.recordLink}
                data-testid="play-leaderboard-link"
              >
                <Trophy aria-hidden="true" size={15} strokeWidth={1.8} />
                Leaderboard
              </Link>
            </nav>
          ) : null}
        </div>
        {equipped && (
          <section className={styles.equipped} aria-label="Equipped deck">
            <DeckCover artUrls={equipped.artUrls} size="large" />
            <div className={styles.eqText}>
              <p className={styles.overline}>Equipped deck</p>
              <p className={styles.eqName}>{equipped.name}</p>
              <p className={styles.eqMeta}>
                <DomainGlyphs domains={equipped.domains} />
                <span>{domainList(equipped.domains)}</span>
              </p>
              <p className={`${styles.eqMeta} ${styles.mono}`} data-testid="equipped-counts">
                {deckCounts(equipped)}
              </p>
            </div>
            <div className={styles.eqActions}>
              <span className={styles.chipGold}>
                <Check aria-hidden="true" size={12} />
                Valid
              </span>
              <a href="#saved-decks" className={styles.textLink}>
                Change deck
              </a>
            </div>
          </section>
        )}
      </header>

      <MatchHistory showFullHistory={betaAccess} />

      <section aria-labelledby="modes-title" className={styles.modesSection}>
        <h2 id="modes-title" className={styles.srOnly}>
          Game modes
        </h2>
        <div className={styles.modes}>
          <article
            className={`${styles.mode} ${styles.modeOnline}`}
            style={{ "--mode-accent": "var(--color-primary)" } as CSSProperties}
            data-testid="mode-online"
          >
            <span className={styles.modeIndex} aria-hidden="true">
              01
            </span>
            <div className={styles.modeMain}>
              <div className={styles.modeTitle}>
                <h3>Online 1v1</h3>
                <span className={styles.chipGold}>Live 1v1</span>
              </div>
              <p className={styles.modeDesc}>
                {betaAccess
                  ? "Play a live 1v1 over the internet: find a Casual opponent in the Match Finder, open a private room, or spectate a friend's table. Ranked queues need an account."
                  : "Play a live 1v1 over the internet: find a Casual opponent in the Match Finder, open a private room, or spectate a friend's table."}
              </p>
              <ul className={styles.features}>
                <li>
                  {betaAccess ? "Casual matchmaking and Ranked queues" : "Casual matchmaking"}
                </li>
                <li>Private rooms with invite codes</li>
                <li>Spectator view for friends</li>
              </ul>
              <div className={styles.tags}>
                <span className={styles.chip}>No downloads</span>
                <span className={styles.chip}>{betaAccess ? "Casual · Ranked" : "Casual"}</span>
                <span className={styles.chip}>Private rooms</span>
              </div>
              {!online && (
                <p className={styles.offlineNote} role="status" data-testid="mode-online-offline">
                  You&apos;re offline — online play needs a connection. Solo modes below still work.
                </p>
              )}
            </div>
            <div className={styles.modeCta}>
              <Link href="/online" className={styles.primary}>
                <Play aria-hidden="true" size={16} />
                Play online
              </Link>
            </div>
          </article>

          <article className={`${styles.mode} ${styles.modeBot}`} data-testid="mode-bot">
            <span className={styles.modeIndex} aria-hidden="true">
              02
            </span>
            <div className={styles.modeMain}>
              <div className={styles.modeTitle}>
                <h3>Play vs Bot</h3>
              </div>
              <p className={styles.modeDesc}>
                A full match against the bot with your equipped deck. Undo, a live turn log and
                seeded restarts are built in.
              </p>
              <ul className={styles.features}>
                <li>Full rules enforced by the engine</li>
                <li>Undo, redo and same-seed restarts</li>
                <li>Live turn log and card preview</li>
              </ul>
              <div className={styles.tags}>
                <span className={styles.chip}>Solo</span>
                <span className={styles.chip}>Full rules</span>
                <span className={styles.chip}>Seed restarts</span>
              </div>
            </div>
            <div className={styles.modeCta}>
              <Link href={botHref} className={styles.outline}>
                <Play aria-hidden="true" size={16} />
                Play vs Bot
              </Link>
            </div>
          </article>

          <article
            className={`${styles.mode} ${styles.modeHotseat}`}
            style={{ "--mode-accent": "var(--color-domain-calm)" } as CSSProperties}
            data-testid="mode-hotseat"
          >
            <span className={styles.modeIndex} aria-hidden="true">
              03
            </span>
            <div className={styles.modeMain}>
              <div className={styles.modeTitle}>
                <h3>Practice · Hot-seat</h3>
              </div>
              <p className={styles.modeDesc}>
                Play both sides on one device. Switch seats, reveal hands and step through a
                position at your own pace.
              </p>
              <ul className={styles.features}>
                <li>Play both sides locally on one screen</li>
                <li>Undo, redo and rewind the turn log</li>
                <li>Switch seats or reveal the opponent&apos;s hand</li>
              </ul>
              <div className={styles.tags}>
                <span className={styles.chip}>2 players</span>
                <span className={styles.chip}>Same device</span>
                <span className={styles.chip}>Practice controls</span>
              </div>
            </div>
            <div className={styles.modeCta}>
              <Link
                href={hotseatHref}
                className={styles.outline}
                aria-label="Start hot-seat practice"
              >
                <Users aria-hidden="true" size={16} />
                Start practice
              </Link>
            </div>
          </article>

          <article
            className={`${styles.mode} ${styles.modeStarter}`}
            style={{ "--mode-accent": "var(--color-domain-order)" } as CSSProperties}
            data-testid="mode-starters"
          >
            <span className={styles.modeIndex} aria-hidden="true">
              04
            </span>
            <div className={styles.modeMain}>
              <div className={styles.modeTitle}>
                <h3>Starter decks</h3>
              </div>
              <p className={styles.modeDesc}>
                Jump straight in with the two real starter decks: 40 main, 12 runes and 3
                battlefields each.
              </p>
              <ul className={styles.starterList}>
                {starters.map((deck) => (
                  <li key={deck.id}>
                    <Link
                      href={hrefFor(deck.id)}
                      className={styles.starterLink}
                      aria-label={`Play ${deck.name}`}
                    >
                      <DeckCover artUrls={deck.artUrls} size="small" />
                      <span className={styles.starterText}>
                        <span className={styles.starterName}>{deck.name}</span>
                        <span className={styles.starterMeta}>{domainList(deck.domains)}</span>
                      </span>
                      <ArrowRight aria-hidden="true" size={16} />
                    </Link>
                  </li>
                ))}
              </ul>
              <div className={styles.tags}>
                <span className={styles.chip}>{starters.length} decks ready</span>
                <span className={styles.chip}>Valid lists</span>
                <span className={styles.chip}>Fury / Chaos · Body / Order</span>
              </div>
            </div>
            <div className={styles.modeCta}>
              <Link href="/decks" className={styles.outline}>
                <LibraryBig aria-hidden="true" size={16} />
                Browse decks
              </Link>
            </div>
          </article>
        </div>
      </section>

      <GuidedTutorialBlock />

      <section
        className={styles.tutorial}
        aria-labelledby="tutorial-title"
        data-testid="tutorial-block"
      >
        <div className={styles.tutorialCopy}>
          <p className={styles.overline}>First steps · First match</p>
          <h2 id="tutorial-title" className={styles.tutorialTitle}>
            {completedFirstMatch ? "Replay the first match" : "First match with tips"}
          </h2>
          <p className={styles.tutorialDesc}>
            {completedFirstMatch
              ? "Play the Easy bot again with first-match tips turned back on. Tips cover the mulligan, your first turn, the chain and scoring; Help replays them any time."
              : "New to Riftbound? Play the Easy bot with a few tips along the way: mulligan, your first turn, the chain and scoring. Help replays them any time."}
          </p>
        </div>
        <Link
          href={tutorialHref}
          className={`${styles.outline} ${styles.tutorialCta}`}
          data-testid="tutorial-cta"
          onClick={() => replayTips()}
        >
          <GraduationCap aria-hidden="true" size={16} />
          {completedFirstMatch ? "Replay first match" : "Start first match"}
        </Link>
      </section>

      <section className={styles.setup} aria-labelledby="setup-title" data-testid="prematch">
        <div className={styles.setupHead}>
          <p className={styles.overline}>Play vs Bot</p>
          <h2 id="setup-title">Match setup</h2>
        </div>
        <div className={styles.setupGrid}>
          <div className={styles.setupField}>
            <span className={styles.setupLabel}>Your deck</span>
            <p className={styles.setupValue} data-testid="setup-your-deck">
              {equipped?.name}
            </p>
            {equipped && equipped.unscriptedCount > 0 && (
              <p className={styles.deckWarning} data-testid="setup-warning-you">
                {unscriptedWarning(equipped.unscriptedCount)}
              </p>
            )}
          </div>
          <div className={styles.setupField}>
            <label className={styles.setupLabel} htmlFor="setup-opponent">
              Opponent deck
            </label>
            <select
              id="setup-opponent"
              className={styles.select}
              value={opponentChoice}
              onChange={(event) => {
                setOpponentChoice(event.target.value);
                if (event.target.value === OPPONENT_SURPRISE) setSurpriseRoll(Math.random());
              }}
            >
              <option value={OPPONENT_DEFAULT}>
                Default ({decks.find((deck) => deck.id === defaultOpponentId)?.name ?? "starter"})
              </option>
              <option value={OPPONENT_SURPRISE}>Surprise me</option>
              <optgroup label="Starters">
                {starters.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {opponentOptionLabel(deck)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Tournament decks">
                {tournamentDecks.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {opponentOptionLabel(deck)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Your decks">
                {yourDecks.length === 0 ? (
                  <option value="" disabled>
                    No saved decks yet
                  </option>
                ) : (
                  yourDecks.map((deck) => (
                    <option key={deck.id} value={deck.id}>
                      {opponentOptionLabel(deck)}
                    </option>
                  ))
                )}
              </optgroup>
            </select>
            {opponentChoice === OPPONENT_SURPRISE && opponent && (
              <p className={styles.setupHint}>Today&apos;s pick: {opponent.name}</p>
            )}
            {opponent?.kind === "tournament" && opponent.tournament !== undefined && (
              <p className={styles.setupHint} data-testid="setup-opponent-tournament">
                {opponent.legendName} · {placementLabel(opponent.tournament.placement)} ·{" "}
                {opponent.tournament.event} ·{" "}
                {tournamentDateLabel({
                  date: opponent.tournament.date,
                  endDate: opponent.tournament.endDate,
                })}{" "}
                · {opponent.tournament.players} players
              </p>
            )}
            {opponent && opponent.unscriptedCount > 0 && (
              <p className={styles.deckWarning} data-testid="setup-warning-opponent">
                {unscriptedWarning(opponent.unscriptedCount)}
              </p>
            )}
          </div>
          <div className={styles.setupField} role="group" aria-label="Bot level">
            <span className={styles.setupLabel} aria-hidden="true">
              Bot level
            </span>
            <div className={styles.segmented}>
              {BOT_LEVELS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={styles.segment}
                  aria-pressed={level === option}
                  onClick={() => setLevelChoice(option)}
                >
                  {BOT_LEVEL_LABELS[option]}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.setupField} role="group" aria-label="Who goes first">
            <span className={styles.setupLabel} aria-hidden="true">
              Who goes first
            </span>
            <div className={styles.segmented}>
              {FIRST_CHOICES.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className={styles.segment}
                  aria-pressed={firstChoice === value}
                  onClick={() => setFirstChoice(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className={styles.offlinePackSlot}>
          <OfflinePack
            p1={equipped?.id ?? equippedId}
            p2={opponent?.id ?? opponentId}
            p1Label={equipped?.name}
            p2Label={opponent?.name}
            extraCardNames={localPackCards}
          />
        </div>
      </section>

      <div className={styles.lower}>
        <section id="saved-decks" aria-labelledby="saved-title" className={styles.saved}>
          <div className={styles.sectionHead}>
            <div>
              <p className={styles.overline}>Your decks</p>
              <h2 id="saved-title">Saved decks</h2>
            </div>
            <Link href="/decks/new" className={styles.textLink}>
              New deck
              <Plus aria-hidden="true" size={14} />
            </Link>
          </div>
          <ul className={styles.deckList}>
            {allDecks.map((deck) => {
              const isEquipped = deck.id === equippedId;
              return (
                <li key={deck.id} className={styles.deckRow} data-testid={`deck-${deck.id}`}>
                  <DeckCover artUrls={deck.artUrls} size="large" />
                  <div className={styles.deckText}>
                    <p className={styles.deckName}>
                      {deck.name}
                      <DomainGlyphs domains={deck.domains} />
                    </p>
                    <p className={styles.deckMeta}>
                      {deck.kind === "starter"
                        ? "Starter"
                        : deck.kind === "tournament"
                          ? "Tournament deck"
                          : deck.kind === "local"
                            ? "Local draft"
                            : "Saved deck"}{" "}
                      · {domainList(deck.domains)} · {deckCounts(deck)}
                    </p>
                    {deck.kind === "tournament" && deck.tournament !== undefined && (
                      <p className={styles.deckMeta} data-testid={`deck-tournament-${deck.id}`}>
                        {placementLabel(deck.tournament.placement)} · {deck.tournament.event} ·{" "}
                        {tournamentDateLabel({
                          date: deck.tournament.date,
                          endDate: deck.tournament.endDate,
                        })}
                      </p>
                    )}
                    {deck.unscriptedCount > 0 && (
                      <p className={styles.deckWarning} data-testid="deck-support-warning">
                        {unscriptedWarning(deck.unscriptedCount)}
                      </p>
                    )}
                  </div>
                  <div className={styles.deckActions}>
                    {deck.kind !== "starter" && deck.isLegal && (
                      <Link
                        href={hrefFor(deck.id)}
                        className={styles.outlineButton}
                        aria-label={`Play ${deck.name}`}
                        data-testid={`deck-play-${deck.id}`}
                      >
                        <Play aria-hidden="true" size={14} />
                        Play
                      </Link>
                    )}
                    {!deck.isLegal ? (
                      <span className={styles.chip} data-testid="deck-draft">
                        Draft
                      </span>
                    ) : isEquipped ? (
                      <span className={styles.chipGold}>
                        <Check aria-hidden="true" size={12} />
                        Equipped
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={styles.outlineButton}
                        aria-label={`Equip ${deck.name}`}
                        onClick={() => equip(deck.id)}
                      >
                        Equip
                      </button>
                    )}
                    {deck.editHref && (
                      <Link
                        href={deck.editHref}
                        className={styles.ghostLink}
                        aria-label={`Open ${deck.name}`}
                      >
                        Open
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
            <li>
              <Link href="/decks/new" className={styles.newDeck} aria-label="Build a deck">
                <span className={styles.newDeckPlus} aria-hidden="true">
                  <Plus size={18} />
                </span>
                <span className={styles.deckText}>
                  <span className={styles.deckName}>New deck</span>
                  <span className={styles.deckMeta}>Start from scratch or duplicate a starter</span>
                </span>
                <span className={styles.textLink}>
                  Build a deck
                  <ArrowRight aria-hidden="true" size={14} />
                </span>
              </Link>
            </li>
          </ul>
          {savedDecksUnavailable && <PersistenceNotice testId="play-decks-unavailable" />}
        </section>

        <aside className={styles.checklist} aria-labelledby="primer-title">
          <p className={styles.overline}>
            <BookOpen aria-hidden="true" size={14} />
            First match
          </p>
          <h2 id="primer-title">New to Riftbound?</h2>
          <p className={styles.primerLead}>How a turn works, in three steps.</p>
          <ol className={styles.steps}>
            <li className={styles.step}>
              <span className={styles.stepNumber}>01</span>
              <div>
                <h3>Channel runes</h3>
                <p>Ready runes pay for cards and abilities. Each turn you channel 2 more.</p>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNumber}>02</span>
              <div>
                <h3>Play units and spells</h3>
                <p>Units go to your Base or a battlefield. Spells resolve through the Chain.</p>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNumber}>03</span>
              <div>
                <h3>Conquer and hold</h3>
                <p>Conquer a battlefield you control. First to 8 points wins the match.</p>
              </div>
            </li>
          </ol>
          <p className={styles.checkFoot}>
            Turn log, undo and same-seed restarts are available in every local match.
          </p>
        </aside>
      </div>
    </main>
  );
}
