// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DESKTOP_PANEL_QUERY,
  MOBILE_SHEET_QUERY,
  useMobileSheet,
} from "@/components/table/use-desktop-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "../../..");
const css = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const originalMatchMedia = window.matchMedia;

function Probe() {
  return <span data-testid="mobile">{String(useMobileSheet())}</span>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
  vi.restoreAllMocks();
});

describe("celular é o oposto do painel de computador (#1432)", () => {
  it("compartilha uma única condição complementar à do desktop", () => {
    expect(MOBILE_SHEET_QUERY).toBe("(max-width: 899.98px), (max-height: 500px)");
    expect(DESKTOP_PANEL_QUERY).toBe("(min-width: 900px) and (min-height: 501px)");
  });

  it("o hook de celular consulta a condição compartilhada", () => {
    const matchMedia = vi.fn((query: string) => ({
      matches: query === MOBILE_SHEET_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Object.defineProperty(window, "matchMedia", { configurable: true, value: matchMedia });
    act(() => root.render(<Probe />));
    expect(container.querySelector('[data-testid="mobile"]')?.textContent).toBe("true");
    expect(matchMedia).toHaveBeenCalledWith(MOBILE_SHEET_QUERY);
  });

  it("as regras CSS de decisão usam a condição de celular, sem depender só da largura", () => {
    for (const file of [
      "src/app/practice/match-table.module.css",
      "src/components/table/decision-dialog.module.css",
      "src/components/table/decision.module.css",
      "src/app/practice/log-toast.module.css",
    ]) {
      const source = css(file);
      expect(source, `${file}: media só de largura`).not.toMatch(
        /@media \(max-width: 899\.98px\)\s*\{/,
      );
      expect(source, `${file}: paisagem só de celular estreito`).not.toContain(
        "@media (max-width: 899.98px) and (max-height: 500px)",
      );
    }
    expect(css("src/components/table/decision.module.css")).not.toContain(
      "@media (min-width: 900px) {",
    );
    expect(css("src/components/table/decision.module.css")).toContain(
      "@media (min-width: 900px) and (min-height: 501px) {",
    );
  });
});
