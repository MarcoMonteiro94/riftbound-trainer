"use client";

import { useUpdateHold } from "@/components/offline/use-update-hold";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { CardImage, CardTile, DomainGlyph } from "@/components/cards";
import { InlineConfirmDialog } from "@/components/InlineConfirmDialog";
import { CardArtPanel } from "./card-art-panel";
import { useLeaveGuard } from "@/components/use-leave-guard";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import type { SavedDeck } from "@/lib/db/decks";
import {
  addBlockReason,
  addCard,
  addSlotFor,
  averageEnergyCost,
  cardArtChoices,
  deckCardNames,
  cardRulesSupport,
  BATTLEFIELD_COUNT,
  candidatesFor,
  catalogCardsByNames,
  catalogDomains,
  championOptions,
  costCurve,
  CURVE_MAX_COST,
  deckBreakdown,
  deckCatalogPage,
  deckCounts,
  emptyDeckList,
  findLegend,
  fromCatalogIndex,
  legendOptions,
  mainDeckCounterText,
  MAX_SIDEBOARD_SIZE,
  MIN_MAIN_DECK_SIZE,
  parseDeckCatalogQuery,
  removeCard,
  RUNE_COUNT,
  setChampion,
  setLegend,
  unsupportedCardCount,
  validateDeck,
  type CardArtMap,
  type CatalogCard,
  type CatalogIndex,
  type CatalogSummary,
  type DeckList,
  type DeckSlotKind,
  type DomainFilter,
} from "@/lib/sim/cards";
import { readCatalogSnapshot } from "@/lib/offline/store";
import { isOfflineBrowser, navigateTo, replaceTo } from "@/lib/offline/navigation";
import { DOMAINS, type CardType } from "@/lib/sim/engine";
import { createDeckAction, deleteDeckAction, updateDeckAction } from "./actions";
import { DeckExport } from "./deck-export";
import {
  clearDraft,
  parseDraft,
  readDraft,
  readDraftRaw,
  subscribeDrafts,
  writeDraft,
} from "./deck-draft";
import { DECK_NAME_MAX } from "@/lib/deck-limits";
import { deleteLocalDeck, isLocalDeckId, writeLocalDeck } from "./local-deck";
import styles from "./deck-editor.module.css";
import { deckSupportSummary } from "@/components/cards/support-labels";

const PAGE_SIZE = 40;
/** The first row of art is eager so it can be the LCP; the rest load lazily. */
const LCP_EAGER_COUNT = 6;
const COSTS = Array.from({ length: CURVE_MAX_COST + 1 }, (_, i) => i);

const SLOT_TABS: { slot: DeckSlotKind; label: string }[] = [
  { slot: "main", label: "Main Deck" },
  { slot: "rune", label: "Runes" },
  { slot: "battlefield", label: "Battlefields" },
  { slot: "sideboard", label: "Sideboard" },
];

const isMainLikeSlot = (slot: DeckSlotKind) => slot === "main" || slot === "sideboard";

const TYPE_LABEL: Record<"unit" | "gear" | "spell", string> = {
  unit: "Units",
  gear: "Gear",
  spell: "Spells",
};

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; local?: boolean }
  | { kind: "error"; message: string };

const snapshot = (name: string, list: DeckList, cardArts: CardArtMap) =>
  JSON.stringify([name.trim(), list, cardArts]);

function deckCatalogParams(
  legendName: string,
  slot: DeckSlotKind,
  q: string,
  type: CardType | null,
  cost: number | null,
  domain: DomainFilter | null,
  offset: number,
): URLSearchParams {
  const params = new URLSearchParams({
    legend: legendName,
    slot,
    q: q.trim(),
    offset: String(offset),
    limit: String(PAGE_SIZE),
  });
  if (isMainLikeSlot(slot) && type !== null) params.set("type", type);
  if (isMainLikeSlot(slot) && cost !== null) params.set("cost", String(cost));
  if (domain !== null) params.set("domain", domain);
  return params;
}

async function fetchDeckCatalogPage(
  query: URLSearchParams,
  signal?: AbortSignal,
): Promise<{ total: number; cards: CatalogCard[] }> {
  try {
    const response = await fetch(`/api/decks/catalog?${query.toString()}`, { signal });
    if (!response.ok) throw new Error("Couldn't load cards.");
    return (await response.json()) as { total: number; cards: CatalogCard[] };
  } catch (cause) {
    if (signal?.aborted) throw cause;
    const snapshot = await readCatalogSnapshot().catch(() => null);
    if (snapshot === null) throw cause;
    return deckCatalogPage(snapshot.cards, parseDeckCatalogQuery(query));
  }
}

async function fetchSlotArtCards(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<CatalogCard[]> {
  const names = params.getAll("name");
  try {
    const response = await fetch(`/api/cards/details?${params.toString()}`, { signal });
    if (!response.ok) throw new Error("Couldn't load card details.");
    return (await response.json()) as CatalogCard[];
  } catch (cause) {
    if (signal.aborted) throw cause;
    const snapshot = await readCatalogSnapshot().catch(() => null);
    if (snapshot === null) throw cause;
    return catalogCardsByNames(snapshot.cards, names);
  }
}

interface CatalogPageState {
  readonly key: string;
  readonly cards: readonly CatalogCard[];
  readonly total: number;
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface DeckEditorInitial {
  readonly id: string;
  readonly name: string;
  readonly list: DeckList;
  readonly cardArts?: CardArtMap;
}

export interface DeckEditorProps {
  readonly initial: SavedDeck | DeckEditorInitial | null;
  /** Compact catalog index: logic fields only; tile details come from the server page. */
  readonly catalog: CatalogIndex;
  /** The deck was just created (`?saved=1`): open with the "Saved" message. */
  readonly justCreated?: boolean;
  /** A card to add on open (`?add=<name>` from the library's "Add to deck…"). */
  readonly initialAdd?: string;
  /** Lista pronta para abrir num deck novo (`/decks/new?list=...`, ex.: "Open in deck builder" do /stats). */
  readonly prefill?: { readonly name: string; readonly list: DeckList };
}

interface Notice {
  readonly kind: "error" | "warning";
  readonly message: string;
}

interface InitialAddResult {
  readonly list: DeckList;
  readonly notice: Notice | null;
  /** A card waiting for a Legend in a new deck. */
  readonly pending: string | null;
}

function resolveInitialAdd(
  list: DeckList,
  name: string | undefined,
  catalog: readonly CatalogSummary[],
): InitialAddResult {
  if (!name) return { list, notice: null, pending: null };
  const card = catalog.find((entry) => entry.name === name);
  if (!card)
    return {
      list,
      notice: { kind: "error", message: `${name} is missing from the catalog.` },
      pending: null,
    };
  if (card.type === "legend") {
    if (list.legend !== "" && list.legend !== card.name) {
      return {
        list,
        notice: {
          kind: "error",
          message: `${card.name} is a Legend: it starts a new deck instead of changing this one.`,
        },
        pending: null,
      };
    }
    return {
      list: list.legend === card.name ? list : setLegend(list, card.name, catalog),
      notice: null,
      pending: null,
    };
  }
  const slot = addSlotFor(card);
  if (slot === null) return { list, notice: null, pending: null };
  if (findLegend(list, catalog) === undefined) {
    return { list, notice: null, pending: card.name };
  }
  const reason = addBlockReason(list, card, slot, catalog);
  if (reason !== null) return { list, notice: { kind: "error", message: reason }, pending: null };
  const next = addCard(list, card, slot, catalog);
  return {
    list: next,
    notice: cardRulesSupport(card)
      ? null
      : {
          kind: "warning",
          message: `${card.name} has no rules script yet: it will play without rules text.`,
        },
    pending: null,
  };
}

/** The deck builder workspace: setup and validation, the filtered catalog, the deck panel. */
export function DeckEditor({
  initial,
  catalog,
  justCreated = false,
  initialAdd,
  prefill,
}: DeckEditorProps) {
  const router = useRouter();
  const summaries = useMemo(() => fromCatalogIndex(catalog), [catalog]);
  const initialList = initial?.list ?? prefill?.list ?? emptyDeckList();
  const resolved = useMemo(
    () => resolveInitialAdd(initialList, initialAdd, summaries),
    [initialList, initialAdd, summaries],
  );
  const [id, setId] = useState(initial?.id ?? null);
  const [name, setName] = useState(initial?.name ?? prefill?.name ?? "");
  const [list, setList] = useState<DeckList>(resolved.list);
  const [cardArts, setCardArts] = useState<CardArtMap>(() => ({ ...(initial?.cardArts ?? {}) }));
  const [saved, setSaved] = useState(() =>
    initial
      ? snapshot(initial.name, initial.list, initial.cardArts ?? {})
      : snapshot("", emptyDeckList(), {}),
  );
  const [save, setSave] = useState<SaveState>(
    justCreated ? { kind: "saved", local: isLocalDeckId(initial?.id ?? "") } : { kind: "idle" },
  );
  const [notice, setNotice] = useState<Notice | null>(resolved.notice);
  const [pendingAdd, setPendingAdd] = useState<string | null>(resolved.pending);
  const cleanedAddQuery = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [artCardName, setArtCardName] = useState<string | null>(null);
  const [artStatus, setArtStatus] = useState<string | null>(null);
  const [artDetails, setArtDetails] = useState<Readonly<Record<string, CatalogCard>>>({});

  const [slot, setSlot] = useState<DeckSlotKind>("main");
  const [q, setQ] = useState("");
  const [type, setType] = useState<CardType | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [domain, setDomain] = useState<DomainFilter | null>(null);
  const [pane, setPane] = useState<"cards" | "deck">(initial || prefill ? "deck" : "cards");

  useEffect(() => {
    if (!initialAdd || cleanedAddQuery.current) return;
    cleanedAddQuery.current = true;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("add")) return;
    url.searchParams.delete("add");
    replaceTo(router, `${url.pathname}${url.search}${url.hash}`);
  }, [initialAdd, router]);

  const legend = findLegend(list, summaries);
  const legends = useMemo(() => legendOptions(summaries), [summaries]);
  const champions = useMemo(() => championOptions(summaries, legend), [summaries, legend]);
  const counts = deckCounts(list);
  const curve = useMemo(() => costCurve(list, summaries), [list, summaries]);
  const curveMax = Math.max(1, ...curve);
  const average = useMemo(() => averageEnergyCost(list, summaries), [list, summaries]);
  const breakdown = useMemo(() => deckBreakdown(list, summaries), [list, summaries]);
  const unsupportedMain = useMemo(
    () => unsupportedCardCount(list, summaries, "main"),
    [list, summaries],
  );
  const ready = legend !== undefined && list.champion !== "";
  const issues = useMemo(
    () => (ready ? validateDeck(list, summaries) : []),
    [ready, list, summaries],
  );
  const legal = ready && issues.length === 0;
  const dirty = snapshot(name, list, cardArts) !== saved;

  // Draft local por deck (#273): `useSyncExternalStore` lê o localStorage
  // depois da hidratação (o SSR devolve null) sem mismatch. O banner só existe
  // quando há rascunho diferente do salvo e do estado atual do editor.
  const draftRaw = useSyncExternalStore(
    subscribeDrafts,
    useCallback(() => readDraftRaw(id), [id]),
    () => null,
  );
  const storedDraft = useMemo(() => parseDraft(draftRaw), [draftRaw]);
  const draftSnapshot = storedDraft
    ? snapshot(storedDraft.name, storedDraft.list, storedDraft.cardArts ?? {})
    : null;
  const pendingDraft =
    storedDraft && draftSnapshot !== saved && draftSnapshot !== snapshot(name, list, cardArts)
      ? storedDraft
      : null;
  useEffect(() => {
    if (dirty) {
      writeDraft(id, { name, list, cardArts });
      return;
    }
    const stored = readDraft(id);
    if (!stored) return;
    // Um rascunho pendente fica para o banner Restore/Discard; um rascunho
    // igual ao salvo é lixo e some.
    if (snapshot(stored.name, stored.list, stored.cardArts ?? {}) !== saved) return;
    clearDraft(id);
  }, [dirty, id, name, list, cardArts, saved]);

  // Guarda de saída com mudanças não salvas: links internos (shell incluido),
  // back do browser e beforeunload (#273).
  type PendingLeave = { readonly kind: "link"; readonly href: string } | { readonly kind: "back" };
  const [leave, setLeave] = useState<PendingLeave | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const deleteOpener = useRef<HTMLElement | null>(null);
  const wasAsking = useRef(false);
  const askToLeave = useCallback((next: PendingLeave, trigger?: Element | null) => {
    if (!wasAsking.current) {
      const active = document.activeElement;
      opener.current =
        trigger instanceof HTMLElement ? trigger : active instanceof HTMLElement ? active : null;
    }
    setLeave(next);
  }, []);
  useEffect(() => {
    if (leave && !wasAsking.current) wasAsking.current = true;
    if (!leave && wasAsking.current) {
      wasAsking.current = false;
      opener.current = null;
    }
  }, [leave]);
  useUpdateHold(dirty ? "unsaved" : null);
  const leaveGuard = useLeaveGuard({
    active: dirty,
    fallbackHref: "/decks",
    onAttempt: () => askToLeave({ kind: "back" }),
  });
  useEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement)) return;
      if (target.target && target.target !== "_self") return;
      if (target.hasAttribute("download")) return;
      const url = new URL(target.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search &&
        url.hash !== ""
      ) {
        return;
      }
      event.preventDefault();
      askToLeave({ kind: "link", href: `${url.pathname}${url.search}${url.hash}` }, target);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, askToLeave]);
  const confirmLeave = () => {
    const current = leave;
    setLeave(null);
    if (!current) return;
    if (current.kind === "link") leaveGuard.leaveTo(current.href);
    else leaveGuard.leaveBack();
  };
  const restoreDraft = () => {
    if (!pendingDraft) return;
    setName(pendingDraft.name);
    setList(pendingDraft.list);
    setCardArts({ ...(pendingDraft.cardArts ?? {}) });
    setSave({ kind: "idle" });
  };
  const discardDraft = () => {
    clearDraft(id);
  };

  const candidates = useMemo(
    () => candidatesFor(summaries, legend, slot),
    [summaries, legend, slot],
  );
  const domainOptions = useMemo(() => catalogDomains(candidates, legend), [candidates, legend]);

  const legendName = legend?.name ?? null;
  const championName = list.champion === "" ? null : list.champion;
  const catalogKey = legendName
    ? JSON.stringify([
        legendName,
        slot,
        q.trim(),
        isMainLikeSlot(slot) ? type : null,
        isMainLikeSlot(slot) ? cost : null,
        domain,
      ])
    : "";
  const [catalogPage, setCatalogPage] = useState<CatalogPageState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalogError, setCatalogError] = useState<{
    key: string;
    message: string;
    source: "replace" | "more";
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [slotArt, setSlotArt] = useState<Readonly<Record<string, string | null>>>({});
  const requestId = useRef(0);
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
    const frame = requestAnimationFrame(() => window.scrollTo(0, y));
    return () => cancelAnimationFrame(frame);
  }, [catalogPage?.cards.length]);

  useEffect(() => {
    if (legendName === null) return;
    const controller = new AbortController();
    const id = ++requestId.current;
    const query = deckCatalogParams(legendName, slot, q, type, cost, domain, 0);
    fetchDeckCatalogPage(query, controller.signal)
      .then((result) => {
        if (id !== requestId.current) return;
        setCatalogError(null);
        setCatalogPage({ key: catalogKey, cards: result.cards, total: result.total });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || id !== requestId.current) return;
        setCatalogError({
          key: catalogKey,
          message: cause instanceof Error ? cause.message : "Couldn't load cards.",
          source: "replace",
        });
      });
    return () => controller.abort();
  }, [catalogKey, legendName, slot, q, type, cost, domain, attempt]);

  const slotNames = [legendName, championName].filter((item): item is string => item !== null);
  const slotKey = slotNames.join("\n");
  useEffect(() => {
    const names = slotKey === "" ? [] : slotKey.split("\n");
    if (names.length === 0) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    for (const name of names) params.append("name", name);
    fetchSlotArtCards(params, controller.signal)
      .then((cards) => {
        if (controller.signal.aborted) return;
        setSlotArt((previous) => {
          const next = { ...previous };
          for (const card of cards) next[card.name] = card.imageUrl;
          return next;
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [slotKey]);

  const artNames = useMemo(
    () =>
      [
        ...new Set([
          ...(list.legend === "" ? [] : [list.legend]),
          ...(list.champion === "" ? [] : [list.champion]),
          ...list.mainDeck.map((entry) => entry.name),
          ...(list.sideboard ?? []).map((entry) => entry.name),
          ...list.runes.map((entry) => entry.name),
          ...list.battlefields,
        ]),
      ].sort(),
    [list],
  );
  const artNamesKey = artNames.join("\n");
  useEffect(() => {
    const names = artNamesKey === "" ? [] : artNamesKey.split("\n");
    if (names.length === 0) return;
    const controller = new AbortController();
    const chunks: string[][] = [];
    for (let index = 0; index < names.length; index += 10) {
      chunks.push(names.slice(index, index + 10));
    }
    Promise.all(
      chunks.map(async (chunk) => {
        const params = new URLSearchParams();
        for (const name of chunk) params.append("name", name);
        const response = await fetch(`/api/cards/details?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Couldn't load card art details.");
        return (await response.json()) as CatalogCard[];
      }),
    )
      .then((groups) => {
        if (controller.signal.aborted) return;
        setArtDetails((previous) => {
          const next = { ...previous };
          for (const card of groups.flat()) next[card.name] = card;
          return next;
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [artNamesKey]);

  const replaceFailed = catalogError?.key === catalogKey && catalogError.source === "replace";
  const loadingCatalog = legendName !== null && catalogPage?.key !== catalogKey && !replaceFailed;
  const results = catalogPage?.key === catalogKey ? catalogPage : null;

  async function showMore() {
    if (loadingMore || legendName === null || results === null) return;
    const id = requestId.current;
    const scrollY = window.scrollY;
    setLoadingMore(true);
    try {
      const query = deckCatalogParams(
        legendName,
        slot,
        q,
        type,
        cost,
        domain,
        results.cards.length,
      );
      const next = await fetchDeckCatalogPage(query);
      if (id !== requestId.current) return;
      setCatalogError(null);
      pendingScroll.current = scrollY;
      setCatalogPage((current) =>
        current !== null && current.key === catalogKey
          ? { key: current.key, cards: [...current.cards, ...next.cards], total: next.total }
          : current,
      );
    } catch (cause: unknown) {
      if (id === requestId.current) {
        setCatalogError({
          key: catalogKey,
          message: cause instanceof Error ? cause.message : "Couldn't load cards.",
          source: "more",
        });
      }
    } finally {
      setLoadingMore(false);
    }
  }

  function retry() {
    if (catalogError?.key === catalogKey && catalogError.source === "more") {
      void showMore();
      return;
    }
    setCatalogError(null);
    setAttempt((n) => n + 1);
  }

  function edit(next: DeckList) {
    setList(next);
    const names = new Set(deckCardNames(next));
    setCardArts((previous) => {
      const kept: Record<string, string> = {};
      let changed = false;
      for (const [cardName, printId] of Object.entries(previous)) {
        if (names.has(cardName)) kept[cardName] = printId;
        else changed = true;
      }
      return changed ? kept : previous;
    });
    setNotice(null);
    setSave({ kind: "idle" });
  }

  function add(card: CatalogSummary, target: DeckSlotKind) {
    const reason = addBlockReason(list, card, target, summaries);
    if (reason !== null) {
      setNotice({ kind: "error", message: reason });
      return;
    }
    edit(addCard(list, card, target, summaries));
    if (!cardRulesSupport(card)) {
      setNotice({
        kind: "warning",
        message: `${card.name} has no rules script yet: it will play without rules text.`,
      });
    }
  }

  function addByName(cardName: string, target: DeckSlotKind) {
    const card = results?.cards.find((entry) => entry.name === cardName);
    const summary = summaries.find((entry) => entry.name === cardName);
    if (card) add(card, target);
    else if (summary) add(summary, target);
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
  }

  function pickDomain(next: DomainFilter | null) {
    setDomain(next);
  }

  function selectArt(cardName: string, printId: string | null) {
    setCardArts((previous) => {
      const next = { ...previous };
      if (printId === null) delete next[cardName];
      else next[cardName] = printId;
      return next;
    });
    setArtStatus(printId === null ? "Default printing selected." : "Alternate art saved to deck.");
    setSave({ kind: "idle" });
  }

  function resetAltArts() {
    setCardArts({});
    setArtStatus("Alt arts reset to default printing.");
    setSave({ kind: "idle" });
  }

  const artInfoFor = (cardName: string) => {
    const card = artDetails[cardName];
    const chosenId = cardArts[cardName];
    if (card === undefined) {
      return {
        imageUrl: null,
        badge: COSMETICS_ENABLED && chosenId !== undefined ? "Alternate art" : null,
        landscape: false,
      };
    }
    const choices = cardArtChoices(card);
    const alt =
      chosenId === undefined
        ? undefined
        : choices.alternates.find(
            (option) => option.printId === chosenId || option.printIds.includes(chosenId),
          );
    if (alt !== undefined)
      return {
        imageUrl: alt.artUrl,
        badge: COSMETICS_ENABLED ? "Alternate art" : null,
        landscape: card.type === "battlefield",
      };
    return {
      imageUrl: choices.default.artUrl,
      badge: COSMETICS_ENABLED
        ? choices.alternates.length > 0
          ? "Default printing"
          : "1 printing"
        : null,
      landscape: card.type === "battlefield",
    };
  };
  const altCount = Object.keys(cardArts).length;

  function saveLocal(play = false) {
    if (!ready || name.trim() === "") return;
    const record = writeLocalDeck({
      ...(id && isLocalDeckId(id) ? { id } : {}),
      name: name.trim(),
      list,
      cardArts,
      isLegal: legal,
    });
    setName(record.name);
    setCardArts({ ...(record.cardArts ?? {}) });
    setSaved(snapshot(record.name, record.list, record.cardArts ?? {}));
    clearDraft(id);
    if (!id) clearDraft(null);
    setSave({ kind: "saved", local: true });
    setPane("deck");
    if (play) {
      leaveGuard.release();
      navigateTo(router, `/practice?p1=${encodeURIComponent(record.id)}`);
      return;
    }
    if (id !== record.id) {
      leaveGuard.release();
      setId(record.id);
      if (!isOfflineBrowser()) replaceTo(router, `/decks/local/${record.id}?saved=1`);
    }
  }

  function onSave(options: { readonly play?: boolean } = {}) {
    if (isLocalDeckId(id ?? "") || isOfflineBrowser()) {
      saveLocal(options.play ?? false);
      return;
    }
    setSave({ kind: "saving" });
    startTransition(async () => {
      try {
        const input = { name, list, cardArts };
        const result = id
          ? await updateDeckAction({ id, ...input })
          : await createDeckAction(input);
        if (!result.ok) {
          if (result.code === "unavailable") {
            // Sem banco (#759): o mesmo clique já grava o rascunho local.
            saveLocal(options.play ?? false);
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
        setCardArts({ ...(deck.cardArts ?? {}) });
        setSaved(snapshot(deck.name, deck.list, deck.cardArts ?? {}));
        clearDraft(id);
        if (!id) clearDraft(null);
        setSave({ kind: "saved" });
        setPane("deck");
        if (options.play) {
          leaveGuard.release();
          setId(deck.id);
          navigateTo(router, `/practice?p1=${encodeURIComponent(deck.id)}`);
          return;
        }
        if (!id) {
          leaveGuard.release();
          setId(deck.id);
          replaceTo(router, `/decks/${deck.id}?saved=1`);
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
      clearDraft(id);
      leaveGuard.release();
      navigateTo(router, "/decks");
      return;
    }
    if (isOfflineBrowser()) {
      setDeleteError("You're offline. Connect to delete saved decks.");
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
        clearDraft(id);
        leaveGuard.release();
        navigateTo(router, "/decks");
      } catch {
        setDeleteError("Couldn't delete the deck. Your deck is still here.");
      }
    });
  }

  // Salvar só vale com algo novo: um deck já salvo e sem alteração fica desabilitado (#668).
  const saveBlocked = !ready || name.trim() === "" || pending;
  const saveDisabled = saveBlocked || (id !== null && !dirty);
  const saveHint = !legend
    ? "Choose a Legend to save."
    : list.champion === ""
      ? "Choose a Chosen Champion to save."
      : name.trim() === ""
        ? "Name the deck to save."
        : null;
  const playMissing = !legend
    ? "Choose a Legend to play."
    : list.champion === ""
      ? "Choose a Chosen Champion to play."
      : issues.length > 0
        ? `Fix ${issues.length === 1 ? "1 issue" : `${issues.length} issues`} to play.`
        : name.trim() === ""
          ? "Name the deck to play."
          : null;
  const legendCard = legend ? { ...legend, imageUrl: slotArt[legend.name] ?? null } : undefined;
  const championSummary = summaries.find((entry) => entry.name === list.champion);
  const championCard = championSummary
    ? { ...championSummary, imageUrl: slotArt[championSummary.name] ?? null }
    : undefined;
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
            <div className={styles.headRow}>
              <h1 className={styles.title}>{id ? "Edit deck" : "New deck"}</h1>
              {dirty && (
                <span className={styles.dirtyBadge} data-testid="unsaved-indicator">
                  Unsaved changes
                </span>
              )}
            </div>
          </div>

          <div className={styles.counts} aria-label="Deck counts">
            <Counter
              id="main"
              label="Main"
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

          <div className={styles.actions}>
            <Link href="/decks/import" className={styles.secondary}>
              Import list
            </Link>
            <button
              type="button"
              className={styles.primary}
              aria-disabled={saveDisabled}
              data-testid="save-button"
              onClick={() => {
                if (!saveDisabled) onSave();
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
            {!confirmDelete && legal && id && !dirty && !pending ? (
              <Link
                href={`/practice?p1=${encodeURIComponent(id)}`}
                className={styles.play}
                data-testid="play-cta"
              >
                Play in practice
              </Link>
            ) : !confirmDelete && legal ? (
              <button
                type="button"
                className={styles.play}
                data-testid="play-cta"
                aria-disabled={saveBlocked}
                aria-describedby={playMissing ? "play-missing" : undefined}
                onClick={() => {
                  if (!saveBlocked) onSave({ play: true });
                }}
              >
                {save.kind === "saving" ? "Saving…" : "Save & play"}
              </button>
            ) : !confirmDelete ? (
              <button
                type="button"
                className={styles.play}
                data-testid="play-cta"
                aria-disabled="true"
                aria-describedby={playMissing ? "play-missing" : undefined}
              >
                Play in practice
              </button>
            ) : null}
            {id && (
              <button
                type="button"
                className={styles.secondary}
                aria-haspopup="dialog"
                aria-expanded={confirmDelete}
                onClick={(event) => {
                  deleteOpener.current = event.currentTarget;
                  setDeleteError(null);
                  setConfirmDelete(true);
                }}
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
          {COSMETICS_ENABLED && artStatus !== null && (
            <p role="status" className={styles.saveStatus} data-testid="art-status">
              {artStatus}
            </p>
          )}
          <p
            role="status"
            className={
              save.kind === "error"
                ? styles.error
                : save.kind === "saved" && !dirty
                  ? styles.saveConfirmed
                  : styles.saveStatus
            }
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
                : dirty
                  ? "Unsaved changes."
                  : ""}
          </p>
          {saveHint && <p className={styles.hint}>{saveHint}</p>}
          {playMissing && !(legal && id && !dirty && !pending) && (
            <p id="play-missing" className={styles.hint} data-testid="play-missing">
              {playMissing}
            </p>
          )}
          {pendingAdd && (
            <p className={styles.hint} data-testid="pending-add">
              Choose a Legend to add {pendingAdd}.
            </p>
          )}
        </div>

        {id && confirmDelete && (
          <InlineConfirmDialog
            label="Confirm deletion"
            testId="delete-confirm"
            message="Delete this deck for good?"
            keepLabel="Cancel"
            confirmLabel="Confirm delete"
            confirmDisabled={pending}
            error={deleteError}
            onKeep={() => {
              setConfirmDelete(false);
              setDeleteError(null);
            }}
            onConfirm={onDelete}
            returnFocusRef={deleteOpener}
          />
        )}
      </header>

      {leave && (
        <InlineConfirmDialog
          label="Confirm leave deck"
          testId="leave-confirm"
          message="Discard unsaved changes?"
          keepLabel="Stay"
          confirmLabel="Leave page"
          onKeep={() => setLeave(null)}
          onConfirm={confirmLeave}
          returnFocusRef={opener}
        />
      )}
      {pendingDraft && (
        <div className={styles.draftBanner} role="status" data-testid="draft-banner">
          <p>Unsaved draft found from your last edit.</p>
          <div className={styles.draftActions}>
            <button type="button" className={styles.secondary} onClick={restoreDraft}>
              Restore draft
            </button>
            <button type="button" className={styles.secondary} onClick={discardDraft}>
              Discard
            </button>
          </div>
        </div>
      )}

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
            onChange={(e) => {
              const next = setLegend(list, e.target.value, summaries);
              if (pendingAdd !== null) {
                const card = summaries.find((entry) => entry.name === pendingAdd);
                setPendingAdd(null);
                if (card) {
                  const slot = addSlotFor(card);
                  const reason = slot === null ? null : addBlockReason(next, card, slot, summaries);
                  if (reason !== null) {
                    edit(next);
                    setNotice({ kind: "error", message: reason });
                    return;
                  }
                  if (slot !== null) {
                    edit(addCard(next, card, slot, summaries));
                    if (!cardRulesSupport(card)) {
                      setNotice({
                        kind: "warning",
                        message: `${card.name} has no rules script yet: it will play without rules text.`,
                      });
                    }
                    return;
                  }
                }
              }
              edit(next);
            }}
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
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </label>
                  <p role="status" className={styles.count} data-testid="catalog-count">
                    {loadingCatalog
                      ? "Loading cards…"
                      : replaceFailed
                        ? "0 cards"
                        : results?.total === 1
                          ? "1 card"
                          : `${results?.total ?? 0} cards`}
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
                  {isMainLikeSlot(slot) && (
                    <div className={styles.compactFilters}>
                      <label className={styles.field}>
                        <span className={styles.label}>Type</span>
                        <select
                          className={styles.input}
                          value={type ?? ""}
                          onChange={(e) => setType((e.target.value || null) as CardType | null)}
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
                          onChange={(e) =>
                            setCost(e.target.value === "" ? null : Number(e.target.value))
                          }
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

              {catalogError?.key === catalogKey && (
                <p role="alert" className={styles.muted}>
                  {catalogError.message}{" "}
                  <button type="button" className={styles.secondary} onClick={() => retry()}>
                    Try again
                  </button>
                </p>
              )}
              {loadingCatalog ? (
                <p role="status" className={styles.muted}>
                  Loading cards…
                </p>
              ) : replaceFailed ? null : results === null || results.total === 0 ? (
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
                  {results.cards.map((card, index) => (
                    <li key={card.name} className={styles.cell}>
                      <CardTile
                        card={card}
                        variant="grid"
                        priority={index < LCP_EAGER_COUNT}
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
              {results !== null && results.total > results.cards.length && (
                <div className={styles.catalogFoot}>
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-busy={loadingMore}
                    onClick={() => void showMore()}
                  >
                    Show more ({results.total - results.cards.length} left)
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <aside id="deck-panel-pane" className={styles.panel} aria-label="Your deck">
          <div className={styles.panelScroll}>
            {COSMETICS_ENABLED ? (
              artCardName !== null ? (
                <CardArtPanel
                  key={artCardName}
                  cardName={artCardName}
                  card={artDetails[artCardName] ?? null}
                  selectedPrintId={cardArts[artCardName]}
                  deckName={name}
                  altCount={altCount}
                  onSelect={(printId) => selectArt(artCardName, printId)}
                  onResetAll={resetAltArts}
                  onClose={() => setArtCardName(null)}
                />
              ) : altCount > 0 ? (
                <section className={styles.artSummary} data-testid="art-summary">
                  <h2 className={styles.groupHead}>
                    <span>Card art</span>
                    <span className={styles.artBadge}>{altCount} alternate art</span>
                  </h2>
                  <p className={styles.groupEmpty}>
                    {altCount === 1
                      ? "1 card uses alternate art in this deck."
                      : `${altCount} cards use alternate art in this deck.`}
                  </p>
                </section>
              ) : null
            ) : null}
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
              {deckSupportSummary(unsupportedMain, MIN_MAIN_DECK_SIZE)}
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
                  <span className={styles.groupCount}>{mainDeckCounterText(counts.main)}</span>
                </h2>
                {list.champion === "" && list.mainDeck.length === 0 ? (
                  <p className={styles.groupEmpty}>No cards yet.</p>
                ) : (
                  <ul className={styles.rows}>
                    {list.champion !== "" && (
                      <DeckRow
                        name={list.champion}
                        count={1}
                        chip="Chosen Champion"
                        entry={false}
                        art={artInfoFor(list.champion)}
                        artOpen={COSMETICS_ENABLED && artCardName === list.champion}
                        onArt={COSMETICS_ENABLED ? () => setArtCardName(list.champion) : undefined}
                      />
                    )}
                    {list.mainDeck.map((e) => (
                      <DeckRow
                        key={e.name}
                        name={e.name}
                        count={e.count}
                        onAdd={() => addByName(e.name, "main")}
                        onRemove={() => edit(removeCard(list, e.name, "main"))}
                        art={artInfoFor(e.name)}
                        artOpen={COSMETICS_ENABLED && artCardName === e.name}
                        onArt={COSMETICS_ENABLED ? () => setArtCardName(e.name) : undefined}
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
                        art={artInfoFor(e.name)}
                        artOpen={COSMETICS_ENABLED && artCardName === e.name}
                        onArt={COSMETICS_ENABLED ? () => setArtCardName(e.name) : undefined}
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
                        art={artInfoFor(n)}
                        artOpen={COSMETICS_ENABLED && artCardName === n}
                        onArt={COSMETICS_ENABLED ? () => setArtCardName(n) : undefined}
                      />
                    ))}
                  </ul>
                )}
              </div>
              <div className={styles.group} data-testid="sideboard-group">
                <h2 className={styles.groupHead}>
                  <span>Sideboard</span>
                  <span className={styles.groupCount} data-testid="sideboard-count">
                    {counts.sideboard}/{MAX_SIDEBOARD_SIZE}
                  </span>
                </h2>
                {(list.sideboard ?? []).length === 0 ? (
                  <p className={styles.groupEmpty}>No sideboard cards yet.</p>
                ) : (
                  <ul className={styles.rows}>
                    {(list.sideboard ?? []).map((e) => (
                      <DeckRow
                        key={e.name}
                        testId="sideboard-entry"
                        name={e.name}
                        count={e.count}
                        onAdd={() => addByName(e.name, "sideboard")}
                        onRemove={() => edit(removeCard(list, e.name, "sideboard"))}
                        art={artInfoFor(e.name)}
                        artOpen={COSMETICS_ENABLED && artCardName === e.name}
                        onArt={COSMETICS_ENABLED ? () => setArtCardName(e.name) : undefined}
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
  if (slot === "sideboard") return list.sideboard?.find((e) => e.name === name)?.count ?? 0;
  if (slot === "rune") return list.runes.find((e) => e.name === name)?.count ?? 0;
  return list.battlefields.includes(name) ? 1 : 0;
}

function SlotCard(props: {
  label: string;
  card: (CatalogSummary & { imageUrl?: string | null }) | undefined;
  empty: string;
}) {
  return (
    <div className={styles.slot} data-empty={props.card === undefined}>
      {props.card && (
        <CardImage
          src={props.card.imageUrl}
          sizes="48px"
          landscape={props.card.type === "battlefield"}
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
  value?: number;
  text?: string;
  target: number;
  met: boolean;
}) {
  return (
    <div className={styles.counter} data-met={props.met}>
      <span className={styles.counterLabel}>{props.label}</span>
      <span className={styles.counterValue} data-testid={`counter-${props.id}`}>
        {props.text ?? `${props.value}/${props.target}`}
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

function DeckRow(props: {
  name: string;
  count: number;
  testId?: string;
  chip?: string;
  entry?: boolean;
  onAdd?: () => void;
  onRemove?: () => void;
  art?: { imageUrl: string | null; badge: string | null; landscape: boolean };
  artOpen?: boolean;
  onArt?: () => void;
}) {
  return (
    <li
      className={styles.row}
      data-testid={props.entry === false ? undefined : (props.testId ?? "deck-entry")}
      data-card-name={props.entry === false ? undefined : props.name}
      data-selected={props.artOpen === true ? "true" : undefined}
    >
      {props.art?.imageUrl ? (
        <span className={styles.rowArt} aria-hidden="true">
          <CardImage
            src={props.art.imageUrl}
            sizes="32px"
            landscape={props.art.landscape}
            frameClassName={styles.rowArtFrame}
          />
        </span>
      ) : null}
      <span className={styles.rowText}>
        <span className={styles.rowName}>{props.name}</span>
        {props.chip ? <span className={styles.chip}>{props.chip}</span> : null}
        {props.art?.badge ? (
          <span
            className={props.art.badge === "Alternate art" ? styles.artBadgeAlt : styles.artBadge}
          >
            {props.art.badge}
          </span>
        ) : null}
      </span>
      <span className={styles.rowCount} data-testid="entry-count">
        {props.count}
      </span>
      <span className={styles.rowButtons}>
        {props.onArt ? (
          <button
            type="button"
            className={styles.artButton}
            aria-label={`Card art for ${props.name}`}
            aria-pressed={props.artOpen === true}
            onClick={props.onArt}
          >
            Art
          </button>
        ) : null}
        {props.onRemove && (
          <button
            type="button"
            className={styles.step}
            aria-label={`Remove one ${props.name}`}
            onClick={props.onRemove}
          >
            −
          </button>
        )}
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
