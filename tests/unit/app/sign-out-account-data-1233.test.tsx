// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_MATCH_KEY, MATCH_RESULTS_KEY } from "@/lib/sim/client/match-store";
import { draftKey } from "@/app/decks/deck-draft";
import { matchFoundSeenKey, matchOriginKey, onlineSessionKey } from "@/app/online/online-session";
import {
  readDeckSnapshot,
  readHistorySnapshot,
  saveDeckSnapshot,
  saveHistorySnapshot,
} from "@/lib/offline/store";
import type { PlayDeckView } from "@/app/play/play-decks";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  signOutAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: vi.fn() }),
}));
vi.mock("@/app/login/actions", () => ({
  signOutAction: (...args: unknown[]) => mocks.signOutAction(...args),
}));

import { SignOutButton } from "@/components/shell/SignOutButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SAVED: PlayDeckView = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  name: "Account A Deck",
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

const ACTIVE_MATCH = JSON.stringify({
  v: 1,
  key: "seed:3:bot:annie:annie:",
  href: "/practice?seed=3&vs=bot",
  label: "Account A Deck · Seed 3",
  deck: "Account A Deck",
  vs: "bot",
  turn: 1,
  intents: [],
  applied: 0,
  hash: "hash",
});

let host: HTMLElement;
let root: Root | null = null;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
}

function seedAccountData() {
  window.localStorage.setItem(ACTIVE_MATCH_KEY, ACTIVE_MATCH);
  window.localStorage.setItem(
    MATCH_RESULTS_KEY,
    JSON.stringify([{ id: "m1", label: "Account A Deck" }]),
  );
  window.localStorage.setItem(draftKey(null), JSON.stringify({ name: "Account A Draft" }));
  window.localStorage.setItem(
    draftKey("aaaaaaaa-1111-4111-8111-111111111111"),
    JSON.stringify({ name: "Account A Draft" }),
  );
  window.localStorage.setItem(
    onlineSessionKey("ROOM2345"),
    JSON.stringify({ token: "a", seat: "p1" }),
  );
  window.sessionStorage.setItem(
    onlineSessionKey("ROOM2345"),
    JSON.stringify({ token: "a", seat: "p1" }),
  );
  window.localStorage.setItem(
    matchOriginKey("ROOM2345"),
    JSON.stringify({ kind: "queue", mode: "casual" }),
  );
  window.localStorage.setItem(matchFoundSeenKey("ROOM2345"), "1");
  window.sessionStorage.setItem("riftbound.online.name", "Account A");
  window.sessionStorage.setItem("riftbound.online.name.account-a", "Account A scoped");
  window.localStorage.setItem("riftbound.theme", "dark");
  window.sessionStorage.setItem("unrelated-session-key", "keep");
}

function expectAccountDataKept() {
  expect(window.localStorage.getItem(ACTIVE_MATCH_KEY)).toBe(ACTIVE_MATCH);
  expect(window.localStorage.getItem(draftKey(null))).not.toBeNull();
  expect(
    window.localStorage.getItem(draftKey("aaaaaaaa-1111-4111-8111-111111111111")),
  ).not.toBeNull();
  expect(window.localStorage.getItem(onlineSessionKey("ROOM2345"))).not.toBeNull();
  expect(window.sessionStorage.getItem(onlineSessionKey("ROOM2345"))).not.toBeNull();
  expect(window.localStorage.getItem(matchOriginKey("ROOM2345"))).not.toBeNull();
  expect(window.localStorage.getItem(matchFoundSeenKey("ROOM2345"))).not.toBeNull();
  expect(window.sessionStorage.getItem("riftbound.online.name")).toBe("Account A");
  expect(window.sessionStorage.getItem("riftbound.online.name.account-a")).toBe("Account A scoped");
}

beforeEach(async () => {
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.signOutAction.mockReset();
  mocks.signOutAction.mockResolvedValue({ ok: true });
  setOnline(true);
  window.localStorage.clear();
  window.sessionStorage.clear();
  await saveDeckSnapshot([SAVED], undefined, 1000);
  await saveHistorySnapshot([{ id: "m1", deck: "Account A Deck" }], undefined, 2000);
  seedAccountData();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("SignOutButton account data cleanup (#1233)", () => {
  it("clears the active practice match, deck drafts and online residues after signing out", async () => {
    render(<SignOutButton testId="account-sign-out" redirectTo="/" navigate={mocks.replace} />);

    await click(byTestId("account-sign-out")!);

    expect(mocks.replace).toHaveBeenCalledWith("/");
    expect(window.localStorage.getItem(ACTIVE_MATCH_KEY)).toBeNull();
    expect(window.localStorage.getItem(MATCH_RESULTS_KEY)).toBeNull();
    expect(
      Object.keys(window.localStorage).filter((key) => key.startsWith("riftbound.deck-draft.")),
    ).toEqual([]);
    expect(
      Object.keys(window.sessionStorage).filter((key) => key.startsWith("riftbound.online.")),
    ).toEqual([]);
    expect(
      Object.keys(window.localStorage).filter((key) => key.startsWith("riftbound.online.")),
    ).toEqual([]);
    expect(window.localStorage.getItem("riftbound.theme")).toBe("dark");
    expect(window.sessionStorage.getItem("unrelated-session-key")).toBe("keep");
    expect(await readDeckSnapshot()).toBeNull();
    await expect.poll(async () => await readHistorySnapshot()).toEqual([]);
  });

  it("keeps the active match, drafts and online residues when sign-out fails", async () => {
    mocks.signOutAction.mockRejectedValue(new Error("Failed to fetch"));
    render(<SignOutButton testId="shell-sign-out" navigate={mocks.replace} />);

    await click(byTestId("shell-sign-out")!);

    expect(mocks.replace).not.toHaveBeenCalled();
    expectAccountDataKept();
    expect((await readDeckSnapshot())?.decks).toEqual([SAVED]);
  });
});
