"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { DomainGlyph, LibraryCard } from "@/components/cards";
import {
  catalogFacets,
  catalogFiltersToParams,
  activeFilterCount,
  filterCatalog,
  hasActiveFilters,
  MAX_COST_FILTER,
  parseCatalogFilters,
  setLabel,
  type CatalogCard,
  type CatalogFilters,
} from "@/lib/sim/cards";
import { CARD_TYPES, DOMAINS, type CardType, type Domain } from "@/lib/sim/engine";
import styles from "./cards.module.css";

/** Tiles rendered at a time; "Show more" adds another page. */
const PAGE_SIZE = 60;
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
        Playable in trainer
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

export function CatalogBrowser({ cards }: { cards: readonly CatalogCard[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseCatalogFilters(searchParams), [searchParams]);
  const facets = useMemo(() => catalogFacets(cards), [cards]);

  // The search box keeps its own text so typing never waits for the URL.
  const [query, setQuery] = useState(filters.q);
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
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }
  const commitSearch = useEffectEvent((q: string) => commit({ ...latest.current, q }));

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === filters.q) return;
    const timer = setTimeout(() => commitSearch(trimmed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, filters.q]);

  const active = useMemo<CatalogFilters>(() => ({ ...filters, q: query.trim() }), [filters, query]);
  const results = useMemo(() => filterCatalog(cards, active), [cards, active]);
  const key = catalogFiltersToParams(active).toString();
  // Phones: everything but the search hides behind a "Filters" button (desktop always shows it).
  const [panelOpen, setPanelOpen] = useState(false);
  const filterCount = activeFilterCount(filters);
  const [shown, setShown] = useState({ key, count: PAGE_SIZE });
  const count = shown.key === key ? shown.count : PAGE_SIZE;
  const visible = results.slice(0, count);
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
            {results.length}
          </b>
          <span className={styles.countLabel}>
            {results.length === 1 ? "card" : "cards"} {filtering ? "shown" : "indexed"}
            <i>
              {filtering
                ? `of ${cards.length} in the catalog`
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
                  Playable in trainer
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
          Showing <b>{visible.length}</b> of <b>{results.length}</b>{" "}
          {results.length === 1 ? "card" : "cards"}
        </p>
        <ActiveFilters filters={active} />
        {filtering && (
          <button type="button" className={styles.clear} onClick={clearAll}>
            Clear filters
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <div className={styles.empty} data-testid="no-results">
          <span className={styles.emptyIcon} aria-hidden="true">
            <Search />
          </span>
          <div className={styles.emptyText}>
            <p className={styles.emptyTitle}>
              {active.q ? `No cards match “${active.q}”` : "No cards match these filters."}
            </p>
            <p className={styles.muted}>
              Check the spelling, or clear the filters to see all {cards.length} cards.
            </p>
          </div>
        </div>
      ) : (
        <>
          <ul className={styles.grid} data-testid="card-grid">
            {visible.map((card) => (
              <li key={card.name} className={styles.cell}>
                <LibraryCard card={card} />
              </li>
            ))}
          </ul>
          {results.length > visible.length && (
            <div className={styles.foot}>
              <span className={styles.footNote}>
                Showing {visible.length} of {results.length} cards
              </span>
              <button
                type="button"
                className={styles.more}
                onClick={() => setShown({ key, count: count + PAGE_SIZE })}
              >
                Show more ({results.length - visible.length} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
