// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CosmeticsScreen } from "@/app/cosmetics/cosmetics-screen";
import { DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/app/cosmetics/actions", () => ({ saveCosmeticsAction: vi.fn() }));
import { saveCosmeticsAction } from "@/app/cosmetics/actions";
const saveMock = vi.mocked(saveCosmeticsAction);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  saveMock.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Partial<Parameters<typeof CosmeticsScreen>[0]> = {}) {
  act(() =>
    root.render(
      <CosmeticsScreen
        account="premium"
        displayName="Premium Patron"
        email="premium@riftbound.gg"
        initialCosmetics={DEFAULT_SEAT_COSMETICS}
        altArtDecks={[{ id: "deck-1", name: "Spellstorm Control", count: 1 }]}
        sampleAltArtUrl={null}
        {...props}
      />,
    ),
  );
}

const buttonExact = (testId: string) =>
  document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!;

describe("Cosmetics screen (#1019)", () => {
  it("guest sees the Premium notice, Sign in CTA and locked previews", () => {
    render({ account: "guest", displayName: null, email: null, altArtDecks: [] });
    expect(document.querySelector("h1")?.textContent).toBe("Cosmetics");
    expect(document.body.textContent).toContain("Cosmetics are a Premium feature");
    const signIn = document.querySelector<HTMLAnchorElement>('[data-testid="cosmetics-sign-in"]')!;
    expect(signIn.getAttribute("href")).toBe("/login?next=/cosmetics");
    expect(document.querySelectorAll('[aria-label="Locked"]')).toHaveLength(3);
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
    expect(document.querySelector('[data-account="guest"]')).not.toBeNull();
  });

  it("free account explains Premium and Get Premium stays honest (no billing)", () => {
    render({ account: "free", altArtDecks: [] });
    expect(document.body.textContent).toContain("Premium isn't active on this account");
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
    act(() => buttonExact("cosmetics-get-premium").click());
    const info = document.querySelector('[data-testid="premium-info"]');
    expect(info?.getAttribute("role")).toBe("status");
    expect(info?.textContent).toContain("billing isn't available yet");
    expect(document.body.textContent).toContain("enabled manually");
  });

  it("keeps Get Premium + Back to profile in one action row and Try again out of it (#1038)", () => {
    render({ account: "free", altArtDecks: [] });
    const actions = document.querySelector('[data-testid="cosmetics-notice-actions"]');
    expect(actions).not.toBeNull();
    const getPremium = actions!.querySelector('[data-testid="cosmetics-get-premium"]');
    const back = actions!.querySelector('[data-testid="cosmetics-back-to-profile"]');
    expect(getPremium?.tagName).toBe("BUTTON");
    expect(getPremium?.getAttribute("aria-describedby")).toBe("premium-note");
    expect(document.getElementById("premium-note")).not.toBeNull();
    expect(back?.getAttribute("href")).toBe("/login");
    expect(back?.textContent).toBe("Back to profile");
    expect(actions!.children).toHaveLength(2);

    act(() => (getPremium as HTMLElement).click());
    const retry = buttonExact("premium-try-again");
    expect(retry.className).toContain("noticeRetry");
    expect(retry.closest('[data-testid="cosmetics-notice-actions"]')).toBeNull();
    expect(document.querySelector('[data-testid="premium-info"]')?.getAttribute("role")).toBe(
      "status",
    );
  });

  it("keeps guest Sign in + Back to profile in the same action row (#1038)", () => {
    render({ account: "guest", displayName: null, email: null, altArtDecks: [] });
    const actions = document.querySelector('[data-testid="cosmetics-notice-actions"]')!;
    expect(actions.querySelector('[data-testid="cosmetics-sign-in"]')?.getAttribute("href")).toBe(
      "/login?next=/cosmetics",
    );
    expect(
      actions.querySelector('[data-testid="cosmetics-back-to-profile"]')?.getAttribute("href"),
    ).toBe("/login");
  });

  it("premium shows the summary, On the table preview and alt art count", () => {
    render();
    expect(document.body.textContent).toContain("Your table");
    expect(document.body.textContent).toContain("Archive Gold");
    expect(document.body.textContent).toContain("1 card in Spellstorm Control.");
    const preview = document.querySelector('[data-testid="on-the-table"] [role="img"]');
    expect(preview?.getAttribute("aria-label")).toContain("Archive Gold playmat");
    expect(document.querySelector('[data-account="premium"]')).not.toBeNull();
  });

  it("playmat picker uses a radiogroup and saves the selected mat to the account", async () => {
    saveMock.mockResolvedValue({
      ok: true,
      value: { playmatId: "playmat-fury", cardbackId: "cardback-archive-gold" },
    });
    render();
    act(() => buttonExact("change-playmat").click());
    expect(document.querySelector("h1")?.textContent).toBe("Playmat");
    const group = document.querySelector('[role="radiogroup"]');
    expect(group?.getAttribute("aria-label")).toBe("Playmat");
    const radios = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios).toHaveLength(7);
    expect(
      radios.find((radio) => radio.getAttribute("aria-checked") === "true")?.dataset.testid,
    ).toBe("cosmetic-option-playmat-archive-gold");
    act(() => buttonExact("cosmetic-option-playmat-fury").click());
    expect(document.querySelector('[data-testid="picker-dirty-chip"]')?.textContent).toBe(
      "Unsaved",
    );
    await act(async () => {
      buttonExact("cosmetics-save").click();
      await Promise.resolve();
    });
    expect(saveMock).toHaveBeenCalledWith({
      playmatId: "playmat-fury",
      cardbackId: "cardback-archive-gold",
    });
    expect(document.querySelector('[data-testid="saved-status"]')?.textContent).toBe(
      "Cosmetics saved.",
    );
    expect(
      document.querySelector('[data-testid="picker-preview"]')?.getAttribute("aria-label"),
    ).toContain("Fury Ember");
  });

  it("card back picker resets to Archive Gold draft and shows the privacy note", () => {
    render();
    act(() => buttonExact("change-cardback").click());
    expect(document.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe(
      "Card back",
    );
    expect(document.body.textContent).toContain("Nothing on the back identifies");
    act(() => buttonExact("cosmetic-option-cardback-chaos").click());
    expect(
      document.querySelector('[data-testid="picker-preview"]')?.getAttribute("aria-label"),
    ).toContain("Chaos Prism");
    act(() => buttonExact("cosmetics-reset-default").click());
    expect(
      document
        .querySelector('[data-testid="cosmetic-option-cardback-archive-gold"]')
        ?.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("shows an error alert with Try again and preserves the selection", async () => {
    saveMock
      .mockResolvedValueOnce({
        ok: false,
        error: "Couldn't save your selection. Check your connection and try again.",
      })
      .mockResolvedValueOnce({
        ok: true,
        value: { playmatId: "playmat-calm", cardbackId: "cardback-archive-gold" },
      });
    render();
    act(() => buttonExact("change-playmat").click());
    act(() => buttonExact("cosmetic-option-playmat-calm").click());
    await act(async () => {
      buttonExact("cosmetics-save").click();
      await Promise.resolve();
    });
    const alert = document.querySelector('[data-testid="cosmetics-error"]');
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("Couldn't save your selection");
    expect(
      document
        .querySelector('[data-testid="cosmetic-option-playmat-calm"]')
        ?.getAttribute("aria-checked"),
    ).toBe("true");
    await act(async () => {
      buttonExact("cosmetics-try-again").click();
      await Promise.resolve();
    });
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-testid="saved-status"]')?.textContent).toBe(
      "Cosmetics saved.",
    );
  });

  it("Reset cosmetics opens a modal dialog with Cancel focused and Esc closes it", async () => {
    render();
    act(() => buttonExact("reset-cosmetics").click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(
      document.querySelector('[data-testid="cancel-reset-cosmetics"]'),
    );
    expect(dialog?.textContent).toContain("Alternate art in decks is not changed.");
    act(() => {
      dialog!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => buttonExact("reset-cosmetics").click());
    saveMock.mockResolvedValue({
      ok: true,
      value: { playmatId: "playmat-archive-gold", cardbackId: "cardback-archive-gold" },
    });
    await act(async () => {
      buttonExact("confirm-reset-cosmetics").click();
      await Promise.resolve();
    });
    expect(saveMock).toHaveBeenCalledWith({
      playmatId: "playmat-archive-gold",
      cardbackId: "cardback-archive-gold",
    });
    expect(document.querySelector('[data-testid="saved-status"]')?.textContent).toBe(
      "Cosmetics reset to defaults.",
    );
  });
});
