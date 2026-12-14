"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { CardTile } from "@/components/cards";
import type { SavedDeck } from "@/lib/db/decks";
import {
  addBlockReason,
  addCard,
  BATTLEFIELD_COUNT,
  candidatesFor,
  championOptions,
  costCurve,
  CURVE_MAX_COST,
  deckCounts,
  emptyDeckList,
  filterCatalog,
  findLegend,
  legendOptions,
  MIN_MAIN_DECK_SIZE,
  removeCard,
  RUNE_COUNT,
  setChampion,
  setLegend,
  validateDeck,
  EMPTY_FILTERS,
  type CatalogCard,
  type DeckList,
  type DeckSlotKind,
} from "@/lib/sim/cards";
import type { CardType } from "@/lib/sim/engine";
import { createDeckAction, deleteDeckAction, updateDeckAction } from "./actions";
import { DeckExport } from "./deck-export";
import { DECK_NAME_MAX } from "./deck-handlers";
import styles from "./deck-editor.module.css";

const PAGE_SIZE = 40;
const COSTS = Array.from({ length: CURVE_MAX_COST + 1 }, (_, i) => i);

const SLOT_TABS: { slot: DeckSlotKind; label: string }[] = [
  { slot: "main", label: "Main Deck" },
  { slot: "rune", label: "Runes" },
  { slot: "battlefield", label: "Battlefields" },
];

type SaveState =
  { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

const snapshot = (name: string, list: DeckList) => JSON.stringify([name.trim(), list]);

export interface DeckEditorProps {
  readonly initial: SavedDeck | null;
  readonly catalog: readonly CatalogCard[];
  /** The deck was just created (`?saved=1`): open with the "Saved" message. */
  readonly justCreated?: boolean;
}

/** The deck builder: Legend and Chosen Champion, the filtered catalog, live legality, save. */
export function DeckEditor({ initial, catalog, justCreated = false }: DeckEditorProps) {
  const router = useRouter();
  const [id, setId] = useState(initial?.id ?? null);
  const [name, setName] = useState(initial?.name ?? "");
  const [list, setList] = useState<DeckList>(initial?.list ?? emptyDeckList());
  const [saved, setSaved] = useState(initial ? snapshot(initial.name, initial.list) : null);
  const [save, setSave] = useState<SaveState>(justCreated ? { kind: "saved" } : { kind: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [slot, setSlot] = useState<DeckSlotKind>("main");
  const [q, setQ] = useState("");
  const [type, setType] = useState<CardType | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);

  const legend = findLegend(list, catalog);
  const legends = useMemo(() => legendOptions(catalog), [catalog]);
  const champions = useMemo(() => championOptions(catalog, legend), [catalog, legend]);
  const counts = deckCounts(list);
  const curve = useMemo(() => costCurve(list, catalog), [list, catalog]);
  const curveMax = Math.max(1, ...curve);
  const ready = legend !== undefined && list.champion !== "";
  const issues = useMemo(() => (ready ? validateDeck(list, catalog) : []), [ready, list, catalog]);
  const legal = ready && issues.length === 0;
  const dirty = snapshot(name, list) !== saved;

  const candidates = useMemo(() => candidatesFor(catalog, legend, slot), [catalog, legend, slot]);
  const results = useMemo(
    () =>
      filterCatalog(candidates, {
        ...EMPTY_FILTERS,
        q: q.trim(),
        type: slot === "main" ? type : null,
        costs: slot === "main" && cost !== null ? [cost] : [],
      }),
    [candidates, q, type, cost, slot],
  );

  function edit(next: DeckList) {
    setList(next);
    setNotice(null);
    setSave({ kind: "idle" });
  }

  function add(card: CatalogCard, target: DeckSlotKind) {
    const reason = addBlockReason(list, card, target, catalog);
    if (reason !== null) {
      setNotice(reason);
      return;
    }
    edit(addCard(list, card, target, catalog));
  }

  function addByName(cardName: string, target: DeckSlotKind) {
    const card = catalog.find((entry) => entry.name === cardName);
    if (card) add(card, target);
    else setNotice(`${cardName} is missing from the catalog. Remove it from the deck.`);
  }

  function resetFilters(next: DeckSlotKind) {
    setSlot(next);
    setQ("");
    setType(null);
    setCost(null);
    setShown(PAGE_SIZE);
  }

  function onSave() {
    setSave({ kind: "saving" });
    startTransition(async () => {
      try {
        const input = { name, list };
        const result = id
          ? await updateDeckAction({ id, ...input })
          : await createDeckAction(input);
        if (!result.ok) {
          setSave({
            kind: "error",
            message: [result.error, ...(result.fieldErrors ?? [])].join(" "),
          });
          return;
        }
        const deck = result.value.deck;
        setName(deck.name);
        setSaved(snapshot(deck.name, deck.list));
        setSave({ kind: "saved" });
        if (!id) {
          setId(deck.id);
          router.replace(`/decks/${deck.id}?saved=1`);
        }
      } catch {
        setSave({ kind: "error", message: "Couldn't save the deck. Try again." });
      }
    });
  }

  function onDelete() {
    if (!id || pending) return;
    setDeleteError(null);
    startTransition(async () => {
      try {
        const result = await deleteDeckAction(id);
        if (!result.ok && result.error !== "Deck not found.") {
          setDeleteError(result.error);
          return;
        }
        router.push("/decks");
      } catch {
        setDeleteError("Couldn't delete the deck. Try again.");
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

  return (
    <div className={styles.editor}>
      <div className={styles.head}>
        <Link href="/decks" className={styles.back}>
          ← Deck list
        </Link>
        <h1 className={styles.title}>{id ? "Edit deck" : "New deck"}</h1>
      </div>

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
                {d.charAt(0).toUpperCase() + d.slice(1)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.layout}>
        <section className={styles.catalog} aria-label="Card catalog" data-testid="catalog">
          {!legend ? (
            <div className={styles.empty} data-testid="catalog-empty">
              <p className={styles.emptyTitle}>Choose a Legend to see its cards.</p>
              <p className={styles.muted}>
                The catalog shows only cards that fit the Legend&apos;s domain identity.
              </p>
            </div>
          ) : (
            <>
              <div role="tablist" aria-label="Deck section" className={styles.tabs}>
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
              <div className={styles.filters} role="search" aria-label="Filter cards">
                <label className={styles.field}>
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
                {slot === "main" && (
                  <>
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
                  </>
                )}
              </div>
              <p role="status" className={styles.muted} data-testid="catalog-count">
                {results.length === 1 ? "1 card" : `${results.length} cards`}
              </p>
              {results.length === 0 ? (
                <div className={styles.empty} data-testid="catalog-no-results">
                  <p className={styles.emptyTitle}>No cards match.</p>
                  <p className={styles.muted}>Try a different search or clear the filters.</p>
                </div>
              ) : (
                <ul className={styles.grid}>
                  {results.slice(0, shown).map((card) => (
                    <li key={card.name} className={styles.cell}>
                      <CardTile
                        card={card}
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
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => setShown(shown + PAGE_SIZE)}
                >
                  Show more ({results.length - shown} left)
                </button>
              )}
            </>
          )}
        </section>

        <aside className={styles.side} aria-label="Your deck">
          <div
            className={`${styles.panel} ${styles.first}`}
            data-testid="legality"
            data-legal={legal}
          >
            <div className={styles.counters}>
              <Counter
                id="main"
                label="Main Deck"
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
            <p
              className={legal ? styles.statusLegal : styles.statusDraft}
              data-testid="legality-status"
            >
              {legal
                ? "Legal deck"
                : !ready
                  ? "Draft · choose a Legend and a Chosen Champion"
                  : `Draft · ${issues.length === 1 ? "1 issue" : `${issues.length} issues`}`}
            </p>
            <p
              role="status"
              className={notice ? styles.notice : styles.noticeEmpty}
              data-testid="deck-notice"
            >
              {notice}
            </p>
            {issues.length > 0 && (
              <ul className={styles.issues} data-testid="issues">
                {issues.map((issue) => (
                  <li key={issue.code} data-issue={issue.code}>
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.curve} aria-label="Energy cost curve" data-testid="curve">
              {curve.map((n, cost) => (
                <div key={cost} className={styles.bar}>
                  <span className={styles.barCount}>{n}</span>
                  <span
                    className={styles.barFill}
                    style={{ height: `${(n / curveMax) * 100}%` }}
                    aria-hidden="true"
                  />
                  <span className={styles.barLabel}>
                    {cost === CURVE_MAX_COST ? `${cost}+` : cost}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className={`${styles.panel} ${styles.third}`} data-testid="deck-contents">
            <h2 className={styles.sectionTitle}>Main Deck</h2>
            {list.champion === "" && list.mainDeck.length === 0 ? (
              <p className={styles.muted}>No cards yet.</p>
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
            <h2 className={styles.sectionTitle}>Runes</h2>
            {list.runes.length === 0 ? (
              <p className={styles.muted}>No runes yet.</p>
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
            <h2 className={styles.sectionTitle}>Battlefields</h2>
            {list.battlefields.length === 0 ? (
              <p className={styles.muted}>No Battlefields yet.</p>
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

          <div className={`${styles.panel} ${styles.fourth}`}>
            <button
              type="button"
              className={styles.primary}
              aria-disabled={saveBlocked}
              onClick={() => {
                if (!saveBlocked) onSave();
              }}
            >
              {save.kind === "saving" ? "Saving…" : id ? "Save changes" : "Save deck"}
            </button>
            {saveHint && <p className={styles.muted}>{saveHint}</p>}
            <p
              role="status"
              className={save.kind === "error" ? styles.error : styles.muted}
              data-testid="save-status"
            >
              {save.kind === "saved" && !dirty
                ? legal
                  ? "Saved as a legal deck."
                  : "Saved as a draft."
                : save.kind === "error"
                  ? save.message
                  : dirty && id
                    ? "Unsaved changes."
                    : ""}
            </p>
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
          </div>
          <div className={`${styles.panel} ${styles.fifth}`}>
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

function Counter(props: {
  id: string;
  label: string;
  value: number;
  target: number;
  met: boolean;
}) {
  return (
    <div className={styles.counter} data-met={props.met}>
      <span className={styles.label}>{props.label}</span>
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
