// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayDeckView } from "@/app/play/play-decks";
import { PROTOCOL_VERSION } from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadDeckCatalogMock = vi.fn();
const connectQuickMatchMock = vi.fn();
const pushMock = vi.fn();

vi.mock("@/app/play/deck-catalog", () => ({
  loadDeckCatalog: () => loadDeckCatalogMock(),
}));
vi.mock("@/lib/sim/client/online/extensions/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sim/client/online/extensions/queue")>();
  return {
    ...actual,
    connectQuickMatch: (options: unknown) => connectQuickMatchMock(options),
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

const { onlineDeckOptions } = await import("@/app/online/online-decks");
const { QuickMatchEntry } = await import("@/app/online/slots/quick-match-entry");
const { default: OnlinePage } = await import("@/app/online/page");

const view = (
  overrides: Partial<PlayDeckView> & Pick<PlayDeckView, "id" | "name" | "kind">,
): PlayDeckView => ({
  legendName: "Annie - Dark Child",
  domains: [],
  artUrls: [],
  mainCount: 40,
  runeCount: 12,
  battlefieldCount: 3,
  unscriptedCount: 0,
  isLegal: true,
  unsupportedCount: 0,
  ...overrides,
});

const DECKS = [
  view({ id: "annie", name: "Annie – Dark Child", kind: "starter" }),
  view({
    id: "garen",
    name: "Garen – Might of Demacia",
    kind: "starter",
    legendName: "Garen - Might of Demacia",
  }),
  view({
    id: "saved-legal",
    name: "Saved Garen",
    kind: "saved",
    legendName: "Garen - Might of Demacia",
  }),
  view({ id: "saved-draft", name: "Half built", kind: "saved", isLegal: false }),
  view({ id: "local-1", name: "Local draft", kind: "local" }),
];

const OPTIONS = [
  {
    kind: "starter" as const,
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
  },
  {
    kind: "starter" as const,
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
  {
    kind: "saved" as const,
    id: "saved-legal",
    name: "Saved Garen",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
];

interface FakeQueueClient {
  status: "connecting" | "connected" | "closed";
  readonly send: ReturnType<typeof vi.fn>;
  readonly cancel: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

function renderQuickMatch(decks?: readonly (typeof OPTIONS)[number][]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(decks === undefined ? <QuickMatchEntry /> : <QuickMatchEntry decks={decks} />),
  );
  return {
    container,
    root,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

let clients: FakeQueueClient[] = [];
let lastOptions: {
  onStatus?: (status: "connecting" | "connected" | "closed") => void;
  onQueue?: (message: unknown) => void;
  onError?: (message: { message: string }) => void;
} = {};

beforeEach(() => {
  clients = [];
  lastOptions = {};
  connectQuickMatchMock.mockReset();
  connectQuickMatchMock.mockImplementation((options: typeof lastOptions) => {
    lastOptions = options;
    const client: FakeQueueClient = {
      status: "connecting",
      send: vi.fn().mockReturnValue(true),
      cancel: vi.fn().mockReturnValue(true),
      dispose: vi.fn(),
    };
    clients.push(client);
    return client;
  });
});

describe("onlineDeckOptions", () => {
  it("keeps the starters and saved decks, dropping local drafts and illegal saved decks", () => {
    expect(onlineDeckOptions(DECKS)).toEqual([
      ...OPTIONS,
      {
        kind: "saved",
        id: "saved-draft",
        name: "Half built",
        legend: "Annie - Dark Child",
        isLegal: false,
      },
    ]);
    expect(onlineDeckOptions(DECKS, { legalOnly: true })).toEqual(OPTIONS);
  });

  it("the /online page loads the deck catalog and passes only legal starters and saved decks to the hub", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    const element = (await OnlinePage({
      searchParams: Promise.resolve({ seed: "7" }),
    })) as { props: { decks?: unknown; seedParam?: string } };
    expect(element.props.decks).toEqual(OPTIONS);
    expect(element.props.seedParam).toBe("7");
  });
});

describe("QuickMatchEntry deck selector", () => {
  let mounted: ReturnType<typeof renderQuickMatch> | null = null;

  afterEach(() => {
    mounted?.unmount();
    mounted = null;
  });

  it("defaults to Annie, lists the deck options and sends the default DeckChoice on queue join", () => {
    mounted = renderQuickMatch(OPTIONS);
    const select = mounted.container.querySelector<HTMLSelectElement>(
      '[data-testid="quick-match-deck"]',
    )!;
    expect(select.value).toBe("starter:annie");
    expect([...select.options].map((option) => option.value)).toEqual([
      "starter:annie",
      "starter:garen",
      "saved:saved-legal",
    ]);
    expect(select.options[0]!.textContent).toBe("Annie – Dark Child");
    expect(mounted.container.textContent).toContain("Your deck");

    act(() =>
      mounted!.container.querySelector<HTMLButtonElement>('[data-testid="quick-match"]')!.click(),
    );
    expect(connectQuickMatchMock).toHaveBeenCalledTimes(1);
    expect(clients).toHaveLength(1);
    act(() => lastOptions.onStatus?.("connected"));
    expect(clients[0]!.send).toHaveBeenCalledWith({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      deck: { kind: "starter", id: "annie" },
    });
  });

  it("sends the chosen saved or starter deck and disables the selector while waiting", () => {
    mounted = renderQuickMatch(OPTIONS);
    const select = mounted.container.querySelector<HTMLSelectElement>(
      '[data-testid="quick-match-deck"]',
    )!;
    act(() => {
      select.value = "starter:garen";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() =>
      mounted!.container.querySelector<HTMLButtonElement>('[data-testid="quick-match"]')!.click(),
    );
    expect(select.disabled).toBe(true);
    act(() => lastOptions.onStatus?.("connected"));
    expect(clients[0]!.send).toHaveBeenCalledWith({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      deck: { kind: "starter", id: "garen" },
    });

    act(() => lastOptions.onQueue?.({ type: "queue", v: PROTOCOL_VERSION, state: "cancelled" }));
    expect(select.disabled).toBe(false);
    act(() => {
      select.value = "saved:saved-legal";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() =>
      mounted!.container.querySelector<HTMLButtonElement>('[data-testid="quick-match"]')!.click(),
    );
    act(() => lastOptions.onStatus?.("connected"));
    expect(clients[1]!.send).toHaveBeenCalledWith({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      deck: { kind: "saved", id: "saved-legal" },
    });
  });

  it("omits the deck when no options were loaded so the server falls back to Annie", () => {
    mounted = renderQuickMatch();
    expect(mounted.container.querySelector('[data-testid="quick-match-deck"]')).toBeNull();
    act(() =>
      mounted!.container.querySelector<HTMLButtonElement>('[data-testid="quick-match"]')!.click(),
    );
    act(() => lastOptions.onStatus?.("connected"));
    expect(clients[0]!.send).toHaveBeenCalledWith({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
    });
  });

  it("shows the server's rejection when the chosen deck is invalid", () => {
    mounted = renderQuickMatch(OPTIONS);
    act(() =>
      mounted!.container.querySelector<HTMLButtonElement>('[data-testid="quick-match"]')!.click(),
    );
    act(() => lastOptions.onStatus?.("connected"));
    act(() =>
      lastOptions.onError?.({
        message: "The Main Deck has 1 card; the minimum is 40.",
      }),
    );
    expect(mounted.container.querySelector('[data-testid="quick-match-error"]')?.textContent).toBe(
      "The Main Deck has 1 card; the minimum is 40.",
    );
  });
});
