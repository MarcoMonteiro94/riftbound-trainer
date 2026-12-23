import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getDeckAction = vi.fn();
const notFound = vi.fn();

vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: async () => ({ id: "test", email: null, displayName: null }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => notFound(),
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("@/app/decks/actions", () => ({
  getDeckAction: (id: unknown) => getDeckAction(id),
}));
vi.mock("@/app/decks/deck-editor", () => ({
  DeckEditor: () => null,
}));

const { default: DeckPage } = await import("@/app/decks/[id]/page");

const id = "00000000-0000-4000-8000-000000000000";
const renderPage = async () =>
  renderToStaticMarkup(
    await DeckPage({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve({}),
    }),
  );

beforeEach(() => {
  getDeckAction.mockReset();
  notFound.mockReset();
});

describe("/decks/[id] exception states", () => {
  it("maps a missing deck to the not-found boundary, not an error screen", async () => {
    getDeckAction.mockResolvedValue({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
    notFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("maps a database failure to the honest unavailable notice with Retry", async () => {
    getDeckAction.mockRejectedValue(new Error("DATABASE_URL is not set"));
    const html = await renderPage();
    expect(html).toContain('data-testid="deck-load-error"');
    expect(html).toContain("Saved decks are unavailable");
    expect(html).toContain("Retry");
    expect(html).not.toContain("README");
    expect(html).not.toContain("Deck not found");
    expect(html).not.toContain("Try again");
  });

  it("keeps the unavailable code on the same notice, not the not-found boundary", async () => {
    getDeckAction.mockResolvedValue({
      ok: false,
      code: "unavailable",
      error: "Saved decks are unavailable",
    });
    const html = await renderPage();
    expect(html).toContain('data-testid="deck-load-error"');
    expect(html).toContain("Saved decks are unavailable");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("shows a dedicated invalid-link screen for a malformed id", async () => {
    getDeckAction.mockResolvedValue({
      ok: false,
      code: "invalid",
      error: "Invalid deck data.",
    });
    const html = await renderPage();
    expect(html).toContain('data-testid="deck-load-error"');
    expect(html).toContain("This deck link is not valid");
    expect(html).toContain('href="/decks"');
    expect(notFound).not.toHaveBeenCalled();
  });
});
