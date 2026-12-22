import { describe, expect, it, vi } from "vitest";

// Estes testes cobrem a lógica da tela de cosméticos quando a área está ligada;
// com a flag desligada (#1280) o handler recusa antes de validar (hidden-1280).
vi.mock("@/lib/cosmetics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cosmetics")>()),
  COSMETICS_ENABLED: true,
}));

const { saveCosmeticsHandler } = await import("@/app/cosmetics/handlers");

const update = () =>
  vi.fn(async (userId: string, cosmetics: { playmat: string; cardback: string }) => ({
    id: userId,
    displayName: null,
    premium: true,
    playmatId: cosmetics.playmat,
    cardbackId: cosmetics.cardback,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }));

describe("cosmetics server handlers (#1019)", () => {
  it("rejects guests and free accounts before touching the database", async () => {
    const dbUpdate = update();
    const input = { playmatId: "playmat-fury", cardbackId: "cardback-fury" };
    expect(await saveCosmeticsHandler(input, null, dbUpdate as never)).toEqual({
      ok: false,
      error: "Sign in to save cosmetics.",
    });
    expect(
      await saveCosmeticsHandler(input, { userId: "u1", premium: false }, dbUpdate as never),
    ).toEqual({ ok: false, error: "Premium isn't active on this account." });
    expect(dbUpdate).not.toHaveBeenCalled();
  });

  it("rejects unknown ids and arbitrary URLs", async () => {
    const dbUpdate = update();
    const viewer = { userId: "u1", premium: true };
    expect(
      await saveCosmeticsHandler(
        { playmatId: "https://evil.example/mat.svg", cardbackId: DB_CARDBACK },
        viewer,
        dbUpdate as never,
      ),
    ).toEqual({ ok: false, error: "Choose a valid playmat and card back." });
    expect(
      await saveCosmeticsHandler(
        { playmatId: DB_PLAYMAT, cardbackId: "../cardback.svg" },
        viewer,
        dbUpdate as never,
      ),
    ).toEqual({ ok: false, error: "Choose a valid playmat and card back." });
    expect(
      await saveCosmeticsHandler({ playmatId: DB_PLAYMAT }, viewer, dbUpdate as never),
    ).toEqual({ ok: false, error: "Choose a valid playmat and card back." });
    expect(dbUpdate).not.toHaveBeenCalled();
  });

  it("saves for a premium account and maps failures honestly", async () => {
    const dbUpdate = update();
    const viewer = { userId: "u1", premium: true };
    expect(
      await saveCosmeticsHandler(
        { playmatId: "playmat-fury", cardbackId: "cardback-chaos" },
        viewer,
        dbUpdate as never,
      ),
    ).toEqual({
      ok: true,
      value: { playmatId: "playmat-fury", cardbackId: "cardback-chaos" },
    });
    expect(dbUpdate).toHaveBeenCalledWith("u1", {
      playmat: "playmat-fury",
      cardback: "cardback-chaos",
    });
    expect(
      await saveCosmeticsHandler(
        { playmatId: DB_PLAYMAT, cardbackId: DB_CARDBACK },
        viewer,
        (async () => {
          throw new Error("connection refused");
        }) as never,
      ),
    ).toEqual({
      ok: false,
      error: "Couldn't save your selection. Check your connection and try again.",
    });
    expect(
      await saveCosmeticsHandler(
        { playmatId: DB_PLAYMAT, cardbackId: DB_CARDBACK },
        viewer,
        (async () => null) as never,
      ),
    ).toEqual({ ok: false, error: "Profile not found." });
  });
});

const DB_PLAYMAT = "playmat-archive-gold";
const DB_CARDBACK = "cardback-archive-gold";
