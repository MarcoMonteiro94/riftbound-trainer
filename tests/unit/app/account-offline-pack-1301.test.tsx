// @vitest-environment jsdom
/** #1301: o Offline pack saiu do /play e mora no /account, com os mesmos decks. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountOfflinePack } from "@/app/account/account-offline-pack";
import { playStarterDecks, playTournamentDecks } from "@/app/play/play-decks";
import { LOCAL_DECKS_STORAGE_KEY } from "@/app/decks/local-deck";
import { deckListSchema, STARTER_DECKS } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const download = vi.fn<(input: unknown) => Promise<object>>(async () => ({
  downloadedAt: 1,
  urls: 3,
  persisted: true,
}));
vi.mock("@/lib/offline/pack", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offline/pack")>()),
  downloadOfflinePack: (input: unknown) => download(input),
  offlinePackStatus: async () => null,
  formatPackStatus: () => "Offline pack ready.",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const decks = [...playStarterDecks(), ...playTournamentDecks()];
const annie = STARTER_DECKS[0]!;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.clear();
  download.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = () => act(async () => root.render(<AccountOfflinePack decks={decks} />));
const downloadPack = () =>
  act(async () =>
    container.querySelector<HTMLElement>('[data-testid="offline-pack-download"]')!.click(),
  );

describe("Offline pack on /account", () => {
  it("packs your deck and the other side of the table", async () => {
    window.localStorage.setItem("riftbound.play.equippedDeck", "garen");
    window.localStorage.setItem("riftbound.play.botDeck", "azir-emperor-of-the-sands");
    await render();
    expect(container.textContent).toContain(
      "art for Garen – Might of Demacia vs Azir – Emperor of the Sands",
    );
    await downloadPack();
    expect(download).toHaveBeenCalledWith({
      p1: "garen",
      p2: "azir-emperor-of-the-sands",
      cards: [],
    });
  });

  it("packs the default opponent when the bot deck is a surprise", async () => {
    window.localStorage.setItem("riftbound.play.botDeck", "surprise");
    await render();
    await downloadPack();
    expect(download).toHaveBeenCalledWith({ p1: "annie", p2: "garen", cards: [] });
  });

  it("sends the card names of a local draft, which the server cannot resolve", async () => {
    const list = deckListSchema.parse({
      legend: annie.legend,
      champion: annie.champion,
      mainDeck: annie.mainDeck
        .map((e) => ({ ...e, count: e.name === annie.champion ? e.count - 1 : e.count }))
        .filter((e) => e.count > 0),
      runes: annie.runes,
      battlefields: annie.battlefields,
    });
    window.localStorage.setItem(
      LOCAL_DECKS_STORAGE_KEY,
      JSON.stringify([{ id: "local-a", name: "Local Annie", list, updatedAt: 1 }]),
    );
    window.localStorage.setItem("riftbound.play.equippedDeck", "local-a");
    await render();
    await downloadPack();
    const { cards } = download.mock.calls[0]![0] as { cards: string[] };
    expect(cards).toContain(annie.legend);
    expect(cards).toContain(annie.battlefields[0]);
  });
});
