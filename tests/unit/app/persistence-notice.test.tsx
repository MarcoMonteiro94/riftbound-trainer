// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { PersistenceNotice } = await import("@/app/decks/persistence-notice");

describe("PersistenceNotice Retry (#700)", () => {
  it("shows Retrying… (disabled, aria-busy) while refreshing, then Still unavailable", async () => {
    let finish!: () => void;
    refresh.mockImplementation(() => {
      // router.refresh() devolve nada; a transição fica pendente via promise async.
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<PersistenceNotice />));
    const button = () => host.querySelector("button")!;
    expect(button().textContent).toBe("Retry");
    expect(button().disabled).toBe(false);

    const gate = new Promise<void>((r) => (finish = r));
    refresh.mockImplementationOnce(() => gate);
    await act(async () => {
      button().click();
    });
    // startTransition aceita callback assíncrono: pendente até a promise resolver.
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(button().textContent).toBe("Retrying…");
    expect(button().disabled).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(host.textContent).not.toContain("Still unavailable");

    await act(async () => finish());
    expect(button().textContent).toBe("Retry");
    expect(button().disabled).toBe(false);
    expect(host.textContent).toContain("Still unavailable");
    root.unmount();
  });
});
