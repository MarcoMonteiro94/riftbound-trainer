import { beforeEach, describe, expect, it, vi } from "vitest";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import { saveCosmeticsHandler } from "@/app/cosmetics/handlers";

const redirectMock = vi.fn((path: string): never => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});
const requirePageUserMock = vi.fn();
const getViewerMock = vi.fn();
const updateCosmeticsMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (path: string) => redirectMock(path),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) => revalidatePathMock(path, type),
}));
vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: (next: string) => requirePageUserMock(next),
}));
vi.mock("@/lib/auth/profile", () => ({
  getViewer: () => getViewerMock(),
}));
vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/db/profiles", () => ({
  updateCosmetics: (...args: unknown[]) => updateCosmeticsMock(...args),
}));

const { saveCosmeticsAction } = await import("@/app/cosmetics/actions");
const { default: CosmeticsPage } = await import("@/app/cosmetics/page");

const INPUT = { playmatId: "playmat-fury", cardbackId: "cardback-chaos" } as const;
const UNAVAILABLE = "Cosmetics are unavailable right now.";

describe("cosmetics hidden behind the flag (#1280)", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    requirePageUserMock.mockReset();
    getViewerMock.mockReset();
    updateCosmeticsMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("ships the single flag off by default", () => {
    expect(COSMETICS_ENABLED).toBe(false);
  });

  it("server action rejects changes without touching auth or the database", async () => {
    expect(await saveCosmeticsAction(INPUT)).toEqual({ ok: false, error: UNAVAILABLE });
    expect(getViewerMock).not.toHaveBeenCalled();
    expect(updateCosmeticsMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("server handler rejects before validating or updating the profile", async () => {
    const update = vi.fn();
    expect(
      await saveCosmeticsHandler(INPUT, { userId: "u1", premium: true }, update as never),
    ).toEqual({ ok: false, error: UNAVAILABLE });
    expect(
      await saveCosmeticsHandler(
        { playmatId: "https://evil.example/x.svg" },
        null,
        update as never,
      ),
    ).toEqual({ ok: false, error: UNAVAILABLE });
    expect(update).not.toHaveBeenCalled();
  });

  it("/cosmetics redirects to the existing home page before any auth gate", async () => {
    await expect(CosmeticsPage()).rejects.toThrow("NEXT_REDIRECT:/");
    expect(redirectMock).toHaveBeenCalledWith("/");
    expect(requirePageUserMock).not.toHaveBeenCalled();
    expect(getViewerMock).not.toHaveBeenCalled();
  });
});
