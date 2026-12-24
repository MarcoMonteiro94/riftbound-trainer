"use client";

import { useUpdateHold } from "@/components/offline/use-update-hold";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  BATTLEFIELD_COUNT,
  mainDeckCounterText,
  MAX_SIDEBOARD_SIZE,
  MIN_MAIN_DECK_SIZE,
  previewDeckImport,
  RUNE_COUNT,
  type CatalogCard,
} from "@/lib/sim/cards";
import { CardImage } from "@/components/cards";
import { createDeckAction } from "./actions";
import { DECK_NAME_MAX } from "@/lib/deck-limits";
import { writeLocalDeck } from "./local-deck";
import styles from "./import-deck.module.css";

export interface ImportDeckProps {
  readonly catalog: readonly CatalogCard[];
}

/** Paste a list, see what was read (warnings by line, legality), then save it as a deck. */
export function ImportDeck({ catalog }: ImportDeckProps) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  useUpdateHold(text.trim() !== "" || name.trim() !== "" ? "unsaved" : null);
  const [pending, startTransition] = useTransition();

  const preview = useMemo(() => previewDeckImport(text, catalog), [text, catalog]);
  const { list, cards, unrecognized, lineWarnings, listNotes, issues, counts, unsupported } =
    preview;
  const unsupportedCopies = unsupported.reduce((total, card) => total + card.count, 0);
  const legal = preview.ready && issues.length === 0;

  const saveBlocked = !preview.ready || name.trim() === "" || pending;
  const saveHint = preview.empty
    ? "Paste a list to import it."
    : !preview.ready
      ? "The list needs a Legend and a Chosen Champion."
      : name.trim() === ""
        ? "Name the deck to save."
        : legal
          ? null
          : "It saves as a draft; fix it in the editor.";
  const nameDescribedBy =
    [saveHint ? "import-save-hint" : null, error ? "import-save-error" : null]
      .filter(Boolean)
      .join(" ") || undefined;

  // Sem banco (#759): o mesmo clique em "Save deck" já grava o rascunho local.
  function saveLocal() {
    const record = writeLocalDeck({ name: name.trim(), list, isLegal: legal });
    router.push(`/decks/local/${record.id}?saved=1`);
  }

  function onSave() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await createDeckAction({ name, list });
        if (!result.ok) {
          if (result.code === "unavailable") {
            saveLocal();
            return;
          }
          setError([result.error, ...(result.fieldErrors ?? [])].join(" "));
          return;
        }
        router.push(`/decks/${result.value.deck.id}?saved=1`);
      } catch {
        setError("Couldn't save the deck. Your list is still on this page.");
      }
    });
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href="/decks" className={styles.back}>
          ← Deck list
        </Link>
        <h1 className={styles.title}>Import list</h1>
      </div>

      <section className={styles.save} aria-label="Save imported deck" data-testid="import-save">
        <div className={styles.saveRow}>
          <label className={styles.field}>
            <span className={styles.label}>Deck name</span>
            <input
              className={styles.nameInput}
              value={name}
              maxLength={DECK_NAME_MAX}
              placeholder="Name your deck"
              readOnly={pending}
              aria-describedby={nameDescribedBy}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </label>
          <button
            type="button"
            className={styles.primary}
            aria-disabled={saveBlocked}
            onClick={() => {
              if (!saveBlocked) onSave();
            }}
          >
            {pending ? "Saving…" : "Save deck"}
          </button>
        </div>
        <div className={styles.hintSlot}>
          {saveHint && (
            <p id="import-save-hint" className={styles.hint} data-testid="import-save-hint">
              {saveHint}
            </p>
          )}
        </div>
        <p
          id="import-save-error"
          role={error ? "alert" : "status"}
          className={`${error ? styles.error : styles.muted} ${styles.feedback}`}
          data-testid="import-error"
        >
          {error}
        </p>
      </section>

      <div className={styles.layout}>
        <section className={styles.input} aria-label="Deck list">
          <label className={styles.field}>
            <span className={styles.label}>Deck list</span>
            <textarea
              className={styles.textarea}
              data-testid="import-text"
              value={text}
              rows={14}
              spellCheck={false}
              autoCapitalize="off"
              placeholder={"Legend:\n1 Annie - Dark Child\n\nMain Deck:\n3 Incinerate\n..."}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
            />
          </label>
          <p className={styles.muted}>
            One card per line, like “3 Incinerate” or “Incinerate x3”. Sections (Legend, Champion,
            Main Deck, Runes, Battlefields, Sideboard) are optional, and Piltover Archive exports
            work as they are.
          </p>
        </section>

        <section className={styles.preview} aria-label="Preview" data-testid="import-preview">
          {preview.empty ? (
            <div className={styles.empty} data-testid="import-empty">
              <p className={styles.emptyTitle}>Nothing to preview yet.</p>
              <p className={styles.muted}>Paste a list and the deck it makes shows up here.</p>
            </div>
          ) : (
            <>
              <dl className={styles.summary}>
                <div>
                  <dt className={styles.label}>Legend</dt>
                  <dd data-testid="import-legend">{list.legend || "Not found"}</dd>
                </div>
                <div>
                  <dt className={styles.label}>Chosen Champion</dt>
                  <dd data-testid="import-champion">{list.champion || "Not found"}</dd>
                </div>
              </dl>
              <div className={styles.counters}>
                <Counter
                  id="main"
                  label="Main Deck"
                  text={mainDeckCounterText(counts.main)}
                  target={MIN_MAIN_DECK_SIZE}
                  met={counts.main >= MIN_MAIN_DECK_SIZE}
                />
                <Counter
                  id="runes"
                  label="Runes"
                  value={counts.runes}
                  target={RUNE_COUNT}
                  met={counts.runes === RUNE_COUNT}
                />
                <Counter
                  id="battlefields"
                  label="Battlefields"
                  value={counts.battlefields}
                  target={BATTLEFIELD_COUNT}
                  met={counts.battlefields === BATTLEFIELD_COUNT}
                />
                <Counter
                  id="sideboard"
                  label="Sideboard"
                  value={counts.sideboard}
                  target={MAX_SIDEBOARD_SIZE}
                  met={counts.sideboard <= MAX_SIDEBOARD_SIZE}
                />
              </div>
              <p
                className={legal ? styles.statusLegal : styles.statusDraft}
                data-testid="import-status"
              >
                {legal
                  ? "Legal deck"
                  : !preview.ready
                    ? "Draft · needs a Legend and a Chosen Champion"
                    : `Draft · ${issues.length === 1 ? "1 issue" : `${issues.length} issues`}`}
              </p>

              <div className={styles.group} data-testid="import-cards">
                <h2 className={styles.sectionTitle}>Cards read</h2>
                {unrecognized.length > 0 && (
                  <ul className={styles.cardList} data-testid="import-unrecognized">
                    {unrecognized.map((u) => (
                      <li
                        key={u.line}
                        className={styles.cardRow}
                        data-state={u.reason}
                        data-line={u.line}
                      >
                        <span className={styles.thumbMissing} aria-hidden="true">
                          ?
                        </span>
                        <span className={styles.cardName}>
                          {u.text}
                          <small className={styles.rowNote}>
                            {u.reason === "ambiguous"
                              ? `Line ${u.line} · Matches more than one card`
                              : `Line ${u.line} · Not in the catalog`}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {cards.map((section) => (
                  <div key={section.id} data-section={section.id}>
                    <h3 className={styles.label}>
                      {section.label}
                      <span className={styles.muted}> · {sectionTotal(section.rows)}</span>
                    </h3>
                    <ul className={styles.cardList}>
                      {section.rows.map((row) => (
                        <li
                          key={row.name}
                          className={styles.cardRow}
                          data-state={row.state}
                          data-card-name={row.name}
                        >
                          <CardImage
                            src={row.imageUrl}
                            sizes="44px"
                            landscape={row.landscape}
                            frameClassName={row.landscape ? styles.thumbWide : styles.thumb}
                            fallback={
                              <span className={styles.thumbMissing} aria-hidden="true">
                                ?
                              </span>
                            }
                          />
                          <span className={styles.cardName}>{row.name}</span>
                          <span className={styles.cardCount} data-testid="import-card-count">
                            ×{row.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {lineWarnings.length > 0 && (
                <div className={styles.group}>
                  <h2 className={styles.sectionTitle} data-testid="import-skipped-title">
                    {lineWarnings.length === 1
                      ? "1 line skipped"
                      : `${lineWarnings.length} lines skipped`}
                  </h2>
                  <ul className={styles.warnings} data-testid="import-warnings">
                    {lineWarnings.map((w, i) => (
                      <li key={i} data-line={w.line ?? undefined}>
                        {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {listNotes.length > 0 && (
                <div className={styles.group}>
                  <h2 className={styles.sectionTitle}>Notes</h2>
                  <ul className={styles.warnings} data-testid="import-notes">
                    {listNotes.map((w, i) => (
                      <li key={i}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {unsupported.length > 0 && (
                <div className={styles.group}>
                  <h2 className={styles.sectionTitle}>Rules support</h2>
                  <p className={styles.muted} data-testid="import-unsupported-summary">
                    {unsupportedCopies === 1
                      ? "1 card has no rules script and will play without rules text."
                      : `${unsupportedCopies} cards have no rules scripts and will play without rules text.`}
                  </p>
                  <ul className={styles.unsupported} data-testid="import-unsupported">
                    {unsupported.map((card) => (
                      <li key={card.name} data-card-name={card.name}>
                        {card.count > 1 ? `${card.name} ×${card.count}` : card.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {issues.length > 0 && (
                <div className={styles.group}>
                  <h2 className={styles.sectionTitle}>Legality</h2>
                  <ul className={styles.issues} data-testid="import-issues">
                    {issues.map((issue) => (
                      <li key={issue.code} data-issue={issue.code}>
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

const sectionTotal = (rows: readonly { readonly count: number }[]) =>
  rows.reduce((total, row) => total + row.count, 0);

function Counter(props: {
  id: string;
  label: string;
  value?: number;
  text?: string;
  target: number;
  met: boolean;
}) {
  return (
    <div className={styles.counter} data-met={props.met}>
      <span className={styles.label}>{props.label}</span>
      <span className={styles.counterValue} data-testid={`import-counter-${props.id}`}>
        {props.text ?? `${props.value}/${props.target}`}
      </span>
    </div>
  );
}
