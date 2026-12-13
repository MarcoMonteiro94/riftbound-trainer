"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { CardTile, DomainGlyph } from "@/components/cards";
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
    });
  }

  return (
    <div className={styles.browser}>
      <form
        className={styles.filters}
        role="search"
        aria-label="Filter cards"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className={styles.field}>
          <span className={styles.label}>Search</span>
          <input
            type="search"
            className={styles.input}
            value={query}
            placeholder="Name or card text"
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
          <span>Filters</span>
          {filterCount > 0 && (
            <span className={styles.filtersCount} aria-label={`${filterCount} active`}>
              {filterCount}
            </span>
          )}
        </button>

        <div id="filter-panel" className={styles.panel} data-open={panelOpen}>
          <fieldset className={styles.group}>
            <legend className={styles.label}>Domain</legend>
            <div className={styles.toggles}>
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
            <legend className={styles.label}>Energy cost</legend>
            <div className={styles.toggles}>
              {COSTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`${styles.toggle} ${styles.toggleCost}`}
                  aria-pressed={filters.costs.includes(c)}
                  aria-label={c === MAX_COST_FILTER ? `Cost ${c} or more` : `Cost ${c}`}
                  onClick={() =>
                    commit({ ...latest.current, costs: toggle(latest.current.costs, c) })
                  }
                >
                  {c === MAX_COST_FILTER ? `${c}+` : c}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.selects}>
            <label className={styles.field}>
              <span className={styles.label}>Type</span>
              <select
                className={styles.input}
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
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Keyword</span>
              <select
                className={styles.input}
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
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Set</span>
              <select
                className={styles.input}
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
            </label>
          </div>
        </div>
      </form>

      <div className={styles.summary}>
        <p role="status" data-testid="result-count">
          {results.length === 1 ? "1 card" : `${results.length} cards`}
        </p>
        {hasActiveFilters(active) && (
          <button type="button" className={styles.clear} onClick={clearAll}>
            Clear filters
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <div className={styles.empty} data-testid="no-results">
          <p className={styles.emptyTitle}>No cards match these filters.</p>
          <p className={styles.muted}>Try fewer filters or a different search.</p>
        </div>
      ) : (
        <ul className={styles.grid} data-testid="card-grid">
          {visible.map((card) => (
            <li key={card.name} className={styles.cell}>
              <CardTile card={card} showSets />
            </li>
          ))}
        </ul>
      )}

      {results.length > visible.length && (
        <button
          type="button"
          className={styles.more}
          onClick={() => setShown({ key, count: count + PAGE_SIZE })}
        >
          Show more ({results.length - visible.length} left)
        </button>
      )}
    </div>
  );
}
