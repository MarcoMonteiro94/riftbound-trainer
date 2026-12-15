// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import GlobalError from "@/app/global-error";
import NotFound from "@/app/not-found";
import { LibrarySkeleton } from "@/app/cards/library-skeleton";
import { ErrorScreen } from "@/components/states/ErrorScreen";
import { DeckNotFoundScreen, NotFoundScreen } from "@/components/states/NotFoundScreen";
import {
  DeckEditorSkeleton,
  DecksPageSkeleton,
  PracticeSkeleton,
  RootLoading,
} from "@/components/states/Skeletons";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(ui: ReactElement) {
  act(() => root.render(ui));
  return host;
}

const remount = () => {
  act(() => root.unmount());
  root = createRoot(host);
};

const link = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
    (candidate) => candidate.textContent?.trim() === name,
  );

describe("404 screen", () => {
  it("shows Page not found inside the shell links and focuses the heading", () => {
    const container = render(<NotFoundScreen />);
    const heading = container.querySelector("h1")!;
    expect(heading.textContent).toBe("Page not found");
    expect(document.activeElement).toBe(heading);
    expect(container.querySelector('[data-testid="not-found"]')).not.toBeNull();
    expect(link(container, "Play")?.getAttribute("href")).toBe("/play");
    expect(link(container, "Cards")?.getAttribute("href")).toBe("/cards");
    expect(link(container, "Decks")?.getAttribute("href")).toBe("/decks");
    expect(container.textContent).not.toContain("This page could not be found");
  });

  it("renders the app not-found route through the same screen", () => {
    const container = render(<NotFound />);
    expect(container.querySelector("h1")?.textContent).toBe("Page not found");
    expect(container.querySelector('[data-testid="not-found"]')).not.toBeNull();
  });

  it("gives an unknown deck its own Deck not found screen", () => {
    const container = render(<DeckNotFoundScreen />);
    expect(container.querySelector("h1")?.textContent).toBe("Deck not found");
    expect(container.querySelector('[data-testid="deck-not-found"]')).not.toBeNull();
    expect(link(container, "Decks")?.getAttribute("href")).toBe("/decks");
    expect(link(container, "Play")?.getAttribute("href")).toBe("/play");
  });
});

describe("error boundary screen", () => {
  it("offers Try again (reset) plus Home and Play without exposing the error text", () => {
    const reset = vi.fn();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const container = render(<ErrorPage error={new Error("secret stack detail")} reset={reset} />);
    expect(container.querySelector("h1")?.textContent).toBe("Something went wrong");
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(container.querySelector('[data-testid="error-boundary"]')).not.toBeNull();
    expect(container.textContent).not.toContain("secret stack detail");
    expect(link(container, "Home")?.getAttribute("href")).toBe("/");
    expect(link(container, "Play")?.getAttribute("href")).toBe("/play");
    const retry = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Try again",
    )!;
    act(() => retry.click());
    expect(reset).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("renders the standalone ErrorScreen with the same actions", () => {
    const reset = vi.fn();
    const container = render(<ErrorScreen reset={reset} />);
    expect(container.querySelector("h1")?.textContent).toBe("Something went wrong");
    expect(link(container, "Home")).toBeDefined();
    expect(link(container, "Play")).toBeDefined();
  });

  it("global-error covers a root layout failure with its own document", () => {
    const reset = vi.fn();
    const markup = renderToStaticMarkup(<GlobalError error={new Error("boom")} reset={reset} />);
    expect(markup).toContain('<html lang="en">');
    expect(markup).toContain("<body>");
    expect(markup).toContain('data-testid="global-error"');
    expect(markup).toContain("Something went wrong");
    expect(markup).toContain("Try again");
    expect(markup).toContain('href="/"');
    expect(markup).toContain('href="/play"');
    expect(markup).not.toContain("This page could not be found");
  });
});

describe("loading skeletons", () => {
  it.each([
    ["cards", <LibrarySkeleton key="cards" />, "cards-loading", "Loading cards…"],
    ["decks", <DecksPageSkeleton key="decks" />, "decks-loading", "Loading decks…"],
    ["deck editor", <DeckEditorSkeleton key="editor" />, "deck-editor-loading", "Loading deck…"],
    ["practice", <PracticeSkeleton key="practice" />, "practice-loading", "Setting up the table…"],
    ["root", <RootLoading key="root" />, "root-loading", "Loading…"],
  ])(
    "the %s skeleton is busy, announces itself and draws placeholders",
    (_name, ui, testId, status) => {
      const container = render(ui);
      const main = container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
      expect(main).not.toBeNull();
      expect(main.getAttribute("aria-busy")).toBe("true");
      const statusNode = main.querySelector('[role="status"]');
      expect(statusNode?.textContent).toBe(status);
      expect(main.querySelectorAll("span, li, div").length).toBeGreaterThan(2);
    },
  );

  it("cards and deck editor skeletons reserve tile rows with art placeholders", () => {
    const cards = render(<LibrarySkeleton />);
    expect(cards.querySelector("h1")?.textContent).toBe("Card library");
    expect(cards.querySelectorAll('[data-testid="cards-loading"] li')).toHaveLength(12);

    remount();
    const editor = render(<DeckEditorSkeleton />);
    expect(editor.querySelectorAll("li")).toHaveLength(8);
    expect(editor.querySelectorAll("li > span:first-child").length).toBe(8);
  });

  it("deck list and practice skeletons reserve the real screen areas", () => {
    const decks = render(<DecksPageSkeleton />);
    expect(decks.querySelector("h1")?.textContent).toBe("Decks");
    expect(decks.querySelectorAll("li")).toHaveLength(4);

    remount();
    const practice = render(<PracticeSkeleton />);
    expect(practice.querySelectorAll("main span, main div").length).toBeGreaterThan(8);
  });
});
