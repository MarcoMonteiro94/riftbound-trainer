// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MATCH_RESULTS_KEY } from "@/lib/sim/client/match-store";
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

beforeEach(async () => {
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.signOutAction.mockReset();
  mocks.signOutAction.mockResolvedValue({ ok: true });
  setOnline(true);
  await saveDeckSnapshot([SAVED], undefined, 1000);
  await saveHistorySnapshot([{ id: "m1", deck: "Account A Deck" }], undefined, 2000);
  window.localStorage.setItem(
    MATCH_RESULTS_KEY,
    JSON.stringify([{ id: "m1", label: "Account A Deck" }]),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  window.localStorage.clear();
});

describe("SignOutButton account snapshot cleanup (#1180)", () => {
  it("clears the saved decks snapshot and practice history after signing out", async () => {
    render(<SignOutButton testId="account-sign-out" redirectTo="/" navigate={mocks.replace} />);

    await click(byTestId("account-sign-out")!);

    expect(mocks.replace).toHaveBeenCalledWith("/");
    expect(await readDeckSnapshot()).toBeNull();
    expect(window.localStorage.getItem(MATCH_RESULTS_KEY)).toBeNull();
    await expect.poll(async () => await readHistorySnapshot()).toEqual([]);
  });

  it("keeps the snapshots when sign-out fails", async () => {
    mocks.signOutAction.mockRejectedValue(new Error("Failed to fetch"));
    render(<SignOutButton testId="shell-sign-out" navigate={mocks.replace} />);

    await click(byTestId("shell-sign-out")!);

    expect(mocks.replace).not.toHaveBeenCalled();
    expect((await readDeckSnapshot())?.decks).toEqual([SAVED]);
    expect(window.localStorage.getItem(MATCH_RESULTS_KEY)).not.toBeNull();
  });
});
