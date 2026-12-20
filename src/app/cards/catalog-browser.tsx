"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { DomainGlyph, LibraryCard } from "@/components/cards";
import { useLocalDecks } from "@/app/decks/local-deck";
import { fromCatalogIndex } from "@/lib/sim/cards";
import {
  CARD_PAGE_SIZE,
  catalogFiltersToParams,
  activeFilterCount,
  hasActiveFilters,
  libraryPage,
  MAX_COST_FILTER,
  parseCatalogFilters,
  setLabel,
  type LibraryEntry,
  type CatalogFacets,
  type CatalogFilters,
  type CatalogIndex,
} from "@/lib/sim/cards";
import { readCatalogSnapshot } from "@/lib/offline/store";
import { CARD_TYPES, DOMAINS, type CardType, type Domain } from "@/lib/sim/engine";
import { AddToDeck } from "./add-to-deck";
import { LIBRARY_URL_KEY } from "./library-url";
import type { EditableDeck } from "./editable-decks";
import styles from "./cards.module.css";
import { SUPPORT_READY } from "@/components/cards/support-labels";

/** The first row of art is eager so it can be the LCP; the rest load lazily. */
const LCP_EAGER_COUNT = 6;
const SEARCH_DEBOUNCE_MS = 200;

const TYPE_LABELS: Record<CardType, string> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const COSTS = Array.from({ length: MAX_COST_FILTER + 1 }, (_, i) => i);

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function costLabel(cost: number): string {
  return cost === MAX_COST_FILTER ? `Cost ${cost} or more` : `Cost ${cost}`;
}

interface LoadedPage {
  readonly key: string;
  readonly entries: readonly LibraryEntry[];
  readonly total: number;
}

async function fetchCardPage(
  filters: CatalogFilters,
  offset: number,
  limit: number,
  signal: AbortSignal,
): Promise<{ total: number; entries: LibraryEntry[] }> {
  const params = catalogFiltersToParams(filters);
  params.set("offset", String(offset));
  params.set("limit", String(limit));
  try {
    const response = await fetch(`/api/cards?${params.toString()}`, { signal });
    if (!response.ok) throw new Error("Couldn't load cards.");
    return (await response.json()) as { total: number; entries: LibraryEntry[] };
  } catch (cause) {
    if (signal.aborted) throw cause;
    const snapshot = await readCatalogSnapshot().catch(() => null);
    if (snapshot === null) throw cause;
    const page = libraryPage(snapshot.cards, parseCatalogFilters(params), offset, limit);
    return { total: page.total, entries: page.entries };
  }
}

export interface CatalogBrowserProps {
  readonly initialFilters: CatalogFilters;
  readonly facets: CatalogFacets;
  readonly catalogSize: number;
  readonly initialTotal: number;
  readonly initialEntries: readonly LibraryEntry[];
  readonly catalog: CatalogIndex;
  readonly savedDecks?: readonly EditableDeck[];
  readonly savedDecksUnavailable?: boolean;
}

function ActiveFilters({ filters }: { readonly filters: CatalogFilters }) {
  const chips: React.ReactNode[] = [];
  if (filters.q) {
    chips.push(
      <li key="q" className={styles.activeChip}>
        Search: {filters.q}
      </li>,
    );
  }
  for (const domain of filters.domains) {
    chips.push(
      <li key={`domain-${domain}`} className={styles.activeChip}>
        <DomainGlyph domain={domain} />
        {capitalize(domain)}
      </li>,
    );
  }
  for (const cost of filters.costs) {
    chips.push(
      <li key={`cost-${cost}`} className={styles.activeChip}>
        {costLabel(cost)}
      </li>,
    );
  }
  if (filters.type) {
    chips.push(
      <li key="type" className={styles.activeChip}>
        {TYPE_LABELS[filters.type]}
      </li>,
    );
  }
  if (filters.keyword) {
    chips.push(
      <li key="keyword" className={styles.activeChip}>
        Keyword: {filters.keyword}
      </li>,
    );
  }
  if (filters.set) {
    chips.push(
      <li key="set" className={styles.activeChip}>
        {setLabel(filters.set)}
      </li>,
    );
  }
  if (filters.playable) {
    chips.push(
      <li key="playable" className={styles.activeChip}>
        {SUPPORT_READY}
      </li>,
    );
  }
  if (chips.length === 0) return null;
  return (
    <ul className={styles.activeList} aria-label="Active filters" data-testid="active-filters">
      {chips}
    </ul>
  );
}

export function CatalogBrowser({
  initialFilters,
  facets,
  catalogSize,
  initialTotal,
  initialEntries,
  catalog,
  savedDecks = [],
  savedDecksUnavailable = false,
}: CatalogBrowserProps) {
  const localDecks = useLocalDecks();
  const summaries = useMemo(() => fromCatalogIndex(catalog), [catalog]);
  const editableDecks = useMemo<EditableDeck[]>(
    () => [
      ...savedDecks,
      ...(localDecks ?? []).map((deck) => ({
        id: deck.id,
        name: deck.name,
        list: deck.list,
        local: true,
      })),
    ],
    [savedDecks, localDecks],
  );
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseCatalogFilters(searchParams), [searchParams]);

  // The search box keeps its own text so typing never waits for the URL.
  const [query, setQuery] = useState(initialFilters.q);
  const committedQuery = useRef(filters.q);
  useEffect(() => {
    // Back/forward changed the URL: follow it.
    if (filters.q !== committedQuery.current) {
      committedQuery.current = filters.q;
      setQuery(filters.q);
    }
  }, [filters.q]);

  // Latest committed filters: router.replace is async, so two quick taps must build on each other.
  const latest = useRef(filters);
  useEffect(() => {
    latest.current = filters;
  }, [filters]);

  function commit(next: CatalogFilters) {
    latest.current = next;
    committedQuery.current = next.q;
    const qs = catalogFiltersToParams(next).toString();
    // Native history keeps the query string shareable without a server round-trip.
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }
  const commitSearch = useEffectEvent((q: string) => commit({ ...latest.current, q }));

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === filters.q) return;
    const timer = setTimeout(() => commitSearch(trimmed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, filters.q]);

  const active = useMemo<CatalogFilters>(() => ({ ...filters, q: query.trim() }), [filters, query]);
  const key = catalogFiltersToParams(active).toString();
  const initialKey = catalogFiltersToParams(initialFilters).toString();
  const [page, setPage] = useState<LoadedPage>({
    key: initialKey,
    entries: initialEntries,
    total: initialTotal,
  });
  useEffect(() => {
    // The detail page's "Card library" link returns to this search, filters included.
    try {
      sessionStorage.setItem(LIBRARY_URL_KEY, `${pathname}${key ? `?${key}` : ""}`);
    } catch {
      // Storage can be blocked: the link then goes to the plain library.
    }
  }, [pathname, key]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{
    key: string;
    message: string;
    source: "replace" | "more";
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);
  const activeRef = useRef(active);
  const pendingScroll = useRef<number | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
    const frame = requestAnimationFrame(() => window.scrollTo(0, y));
    return () => cancelAnimationFrame(frame);
  }, [page.entries.length]);

  useEffect(() => {
    if (key === page.key) return;
    const controller = new AbortController();
    const id = ++requestId.current;
    fetchCardPage(activeRef.current, 0, CARD_PAGE_SIZE, controller.signal)
      .then((result) => {
        if (id !== requestId.current) return;
        setError(null);
        setPage({ key, entries: result.entries, total: result.total });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || id !== requestId.current) return;
        setError({
          key,
          message: cause instanceof Error ? cause.message : "Couldn't load cards.",
          source: "replace",
        });
      });
    return () => controller.abort();
  }, [key, page.key, attempt]);

  async function showMore() {
    if (loadingMore) return;
    const id = requestId.current;
    const offset = page.entries.length;
    const scrollY = window.scrollY;
    setLoadingMore(true);
    try {
      const controller = new AbortController();
      const result = await fetchCardPage(active, offset, CARD_PAGE_SIZE, controller.signal);
      if (id !== requestId.current) return;
      setError(null);
      pendingScroll.current = scrollY;
      setPage((current) =>
        current.key === key
          ? {
              key: current.key,
              entries: [...current.entries, ...result.entries],
              total: result.total,
            }
          : current,
      );
    } catch (cause: unknown) {
      if (id === requestId.current) {
        setError({
          key,
          message: cause instanceof Error ? cause.message : "Couldn't load cards.",
          source: "more",
        });
      }
    } finally {
      setLoadingMore(false);
    }
  }

  function retry() {
    if (error?.key === key && error.source === "more") {
      void showMore();
      return;
    }
    setError(null);
    setAttempt((n) => n + 1);
  }
  // Phones: everything but the search hides behind a "Filters" button (desktop always shows it).
  const [panelOpen, setPanelOpen] = useState(false);
  const filterCount = activeFilterCount(filters);
  const replaceFailed = error?.key === key && error.source === "replace";
  const resultsTotal = replaceFailed ? 0 : page.total;
  const visible = replaceFailed ? [] : page.entries;
  const filtering = hasActiveFilters(active);

  function clearAll() {
    setQuery("");
    commit({
      ...latest.current,
      q: "",
      domains: [],
      type: null,
      costs: [],
      keyword: null,
      set: null,
      playable: false,
    });
  }

  return (
    <div className={styles.browser}>
      <header className={styles.head}>
        <div className={styles.headText}>
          <p className={styles.overline}>Archive</p>
          <h1 className={styles.title}>Card library</h1>
          <p className={styles.sub}>
            Every card in Riftbound Trainer with real art, rules text and stats. Filter by domain,
            type, cost and set to find the piece your deck is missing.
          </p>
        </div>
        <div className={styles.countBlock} role="status" aria-live="polite">
          <b className={styles.countNumber} data-testid="result-count">
            {resultsTotal}
          </b>
          <span className={styles.countLabel}>
            {resultsTotal === 1 ? "card" : "cards"} {filtering ? "shown" : "indexed"}
            <i>
              {filtering
                ? `of ${catalogSize} in the catalog`
                : `${DOMAINS.length} domains · ${facets.sets.length} sets`}
            </i>
          </span>
        </div>
      </header>

      <form
        className={styles.toolbar}
        role="search"
        aria-label="Filter cards"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className={styles.searchRow}>
          <label className={styles.searchField}>
            <Search aria-hidden="true" />
            <span className={styles.srOnly}>Search</span>
            <input
              type="search"
              className={styles.searchInput}
              value={query}
              placeholder="Search by name or rules text…"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <button
            type="button"
            className={styles.filtersToggle}
            aria-expanded={panelOpen}
            aria-controls="filter-panel"
            onClick={() => setPanelOpen((o) => !o)}
          >
            <SlidersHorizontal aria-hidden="true" />
            <span className={styles.filtersToggleLabel}>Filters</span>
            {filterCount > 0 && (
              <span className={styles.filtersCount} aria-label={`${filterCount} active`}>
                {filterCount}
              </span>
            )}
          </button>
        </div>

        <div id="filter-panel" className={styles.panel} data-open={panelOpen}>
          <div className={styles.selects}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Type</span>
              <span className={styles.selectWrap}>
                <select
                  className={styles.select}
                  value={filters.type ?? ""}
                  onChange={(e) =>
                    commit({ ...latest.current, type: (e.target.value || null) as CardType | null })
                  }
                >
                  <option value="">All types</option>
                  {CARD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Keyword</span>
              <span className={styles.selectWrap}>
                <select
                  className={styles.select}
                  value={filters.keyword ?? ""}
                  onChange={(e) => commit({ ...latest.current, keyword: e.target.value || null })}
                >
                  <option value="">All keywords</option>
                  {facets.keywords.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Set</span>
              <span className={styles.selectWrap}>
                <select
                  className={styles.select}
                  value={filters.set ?? ""}
                  onChange={(e) => commit({ ...latest.current, set: e.target.value || null })}
                >
                  <option value="">All sets</option>
                  {facets.sets.map((s) => (
                    <option key={s} value={s}>
                      {setLabel(s)}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
          </div>

          <div className={styles.togglesRow}>
            <fieldset className={styles.group}>
              <legend className={styles.label}>Domain</legend>
              <div className={styles.toggles}>
                <button
                  type="button"
                  className={styles.toggle}
                  aria-pressed={filters.domains.length === 0}
                  onClick={() => commit({ ...latest.current, domains: [] })}
                >
                  All
                </button>
                {DOMAINS.map((d: Domain) => (
                  <button
                    key={d}
                    type="button"
                    className={styles.toggle}
                    style={{ "--toggle-tone": `var(--color-domain-${d})` } as React.CSSProperties}
                    aria-pressed={filters.domains.includes(d)}
                    onClick={() =>
                      commit({ ...latest.current, domains: toggle(latest.current.domains, d) })
                    }
                  >
                    <DomainGlyph domain={d} />
                    {capitalize(d)}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className={styles.group}>
              <legend className={styles.label}>Rules support</legend>
              <div className={styles.toggles}>
                <button
                  type="button"
                  className={styles.toggle}
                  aria-pressed={filters.playable}
                  onClick={() => commit({ ...latest.current, playable: !latest.current.playable })}
                >
                  {SUPPORT_READY}
                </button>
              </div>
            </fieldset>

            <fieldset className={styles.group}>
              <legend className={styles.label}>Energy cost</legend>
              <div className={styles.toggles}>
                {COSTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`${styles.toggle} ${styles.toggleCost}`}
                    aria-pressed={filters.costs.includes(c)}
                    aria-label={costLabel(c)}
                    onClick={() =>
                      commit({ ...latest.current, costs: toggle(latest.current.costs, c) })
                    }
                  >
                    {c === MAX_COST_FILTER ? `${c}+` : c}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </div>
      </form>

      <div className={styles.summary}>
        <p className={styles.showing}>
          Showing <b>{visible.length}</b> of <b>{resultsTotal}</b>{" "}
          {resultsTotal === 1 ? "card" : "cards"}
        </p>
        <ActiveFilters filters={active} />
        {filtering && (
          <button type="button" className={styles.clear} onClick={clearAll}>
            Clear filters
          </button>
        )}
      </div>

      {error?.key === key && (
        <p role="alert" className={styles.muted}>
          {error.message}{" "}
          <button type="button" className={styles.clear} onClick={retry}>
            Try again
          </button>
        </p>
      )}

      {resultsTotal === 0 && page.key === key ? (
        <div className={styles.empty} data-testid="no-results">
          <span className={styles.emptyIcon} aria-hidden="true">
            <Search />
          </span>
          <div className={styles.emptyText}>
            <p className={styles.emptyTitle}>
              {active.q ? `No cards match “${active.q}”` : "No cards match these filters."}
            </p>
            <p className={styles.muted}>
              Check the spelling, or clear the filters to see all {catalogSize} cards.
            </p>
          </div>
        </div>
      ) : (
        <>
          <ul
            className={styles.grid}
            data-testid="card-grid"
            aria-busy={page.key !== key && !replaceFailed}
          >
            {visible.map(({ card, variants }, index) => (
              <li key={card.name} className={styles.cell}>
                <LibraryCard
                  card={card}
                  variants={variants}
                  priority={index < LCP_EAGER_COUNT}
                  previewActions={
                    <AddToDeck
                      card={card}
                      catalog={summaries}
                      decks={editableDecks}
                      savedDecksUnavailable={savedDecksUnavailable}
                    />
                  }
                />
              </li>
            ))}
          </ul>
          {resultsTotal > visible.length && (
            <div className={styles.foot}>
              <span className={styles.footNote}>
                Showing {visible.length} of {resultsTotal} cards
              </span>
              <button
                type="button"
                className={styles.more}
                aria-busy={loadingMore}
                onClick={() => void showMore()}
              >
                Show more ({resultsTotal - visible.length} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
