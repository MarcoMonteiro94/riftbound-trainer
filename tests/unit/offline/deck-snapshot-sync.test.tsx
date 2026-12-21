// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayDeckView } from "@/app/play/play-decks";
import { DeckSnapshotSync } from "@/components/offline/DeckSnapshotSync";
import { readDeckSnapshot, saveDeckSnapshot } from "@/lib/offline/store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STARTER: PlayDeckView = {
  id: "annie",
  name: "Annie – Dark Child",
  kind: "starter",
  legendName: "Annie - Dark Child",
  domains: ["fury", "chaos"],
  artUrls: [null, null],
  mainCount: 40,
  runeCount: 12,
  battlefieldCount: 3,
  unscriptedCount: 0,
  isLegal: true,
  unsupportedCount: 0,
};

const SAVED: PlayDeckView = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  name: "Alice Offline Deck",
  kind: "saved",
  legendName: "Annie - Dark Child",
  domains: ["fury", "chaos"],
  artUrls: [null, null],
  mainCount: 40,
  runeCount: 12,
  battlefieldCount: 3,
  unscriptedCount: 0,
  isLegal: true,
  unsupportedCount: 0,
  updatedAt: 1_700_000_000_000,
  editHref: "/decks/aaaaaaaa-1111-4111-8111-111111111111",
};

let host: HTMLElement;
let root: Root | null = null;

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  await flush();
}

beforeEach(async () => {
  setOnline(true);
  await saveDeckSnapshot([], undefined, 1);
});

afterEach(() => {
  act(() => root?.unmount());
  root?.unmount();
  host?.remove();
  root = null;
  setOnline(true);
});

describe("DeckSnapshotSync offline snapshot safety (#1122)", () => {
  it("does not overwrite the snapshot when mounted offline with cached server decks", async () => {
    await saveDeckSnapshot([STARTER, SAVED], undefined, 1000);
    setOnline(false);

    await mount(<DeckSnapshotSync decks={[STARTER]} />);

    expect(await readDeckSnapshot()).toEqual({ savedAt: 1000, decks: [STARTER, SAVED] });
  });

  it("keeps the snapshot when stale cached decks change while offline (decks page)", async () => {
    await saveDeckSnapshot([STARTER, SAVED], undefined, 1000);
    setOnline(false);
    await mount(<DeckSnapshotSync decks={[STARTER]} />);

    act(() => root!.render(<DeckSnapshotSync decks={[STARTER, { ...STARTER, id: "garen" }]} />));
    await flush();

    expect(await readDeckSnapshot()).toEqual({ savedAt: 1000, decks: [STARTER, SAVED] });
  });

  it("does not write during hydration of cached HTML while offline", async () => {
    await saveDeckSnapshot([STARTER, SAVED], undefined, 1000);
    setOnline(true);
    const html = renderToString(<DeckSnapshotSync decks={[STARTER]} />);
    setOnline(false);
    host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    root = hydrateRoot(host, <DeckSnapshotSync decks={[STARTER]} />);
    await flush();

    expect(await readDeckSnapshot()).toEqual({ savedAt: 1000, decks: [STARTER, SAVED] });
  });

  it("waits for refreshed server decks instead of clobbering on reconnect", async () => {
    await saveDeckSnapshot([STARTER, SAVED], undefined, 1000);
    setOnline(false);
    await mount(<DeckSnapshotSync decks={[STARTER]} />);

    setOnline(true);
    act(() => window.dispatchEvent(new Event("online")));
    await flush();
    expect(await readDeckSnapshot()).toEqual({ savedAt: 1000, decks: [STARTER, SAVED] });

    act(() => root!.render(<DeckSnapshotSync decks={[STARTER, SAVED]} />));
    await flush();
    const snapshot = await readDeckSnapshot();
    expect(snapshot?.decks).toEqual([STARTER, SAVED]);
    expect(snapshot?.savedAt).toBeGreaterThan(1000);
  });

  it("mirrors fresh server decks into the snapshot while online", async () => {
    await saveDeckSnapshot([STARTER], undefined, 1000);
    setOnline(true);

    await mount(<DeckSnapshotSync decks={[STARTER, SAVED]} />);

    const snapshot = await readDeckSnapshot();
    expect(snapshot?.decks).toEqual([STARTER, SAVED]);
    expect(snapshot?.savedAt).toBeGreaterThan(1000);
  });
});
