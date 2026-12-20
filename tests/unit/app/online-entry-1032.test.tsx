// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomView } from "@/lib/sim/online";
import { CopyInviteButton } from "@/app/online/copy-invite-button";
import { OnlineLobby, type OnlineDeckOption } from "@/app/online/online-lobby";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const DECKS: readonly OnlineDeckOption[] = [
  {
    kind: "starter",
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
  },
  {
    kind: "starter",
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
];

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "lobby",
  seed: 7,
  seats: {
    p1: {
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
      deck: {
        name: "Annie – Dark Child",
        legend: "Annie - Dark Child",
        champion: "Annie - Fiery",
      },
    },
  },
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe("CopyInviteButton invite link states (#1032)", () => {
  const url = "https://trainer.test/online/room/ROOM2345";

  it("shows the invite URL and announces the copied state with a stable label", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    act(() => root.render(<CopyInviteButton url={url} showUrl />));
    expect(query("online-invite-url")?.textContent).toBe(url);

    const button = query("online-copy-invite") as HTMLButtonElement;
    expect(button.textContent).toBe("Copy invite link");
    await act(async () => button.click());
    expect(writeText).toHaveBeenCalledWith(url);
    expect(button.textContent).toBe("Link copied");
    const live = container.querySelector('[role="status"][aria-live="polite"]');
    expect(live?.textContent).toContain("Invite link copied.");
  });

  it("keeps the link visible and explains the failure when the clipboard is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    act(() => root.render(<CopyInviteButton url={url} showUrl />));
    const button = query("online-copy-invite") as HTMLButtonElement;
    await act(async () => button.click());
    expect(button.textContent).toBe("Copy invite link");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t copy the link",
    );
    expect(query("online-invite-url")?.textContent).toBe(url);
  });
});

describe("OnlineLobby invite card (#1032)", () => {
  it("shows the room code, invite URL and copy action in the lobby", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    act(() =>
      root.render(
        <OnlineLobby
          room={ROOM}
          seat="p1"
          connection="connected"
          decks={DECKS}
          selectedDeck="starter:annie"
          onReady={() => undefined}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const invite = container.querySelector('section[aria-label="Invite"]');
    expect(invite).not.toBeNull();
    expect(invite?.querySelector('[data-testid="online-room-code"]')?.textContent).toBe("ROOM2345");
    expect(invite?.querySelector('[data-testid="online-invite-url"]')?.textContent).toContain(
      "/online/room/ROOM2345",
    );
    expect(container.querySelector('[data-testid="online-lobby-source"]')?.textContent).toBe(
      "Room ROOM2345 · Seed 7",
    );
    expect(container.querySelector('[data-testid="online-lobby-mode"]')?.textContent).toBe(
      "Standard room",
    );

    const copy = invite?.querySelector<HTMLButtonElement>('[data-testid="online-copy-invite"]');
    expect(copy).not.toBeNull();
    await act(async () => copy!.click());
    expect(copy?.textContent).toBe("Link copied");
  });
});
