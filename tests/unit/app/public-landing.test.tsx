// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCardCatalog, libraryCardCount } from "@/lib/sim/cards";
import type { AuthActionResult, GoogleAuthStartResult } from "@/lib/auth/types";
import { PublicLanding } from "@/app/landing/public-landing";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import { LoginScreen } from "@/app/login/login-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));

let root: Root | null = null;
let host: HTMLElement;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const click = (el: HTMLElement) => act(async () => el.click());

const googleUrl = "http://auth.local/authorize?provider=google";

function landing(overrides: Partial<Parameters<typeof PublicLanding>[0]> = {}) {
  const startGoogleAuthAction = vi.fn(async (): Promise<GoogleAuthStartResult> => ({
    ok: true,
    url: googleUrl,
  }));
  const navigateTo = vi.fn();
  render(
    <PublicLanding
      googleStatus="enabled"
      startGoogleAuthAction={startGoogleAuthAction}
      navigateTo={navigateTo}
      {...overrides}
    />,
  );
  return { startGoogleAuthAction, navigateTo };
}

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

const PROTECTED_ROUTE =
  /^\/(play|practice|online|decks|cards|cosmetics|tutorial|offline|dev)(\/|\?|$)/;

describe("public landing for guests (#1043)", () => {
  it("sells the trainer with real catalog facts, features, steps and legal footer", () => {
    landing();
    const page = byTestId("public-landing");
    expect(page).not.toBeNull();
    expect(host.querySelector("h1")?.textContent).toContain("Riftbound Trainer");

    const count = libraryCardCount(getCardCatalog());
    expect(page!.textContent).toContain(`${count} cards`);

    const text = page!.textContent ?? "";
    for (const feature of [
      "Online 1v1",
      "Deck builder & import",
      "Card library",
      "Practice & AI",
      "Play anywhere",
      ...(COSMETICS_ENABLED ? ["Cosmetics"] : []),
    ]) {
      expect(text, feature).toContain(feature);
    }
    if (!COSMETICS_ENABLED) {
      expect(text).not.toContain("Cosmetics");
      expect(text).not.toMatch(/playmat|card back|alternate art/i);
    }

    const steps = host.querySelectorAll('[data-testid="public-landing-step"]');
    expect(steps).toHaveLength(3);
    expect(text).toContain("Create your account");
    expect(text).toContain("Pick or build a deck");
    expect(text).toContain("Take the board");
    expect(text).toContain("not affiliated with or endorsed by Riot Games");
    expect(text).toContain("fan-made");
    expect(byTestId("public-landing-online")).not.toBeNull();
    expect(byTestId("public-landing-showcase")).not.toBeNull();
  });

  it("offers only public destinations and the login CTAs", () => {
    landing();
    const links = [...host.querySelectorAll<HTMLAnchorElement>("a[href]")];
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) {
      const href = link.getAttribute("href") ?? "";
      expect(href, link.textContent ?? "").toMatch(
        /^(\/($|login(\?mode=create)?)|#[\w-]+|https:\/\/rifthunt\.com\/)$/,
      );
      expect(href, link.textContent ?? "").not.toMatch(PROTECTED_ROUTE);
    }

    expect(byTestId("public-landing-create-cta")!.getAttribute("href")).toBe("/login?mode=create");
    expect(byTestId("public-landing-sign-in-cta")!.getAttribute("href")).toBe("/login");
    expect(byTestId("public-landing-how-it-works-cta")!.getAttribute("href")).toBe("#how-it-works");
  });

  it("shows real card art from the catalog with accessible names", () => {
    landing();
    const cards = [...host.querySelectorAll<HTMLElement>("[data-card-name]")];
    expect(cards.length).toBeGreaterThan(0);
    const catalog = getCardCatalog();
    for (const card of cards) {
      const name = card.getAttribute("data-card-name") ?? "";
      expect(
        catalog.some((entry) => entry.name === name),
        name,
      ).toBe(true);
    }
    const images = host.querySelectorAll("img");
    expect(images.length).toBeGreaterThan(0);
  });

  it("starts Google sign-in from the landing and reports an unavailable provider", async () => {
    const { startGoogleAuthAction, navigateTo } = landing();
    const google = byTestId("public-landing-google-cta") as HTMLButtonElement;
    expect(google.disabled).toBe(false);
    await click(google);
    expect(startGoogleAuthAction).toHaveBeenCalledWith({ next: "/" });
    expect(navigateTo).toHaveBeenCalledWith(googleUrl);

    act(() => root?.unmount());
    host.remove();
    root = null;
    const disabled = landing({ googleStatus: "disabled" });
    const button = byTestId("public-landing-google-cta") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(byTestId("public-landing-google-status")!.textContent).toContain(
      "Google sign-in isn't enabled yet",
    );
    await click(button);
    expect(disabled.startGoogleAuthAction).not.toHaveBeenCalled();
  });
});

describe("login create mode (#1043)", () => {
  it("opens the Create account tab when the landing links with mode=create", () => {
    const signedIn: AuthActionResult = { ok: true, status: "signed_in", next: "/" };
    render(
      <LoginScreen
        artCards={[{ name: "Incarnate", imageUrl: null }]}
        cardCount={1}
        starterDeckCount={2}
        nextPath="/"
        initialMode="create"
        signInAction={vi.fn(async () => signedIn)}
        signUpAction={vi.fn(async () => signedIn)}
        startGoogleAuthAction={vi.fn(async (): Promise<GoogleAuthStartResult> => ({
          ok: true,
          url: googleUrl,
        }))}
      />,
    );
    expect(host.querySelector("h1")?.textContent).toBe("Create account");
    expect(byTestId("login-mode-create")!.getAttribute("aria-selected")).toBe("true");
  });
});
