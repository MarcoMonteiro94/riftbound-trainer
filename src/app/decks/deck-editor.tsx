"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { CardImage, CardTile, DomainGlyph } from "@/components/cards";
import type { SavedDeck } from "@/lib/db/decks";
import {
  addBlockReason,
  addCard,
  averageEnergyCost,
  cardRulesSupport,
  BATTLEFIELD_COUNT,
  candidatesFor,
  catalogDomains,
  championOptions,
  costCurve,
  CURVE_MAX_COST,
  deckBreakdown,
  deckCounts,
  emptyDeckList,
  filterByDomain,
  filterCatalog,
  findLegend,
  legendOptions,
  MIN_MAIN_DECK_SIZE,
  removeCard,
  RUNE_COUNT,
  setChampion,
  setLegend,
  unsupportedCardCount,
  validateDeck,
  EMPTY_FILTERS,
  type CatalogCard,
  type DeckList,
  type DeckSlotKind,
  type DomainFilter,
} from "@/lib/sim/cards";
import { DOMAINS, type CardType } from "@/lib/sim/engine";
import { createDeckAction, deleteDeckAction, updateDeckAction } from "./actions";
import { DeckExport } from "./deck-export";
import { DECK_NAME_MAX } from "./deck-handlers";
import { deleteLocalDeck, isLocalDeckId, writeLocalDeck } from "./local-deck";
import styles from "./deck-editor.module.css";

const PAGE_SIZE = 40;
const COSTS = Array.from({ length: CURVE_MAX_COST + 1 }, (_, i) => i);

const SLOT_TABS: { slot: DeckSlotKind; label: string }[] = [
  { slot: "main", label: "Main Deck" },
  { slot: "rune", label: "Runes" },
  { slot: "battlefield", label: "Battlefields" },
];

const TYPE_LABEL: Record<"unit" | "gear" | "spell", string> = {
  unit: "Units",
  gear: "Gear",
  spell: "Spells",
};

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; local?: boolean }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string };

const snapshot = (name: string, list: DeckList) => JSON.stringify([name.trim(), list]);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface DeckEditorInitial {
  readonly id: string;
  readonly name: string;
  readonly list: DeckList;
}

export interface DeckEditorProps {
  readonly initial: SavedDeck | DeckEditorInitial | null;
  readonly catalog: readonly CatalogCard[];
  /** The deck was just created (`?saved=1`): open with the "Saved" message. */
  readonly justCreated?: boolean;
}

/** The deck builder workspace: setup and validation, the filtered catalog, the deck panel. */
export function DeckEditor({ initial, catalog, justCreated = false }: DeckEditorProps) {
  const router = useRouter();
  const [id, setId] = useState(initial?.id ?? null);
  const [name, setName] = useState(initial?.name ?? "");
  const [list, setList] = useState<DeckList>(initial?.list ?? emptyDeckList());
  const [saved, setSaved] = useState(initial ? snapshot(initial.name, initial.list) : null);
  const [save, setSave] = useState<SaveState>(
    justCreated ? { kind: "saved", local: isLocalDeckId(initial?.id ?? "") } : { kind: "idle" },
  );
  const [notice, setNotice] = useState<{
    readonly kind: "error" | "warning";
    readonly message: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [slot, setSlot] = useState<DeckSlotKind>("main");
  const [q, setQ] = useState("");
  const [type, setType] = useState<CardType | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [domain, setDomain] = useState<DomainFilter | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [pane, setPane] = useState<"cards" | "deck">(initial ? "deck" : "cards");

  const legend = findLegend(list, catalog);
  const legends = useMemo(() => legendOptions(catalog), [catalog]);
  const champions = useMemo(() => championOptions(catalog, legend), [catalog, legend]);
  const counts = deckCounts(list);
  const curve = useMemo(() => costCurve(list, catalog), [list, catalog]);
  const curveMax = Math.max(1, ...curve);
  const average = useMemo(() => averageEnergyCost(list, catalog), [list, catalog]);
  const breakdown = useMemo(() => deckBreakdown(list, catalog), [list, catalog]);
  const unsupportedMain = useMemo(
    () => unsupportedCardCount(list, catalog, "main"),
    [list, catalog],
  );
  const ready = legend !== undefined && list.champion !== "";
  const issues = useMemo(() => (ready ? validateDeck(list, catalog) : []), [ready, list, catalog]);
  const legal = ready && issues.length === 0;
  const dirty = snapshot(name, list) !== saved;

  const candidates = useMemo(() => candidatesFor(catalog, legend, slot), [catalog, legend, slot]);
  const domainOptions = useMemo(() => catalogDomains(candidates, legend), [candidates, legend]);
  const results = useMemo(
    () =>
      filterByDomain(
        filterCatalog(candidates, {
          ...EMPTY_FILTERS,
          q: q.trim(),
          type: slot === "main" ? type : null,
          costs: slot === "main" && cost !== null ? [cost] : [],
        }),
        domain,
      ),
    [candidates, q, type, cost, slot, domain],
  );

  function edit(next: DeckList) {
    setList(next);
    setNotice(null);
    setSave({ kind: "idle" });
  }

  function add(card: CatalogCard, target: DeckSlotKind) {
    const reason = addBlockReason(list, card, target, catalog);
    if (reason !== null) {
      setNotice({ kind: "error", message: reason });
      return;
    }
    edit(addCard(list, card, target, catalog));
    if (!cardRulesSupport(card)) {
      setNotice({
        kind: "warning",
        message: `${card.name} has no rules script yet: it will play without rules text.`,
      });
    }
  }

  function addByName(cardName: string, target: DeckSlotKind) {
    const card = catalog.find((entry) => entry.name === cardName);
    if (card) add(card, target);
    else
      setNotice({
        kind: "error",
        message: `${cardName} is missing from the catalog. Remove it from the deck.`,
      });
  }

  function resetFilters(next: DeckSlotKind) {
    setSlot(next);
    setQ("");
    setType(null);
    setCost(null);
    setDomain(null);
    setShown(PAGE_SIZE);
  }

  function pickDomain(next: DomainFilter | null) {
    setDomain(next);
    setShown(PAGE_SIZE);
  }

  function saveLocal() {
    if (!ready || name.trim() === "") return;
    const record = writeLocalDeck({
      ...(id && isLocalDeckId(id) ? { id } : {}),
      name: name.trim(),
      list,
      isLegal: legal,
    });
    setName(record.name);
    setSaved(snapshot(record.name, record.list));
    setSave({ kind: "saved", local: true });
    setPane("deck");
    if (id !== record.id) {
      setId(record.id);
      router.replace(`/decks/local/${record.id}?saved=1`);
    }
  }

  function onSave() {
    if (isLocalDeckId(id ?? "")) {
      saveLocal();
      return;
    }
    setSave({ kind: "saving" });
    startTransition(async () => {
      try {
        const input = { name, list };
        const result = id
          ? await updateDeckAction({ id, ...input })
          : await createDeckAction(input);
        if (!result.ok) {
          if (result.code === "unavailable") {
            setSave({ kind: "unavailable", message: result.error });
            setPane("deck");
            return;
          }
          setSave({
            kind: "error",
            message: [result.error, ...(result.fieldErrors ?? [])].join(" "),
          });
          setPane("deck");
          return;
        }
        const deck = result.value.deck;
        setName(deck.name);
        setSaved(snapshot(deck.name, deck.list));
        setSave({ kind: "saved" });
        setPane("deck");
        if (!id) {
          setId(deck.id);
          router.replace(`/decks/${deck.id}?saved=1`);
        }
      } catch {
        setSave({ kind: "error", message: "Couldn't save the deck. Your changes are still here." });
        setPane("deck");
      }
    });
  }

  function onDelete() {
    if (!id || pending) return;
    if (isLocalDeckId(id)) {
      deleteLocalDeck(id);
      router.push("/decks");
      return;
    }
    setDeleteError(null);
    startTransition(async () => {
      try {
        const result = await deleteDeckAction(id);
        if (!result.ok && result.code !== "not_found") {
          setDeleteError(result.error);
          return;
        }
        router.push("/decks");
      } catch {
        setDeleteError("Couldn't delete the deck. Your deck is still here.");
      }
    });
  }

  const saveBlocked = !ready || name.trim() === "" || pending;
  const saveHint = !legend
    ? "Choose a Legend to save."
    : list.champion === ""
      ? "Choose a Chosen Champion to save."
      : name.trim() === ""
        ? "Name the deck to save."
        : null;
  const legendCard = legend;
  const championCard = catalog.find((entry) => entry.name === list.champion);
  const domainRows = DOMAINS.filter((d) => legend?.domains.includes(d) || breakdown.domains[d] > 0);
  const showColorless = breakdown.domains.colorless > 0;

  return (
    <div className={styles.editor} data-testid="deck-editor" data-pane={pane}>
      <header className={styles.head}>
        <div className={styles.headTop}>
          <div className={styles.titleBlock}>
            <Link href="/decks" className={styles.back}>
              ← Deck list
            </Link>
            <h1 className={styles.title}>{id ? "Edit deck" : "New deck"}</h1>
          </div>

          <div className={styles.counts} aria-label="Deck counts">
            <Counter
              id="main"
              label="Main"
              value={counts.main}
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
          </div>

          <div className={styles.actions}>
            <Link href="/decks/import" className={styles.secondary}>
              Import list
            </Link>
            <button
              type="button"
              className={styles.primary}
              aria-disabled={saveBlocked}
              onClick={() => {
                if (!saveBlocked) onSave();
              }}
            >
              {save.kind === "saving"
                ? "Saving…"
                : isLocalDeckId(id ?? "")
                  ? "Save draft"
                  : id
                    ? "Save changes"
                    : "Save deck"}
            </button>
            {id && legal && !dirty && !pending && !confirmDelete && (
              <Link href={`/practice?p1=${encodeURIComponent(id)}`} className={styles.play}>
                Play in practice
              </Link>
            )}
            {id && !confirmDelete && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setConfirmDelete(true)}
              >
                Delete deck
              </button>
            )}
          </div>
        </div>

        <div className={styles.statusRow}>
          <div className={styles.legality} data-testid="legality" data-legal={legal}>
            <span
              className={
                legal ? styles.statusLegal : ready ? styles.statusIssue : styles.statusDraft
              }
              data-testid="legality-status"
            >
              {legal
                ? "Legal deck"
                : !ready
                  ? "Draft · choose a Legend and a Chosen Champion"
                  : `Draft · ${issues.length === 1 ? "1 issue" : `${issues.length} issues`}`}
            </span>
            {issues.length > 0 && (
              <ul className={styles.issues} data-testid="issues">
                {issues.map((issue) => (
                  <li key={issue.code} data-issue={issue.code}>
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p
            role="status"
            className={notice ? styles.notice : styles.noticeEmpty}
            data-testid="deck-notice"
            data-tone={notice?.kind}
          >
            {notice?.message}
          </p>
          {save.kind === "unavailable" ? (
            <>
              <p role="alert" className={styles.error} data-testid="save-status">
                {save.message}
              </p>
              <button
                type="button"
                className={styles.secondary}
                aria-disabled={saveBlocked}
                onClick={() => {
                  if (!saveBlocked) saveLocal();
                }}
              >
                Save draft locally
              </button>
            </>
          ) : (
            <p
              role="status"
              className={save.kind === "error" ? styles.error : styles.saveStatus}
              data-testid="save-status"
            >
              {save.kind === "saved" && !dirty
                ? isLocalDeckId(id ?? "")
                  ? legal
                    ? "Saved as a legal local draft."
                    : "Saved as a local draft."
                  : legal
                    ? "Saved as a legal deck."
                    : "Saved as a draft."
                : save.kind === "error"
                  ? save.message
                  : dirty && id
                    ? "Unsaved changes."
                    : ""}
            </p>
          )}
          {saveHint && <p className={styles.hint}>{saveHint}</p>}
        </div>

        {id && confirmDelete && (
          <div className={styles.confirm} role="group" aria-label="Confirm deletion">
            <p>Delete this deck for good?</p>
            <div className={styles.confirmButtons}>
              <button
                type="button"
                className={styles.danger}
                onClick={onDelete}
                aria-disabled={pending}
              >
                Confirm delete
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </div>
            {deleteError && (
              <p role="alert" className={styles.error}>
                {deleteError}
              </p>
            )}
          </div>
        )}
      </header>

      <section className={styles.setup} aria-label="Deck setup">
        <label className={styles.field}>
          <span className={styles.label}>Deck name</span>
          <input
            className={styles.input}
            value={name}
            maxLength={DECK_NAME_MAX}
            placeholder="Name your deck"
            readOnly={pending}
            onChange={(e) => {
              setName(e.target.value);
              setSave({ kind: "idle" });
            }}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Legend</span>
          <select
            className={styles.input}
            data-testid="legend-select"
            value={list.legend}
            onChange={(e) => edit(setLegend(list, e.target.value, catalog))}
          >
            <option value="" disabled>
              Choose a Legend
            </option>
            {legends.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Chosen Champion</span>
          <select
            className={styles.input}
            data-testid="champion-select"
            value={list.champion}
            disabled={!legend}
            onChange={(e) => edit(setChampion(list, e.target.value))}
          >
            <option value="" disabled>
              {legend ? "Choose a Chosen Champion" : "Choose a Legend first"}
            </option>
            {champions.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {legend && legend.domains.length > 0 && (
          <ul className={styles.identity} aria-label="Domain identity">
            {legend.domains.map((d) => (
              <li
                key={d}
                className={styles.domain}
                style={{ "--chip-tone": `var(--color-domain-${d})` } as React.CSSProperties}
              >
                <DomainGlyph domain={d} />
                {capitalize(d)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.tabs} role="tablist" aria-label="Workspace view">
        <button
          type="button"
          role="tab"
          aria-selected={pane === "cards"}
          aria-controls="deck-catalog-pane"
          className={styles.tab}
          onClick={() => setPane("cards")}
        >
          Cards
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === "deck"}
          aria-controls="deck-panel-pane"
          className={styles.tab}
          onClick={() => setPane("deck")}
        >
          Deck
        </button>
      </div>

      <div className={styles.layout}>
        <section
          id="deck-catalog-pane"
          className={styles.catalog}
          aria-label="Card catalog"
          data-testid="catalog"
        >
          {!legend ? (
            <div className={styles.empty} data-testid="catalog-empty">
              <span className={styles.emptyMark} aria-hidden="true" />
              <p className={styles.emptyTitle}>Choose a Legend to see its cards.</p>
              <p className={styles.muted}>
                The catalog shows only cards that fit the Legend&apos;s domain identity. Pick a
                Legend above to start building.
              </p>
            </div>
          ) : (
            <>
              <div className={styles.tools} role="search" aria-label="Filter cards">
                <div className={styles.searchRow}>
                  <label className={`${styles.field} ${styles.searchField}`}>
                    <span className={styles.label}>Search</span>
                    <input
                      type="search"
                      className={styles.input}
                      value={q}
                      placeholder="Name or card text"
                      onChange={(e) => {
                        setQ(e.target.value);
                        setShown(PAGE_SIZE);
                      }}
                    />
                  </label>
                  <p role="status" className={styles.count} data-testid="catalog-count">
                    {results.length === 1 ? "1 card" : `${results.length} cards`}
                  </p>
                </div>

                <div className={styles.filterRow}>
                  <div role="tablist" aria-label="Deck section" className={styles.slotTabs}>
                    {SLOT_TABS.map((t) => (
                      <button
                        key={t.slot}
                        type="button"
                        role="tab"
                        aria-selected={slot === t.slot}
                        className={styles.tab}
                        onClick={() => resetFilters(t.slot)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {slot === "main" && (
                    <div className={styles.compactFilters}>
                      <label className={styles.field}>
                        <span className={styles.label}>Type</span>
                        <select
                          className={styles.input}
                          value={type ?? ""}
                          onChange={(e) => {
                            setType((e.target.value || null) as CardType | null);
                            setShown(PAGE_SIZE);
                          }}
                        >
                          <option value="">All types</option>
                          <option value="unit">Unit</option>
                          <option value="gear">Gear</option>
                          <option value="spell">Spell</option>
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span className={styles.label}>Energy cost</span>
                        <select
                          className={styles.input}
                          value={cost ?? ""}
                          onChange={(e) => {
                            setCost(e.target.value === "" ? null : Number(e.target.value));
                            setShown(PAGE_SIZE);
                          }}
                        >
                          <option value="">Any cost</option>
                          {COSTS.map((c) => (
                            <option key={c} value={c}>
                              {c === CURVE_MAX_COST ? `${c}+` : c}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>

                {domainOptions.length > 0 && (
                  <div className={styles.domainFilters} data-testid="domain-filters">
                    <button
                      type="button"
                      className={styles.domainChip}
                      aria-pressed={domain === null}
                      onClick={() => pickDomain(null)}
                    >
                      All
                    </button>
                    {domainOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={styles.domainChip}
                        style={
                          option === "colorless"
                            ? undefined
                            : ({
                                "--chip-tone": `var(--color-domain-${option})`,
                              } as React.CSSProperties)
                        }
                        aria-pressed={domain === option}
                        onClick={() => pickDomain(option)}
                      >
                        {option === "colorless" ? (
                          "Colorless"
                        ) : (
                          <>
                            <DomainGlyph domain={option} />
                            {capitalize(option)}
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {results.length === 0 ? (
                <div className={styles.empty} data-testid="catalog-no-results">
                  <p className={styles.emptyTitle}>No cards match.</p>
                  <p className={styles.muted}>Try a different search or clear the filters.</p>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      setQ("");
                      setType(null);
                      setCost(null);
                      pickDomain(null);
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <ul className={styles.grid}>
                  {results.slice(0, shown).map((card) => (
                    <li key={card.name} className={styles.cell}>
                      <CardTile
                        card={card}
                        variant="grid"
                        count={slotCount(list, card.name, slot)}
                        onArtClick={() => add(card, slot)}
                        actions={
                          <Stepper
                            name={card.name}
                            count={slotCount(list, card.name, slot)}
                            canRemove={slotCount(list, card.name, slot) > 0}
                            onAdd={() => add(card, slot)}
                            onRemove={() => edit(removeCard(list, card.name, slot))}
                          />
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
              {results.length > shown && (
                <div className={styles.catalogFoot}>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => setShown(shown + PAGE_SIZE)}
                  >
                    Show more ({results.length - shown} left)
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <aside id="deck-panel-pane" className={styles.panel} aria-label="Your deck">
          <div className={styles.panelScroll}>
            <section className={styles.slots} aria-label="Deck slots">
              <SlotCard label="Legend" card={legendCard} empty="No Legend selected" />
              <SlotCard label="Chosen Champion" card={championCard} empty="No Chosen Champion" />
            </section>

            <p
              className={unsupportedMain > 0 ? styles.supportWarning : styles.supportOk}
              data-testid="support-summary"
              data-unsupported={unsupportedMain}
              role="status"
            >
              {unsupportedMain > 0
                ? `${unsupportedMain} of ${MIN_MAIN_DECK_SIZE} cards lack full rules support`
                : "Full rules support"}
            </p>

            <section
              className={styles.panelCard}
              aria-label="Energy cost curve"
              data-testid="curve"
            >
              <div className={styles.cardHead}>
                <h2>Energy curve</h2>
                <span>{average === null ? "No cards" : `Average ${average.toFixed(1)}`}</span>
              </div>
              <div className={styles.curveBars}>
                {curve.map((n, energy) => {
                  const peak = n > 0 && n === curveMax;
                  return (
                    <div
                      key={energy}
                      className={peak ? `${styles.bar} ${styles.barPeak}` : styles.bar}
                      data-testid="curve-bar"
                      data-cost={energy}
                      data-count={n}
                    >
                      <span className={styles.barCount}>{n}</span>
                      <span className={styles.barBar}>
                        <span
                          className={styles.barFill}
                          style={{ height: `${(n / curveMax) * 100}%` }}
                          aria-hidden="true"
                        />
                      </span>
                      <span className={styles.barLabel}>
                        {energy === CURVE_MAX_COST ? `${energy}+` : energy}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              className={styles.panelCard}
              aria-label="Deck breakdown"
              data-testid="breakdown"
            >
              <div className={styles.cardHead}>
                <h2>Composition</h2>
                <span>{breakdown.total} main deck</span>
              </div>
              <div className={styles.breakdownTypes} data-testid="breakdown-types">
                {(["unit", "gear", "spell"] as const).map((kind) => {
                  const count = breakdown.types[kind];
                  return (
                    <div
                      key={kind}
                      className={styles.breakdownRow}
                      data-testid={`breakdown-${kind}`}
                    >
                      <span className={styles.breakdownLabel}>{TYPE_LABEL[kind]}</span>
                      <span className={styles.breakdownTrack} aria-hidden="true">
                        <span
                          className={styles.breakdownFill}
                          style={{
                            width: `${breakdown.total === 0 ? 0 : (count / breakdown.total) * 100}%`,
                          }}
                        />
                      </span>
                      <span className={styles.breakdownCount}>{count}</span>
                    </div>
                  );
                })}
              </div>
              {(domainRows.length > 0 || showColorless) && (
                <div className={styles.breakdownDomains} data-testid="breakdown-domains">
                  {domainRows.map((d) => {
                    const count = breakdown.domains[d];
                    return (
                      <div key={d} className={styles.breakdownRow} data-testid={`breakdown-${d}`}>
                        <span className={styles.breakdownLabel}>
                          <DomainGlyph domain={d} />
                          {capitalize(d)}
                        </span>
                        <span className={styles.breakdownTrack} aria-hidden="true">
                          <span
                            className={styles.breakdownFill}
                            style={{
                              width: `${breakdown.total === 0 ? 0 : (count / breakdown.total) * 100}%`,
                            }}
                          />
                        </span>
                        <span className={styles.breakdownCount}>{count}</span>
                      </div>
                    );
                  })}
                  {showColorless && (
                    <div className={styles.breakdownRow} data-testid="breakdown-colorless">
                      <span className={styles.breakdownLabel}>Colorless</span>
                      <span className={styles.breakdownTrack} aria-hidden="true">
                        <span
                          className={styles.breakdownFill}
                          style={{
                            width: `${(breakdown.domains.colorless / breakdown.total) * 100}%`,
                          }}
                        />
                      </span>
                      <span className={styles.breakdownCount}>{breakdown.domains.colorless}</span>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className={styles.contents} data-testid="deck-contents">
              <div className={styles.group}>
                <h2 className={styles.groupHead}>
                  <span>Main Deck</span>
                  <span className={styles.groupCount}>{counts.main}/40</span>
                </h2>
                {list.champion === "" && list.mainDeck.length === 0 ? (
                  <p className={styles.groupEmpty}>No cards yet.</p>
                ) : (
                  <ul className={styles.rows}>
                    {list.champion !== "" && (
                      <li className={styles.row}>
                        <span className={styles.rowName}>{list.champion}</span>
                        <span className={styles.chip}>Chosen Champion</span>
                        <span className={styles.rowCount}>1</span>
                      </li>
                    )}
                    {list.mainDeck.map((e) => (
                      <DeckRow
                        key={e.name}
                        name={e.name}
                        count={e.count}
                        onAdd={() => addByName(e.name, "main")}
                        onRemove={() => edit(removeCard(list, e.name, "main"))}
                      />
                    ))}
                  </ul>
                )}
              </div>
              <div className={styles.group}>
                <h2 className={styles.groupHead}>
                  <span>Runes</span>
                  <span className={styles.groupCount}>{counts.runes}/12</span>
                </h2>
                {list.runes.length === 0 ? (
                  <p className={styles.groupEmpty}>No runes yet.</p>
                ) : (
                  <ul className={styles.rows}>
                    {list.runes.map((e) => (
                      <DeckRow
                        key={e.name}
                        name={e.name}
                        count={e.count}
                        onAdd={() => addByName(e.name, "rune")}
                        onRemove={() => edit(removeCard(list, e.name, "rune"))}
                      />
                    ))}
                  </ul>
                )}
              </div>
              <div className={styles.group}>
                <h2 className={styles.groupHead}>
                  <span>Battlefields</span>
                  <span className={styles.groupCount}>{counts.battlefields}/3</span>
                </h2>
                {list.battlefields.length === 0 ? (
                  <p className={styles.groupEmpty}>No Battlefields yet.</p>
                ) : (
                  <ul className={styles.rows}>
                    {list.battlefields.map((n) => (
                      <DeckRow
                        key={n}
                        name={n}
                        count={1}
                        onRemove={() => edit(removeCard(list, n, "battlefield"))}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <div className={styles.panelFoot}>
            <DeckExport name={name} list={list} />
          </div>
        </aside>
      </div>
    </div>
  );
}

function slotCount(list: DeckList, name: string, slot: DeckSlotKind): number {
  if (slot === "main") return list.mainDeck.find((e) => e.name === name)?.count ?? 0;
  if (slot === "rune") return list.runes.find((e) => e.name === name)?.count ?? 0;
  return list.battlefields.includes(name) ? 1 : 0;
}

function SlotCard(props: { label: string; card: CatalogCard | undefined; empty: string }) {
  return (
    <div className={styles.slot} data-empty={props.card === undefined}>
      {props.card && (
        <CardImage
          src={props.card.imageUrl}
          sizes="48px"
          frameClassName={props.card.type === "battlefield" ? styles.slotArtWide : styles.slotArt}
        />
      )}
      <div className={styles.slotText}>
        <small>{props.label}</small>
        <b>{props.card?.name ?? props.empty}</b>
        {props.card && <span>{capitalize(props.card.type)}</span>}
      </div>
    </div>
  );
}

function Counter(props: {
  id: string;
  label: string;
  value: number;
  target: number;
  met: boolean;
}) {
  return (
    <div className={styles.counter} data-met={props.met}>
      <span className={styles.counterLabel}>{props.label}</span>
      <span className={styles.counterValue} data-testid={`counter-${props.id}`}>
        {props.value}/{props.target}
      </span>
    </div>
  );
}

function Stepper(props: {
  name: string;
  count: number;
  canRemove: boolean;
  onAdd: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        className={styles.step}
        aria-label={`Remove ${props.name}`}
        aria-disabled={!props.canRemove}
        onClick={() => props.canRemove && props.onRemove()}
      >
        −
      </button>
      <span className={styles.stepCount} data-testid="copies" aria-label={`${props.count} in deck`}>
        {props.count}
      </span>
      <button
        type="button"
        className={styles.step}
        aria-label={`Add ${props.name}`}
        onClick={props.onAdd}
      >
        +
      </button>
    </div>
  );
}

function DeckRow(props: { name: string; count: number; onAdd?: () => void; onRemove: () => void }) {
  return (
    <li className={styles.row} data-testid="deck-entry" data-card-name={props.name}>
      <span className={styles.rowName}>{props.name}</span>
      <span className={styles.rowCount} data-testid="entry-count">
        {props.count}
      </span>
      <span className={styles.rowButtons}>
        <button
          type="button"
          className={styles.step}
          aria-label={`Remove one ${props.name}`}
          onClick={props.onRemove}
        >
          −
        </button>
        {props.onAdd && (
          <button
            type="button"
            className={styles.step}
            aria-label={`Add one ${props.name}`}
            onClick={props.onAdd}
          >
            +
          </button>
        )}
      </span>
    </li>
  );
}
