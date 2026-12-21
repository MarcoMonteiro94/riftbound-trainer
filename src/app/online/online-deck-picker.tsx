"use client";

/**
 * Picker de deck compartilhado pelo hub (`/online`) e pelo lobby da sala:
 * radios com arte real, nome, meta, badge Legal/Not legal, bloco de issues do
 * deck inválido com link para o editor e ações Use deck / Cancel. O servidor
 * continua sendo a autoridade final de legalidade ao entrar na fila ou na sala.
 */

import { LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { CardImage } from "@/components/cards";
import { deckMeta, deckOptionKey, deckOptionSlug, type OnlineDeckOption } from "./online-decks";
import styles from "./online.module.css";

export function DeckArt({
  option,
  size = "row",
}: {
  readonly option: Pick<OnlineDeckOption, "artUrls" | "name">;
  readonly size?: "row" | "small" | "feature";
}) {
  const src = option.artUrls?.find((url): url is string => typeof url === "string" && url !== "");
  const frame =
    size === "small"
      ? styles.deckArtSmallFrame
      : size === "feature"
        ? styles.deckArtFeatureFrame
        : styles.deckArtFrame;
  return (
    <CardImage
      src={src ?? null}
      sizes={size === "small" ? "32px" : size === "feature" ? "68px" : "46px"}
      frameClassName={frame}
      fallback={<span className={styles.deckArtFallback} aria-hidden="true" />}
    />
  );
}

export function DeckBadge({ legal }: { readonly legal: boolean }) {
  return (
    <span className={`${styles.badge} ${legal ? styles.badgeOk : styles.badgeBad}`}>
      {legal ? "Legal" : "Not legal"}
    </span>
  );
}

export interface OnlineDeckPickerProps {
  readonly decks: readonly OnlineDeckOption[];
  /** Key of the draft option (`deckOptionKey`) currently highlighted. */
  readonly selectedKey: string | undefined;
  readonly onSelect: (key: string) => void;
  readonly onUse: (option: OnlineDeckOption) => void;
  readonly onCancel?: () => void;
  readonly title?: string;
  readonly hint?: string;
}

export function OnlineDeckPicker({
  decks,
  selectedKey,
  onSelect,
  onUse,
  onCancel,
  title = "Choose a deck",
  hint = "Starters and saved decks",
}: OnlineDeckPickerProps) {
  const issuesId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const selected = decks.find((option) => deckOptionKey(option) === selectedKey);
  const legal = selected?.isLegal === true;
  const issues = selected?.issues ?? [];

  useEffect(() => {
    const current = listRef.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (onCancel === undefined) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className={styles.picker} data-testid="deck-picker">
      <div className={styles.pickerHead}>
        <h3 className={styles.pickerTitle}>{title}</h3>
        <span className={styles.hint}>{hint}</span>
      </div>
      <div className={styles.pickerList} role="radiogroup" aria-label={title} ref={listRef}>
        {decks.map((option) => {
          const key = deckOptionKey(option);
          const checked = key === selectedKey;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={checked}
              className={styles.deckOption}
              data-testid={`deck-option-${deckOptionSlug(key)}`}
              onClick={() => onSelect(key)}
            >
              <DeckArt option={option} size="small" />
              <span className={styles.deckOptInfo}>
                <span className={styles.deckOptName}>{option.name}</span>
                <span className={styles.deckOptMeta}>{deckMeta(option)}</span>
              </span>
              <DeckBadge legal={option.isLegal} />
              <span className={styles.radioDot} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {selected !== undefined && !legal ? (
        <div className={styles.pickerIssues} id={issuesId} data-testid="deck-issues" role="status">
          <p className={styles.pickerIssuesTitle}>This deck isn&apos;t legal.</p>
          {issues.length > 0 ? (
            <ul>
              {issues.map((issue, index) => (
                <li key={`${index}:${issue}`}>{issue}</li>
              ))}
            </ul>
          ) : null}
          <Link
            href={selected.editHref ?? "/decks"}
            className={styles.linkBtn}
            data-testid="fix-deck"
          >
            <LockKeyhole aria-hidden="true" size={14} />
            Fix in deck editor
          </Link>
        </div>
      ) : null}
      <div className={styles.pickerActions}>
        <button
          type="button"
          className={styles.primary}
          data-testid="deck-use"
          disabled={!legal}
          aria-describedby={!legal ? issuesId : undefined}
          onClick={() => {
            if (selected !== undefined && legal) onUse(selected);
          }}
        >
          Use deck
        </button>
        {onCancel === undefined ? null : (
          <button
            type="button"
            className={styles.secondary}
            data-testid="deck-cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
