// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import type { Seat } from "@/lib/sim/engine";
import type { MatchClocks, RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { ChainPanel } from "@/components/table/ChainPanel";
import { PriorityNotice } from "@/app/online/slots/priority-notice";
import { OnlineResponseProvider, ResponseReopenSlot } from "@/app/online/slots/response-modal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EMPTY_CLOCKS: MatchClocks = { actionDeadlineAt: {}, disconnectDeadlineAt: {} };

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "playing",
  seed: 31,
  seats: {
    p1: { seat: "p1", name: "Ana", connected: true, ready: true },
    p2: { seat: "p2", name: "Bia", connected: true, ready: true },
  },
  matchId: "match-x",
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
};

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];

function render(node: ReactNode) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(node));
  return el;
}

afterEach(() => {
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
});

/** p1's Discipline + Hall trigger on the Chain; p2 holds Priority with Defy legal. */
function p2ResponseController(options: { extraFlash?: boolean } = {}): MatchController {
  const base = createScenarioController("hall-discipline-defy");
  const decision = base.getState().pendingDecision!;
  base.dispatch({
    type: "decide",
    seat: decision.seat,
    decisionId: decision.id,
    answer: true,
  });
  base.dispatch({ type: "passPriority", seat: "p1" });
  if (options.extraFlash !== true) return base;
  const state = base.getState();
  const extraCardId = state.players.p2.hand.find((id) => id !== "c87")!;
  const extraDefId = state.cards[extraCardId]!.defId;
  const defs = {
    ...base.defs,
    [extraDefId]: {
      ...base.defs[extraDefId]!,
      name: "Flash",
      type: "spell" as const,
      domains: ["chaos" as const],
      energyCost: 2,
      powerCost: [],
      keywords: [{ id: "reaction" as const }],
    },
  };
  return {
    ...base,
    defs,
    legalIntents: (seat: Seat) =>
      seat === "p2"
        ? [...base.legalIntents(seat), { type: "playCard", seat: "p2", cardId: extraCardId }]
        : base.legalIntents(seat),
  };
}

function renderResponse(
  controller: MatchController,
  options: {
    readonly connection?: ConnectionStatus;
    readonly clocks?: MatchClocks;
    readonly pendingIntent?: boolean;
    readonly extra?: ReactNode;
  } = {},
) {
  const connection = options.connection ?? "connected";
  const clocks = options.clocks ?? EMPTY_CLOCKS;
  return render(
    <MatchProvider controller={controller}>
      <OnlineResponseProvider
        seat="p2"
        opponentName="Bia"
        connection={connection}
        clocks={clocks}
        pendingIntent={options.pendingIntent ?? false}
      >
        <div data-testid="match-table">
          <ChainPanel seat="p2" defs={controller.defs} />
          <ResponseReopenSlot connection={connection} />
          {options.extra}
        </div>
      </OnlineResponseProvider>
    </MatchProvider>,
  );
}

const dialog = () => document.body.querySelector<HTMLElement>('[data-testid="response-dialog"]');
const layer = () => document.body.querySelector<HTMLElement>('[data-testid="response-layer"]');
const byTestId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.body.querySelector<T>(`[data-testid="${id}"]`);
const responseOptions = () => [
  ...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="response-option"]'),
];
const keydown = (key: string, target: EventTarget = document, shiftKey = false) =>
  act(() =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, shiftKey }),
    ),
  );

describe("Online response dialog (Option A #992)", () => {
  it("opens centered with opponent card, legal responses, explicit primary and neutral Pass; focuses the response", () => {
    const controller = p2ResponseController();
    renderResponse(controller);
    const modal = dialog();
    expect(modal).not.toBeNull();
    expect(modal?.getAttribute("role")).toBe("dialog");
    expect(modal?.getAttribute("aria-modal")).toBe("true");
    const title = document.getElementById(modal!.getAttribute("aria-labelledby")!);
    const desc = document.getElementById(modal!.getAttribute("aria-describedby")!);
    expect(title?.textContent).toBe("Abandoned Hall");
    expect(desc?.textContent?.length ?? 0).toBeGreaterThan(0);
    expect(modal?.textContent).toContain("Respond to Bia's triggered ability");
    expect(modal?.textContent).toContain("Bia has the Chain");
    expect(modal?.textContent).toContain("You can respond with");
    expect(modal?.textContent).toContain("Defy");
    expect(modal?.textContent).toContain("Reaction");
    expect(modal?.textContent).toContain("1 Energy + Calm Power");
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Defy");
    expect(byTestId("response-primary")?.tagName).toBe("BUTTON");
    expect(byTestId("response-pass")?.textContent).toBe("Pass — let Abandoned Hall resolve");
    expect(byTestId("response-pass-hint")?.textContent).toBe(
      "Abandoned Hall resolves without a response.",
    );
    expect(byTestId("response-timer")?.textContent).toContain("No timer");

    const selected = responseOptions().find(
      (option) => option.getAttribute("aria-pressed") === "true",
    );
    expect(selected?.textContent).toContain("Defy");
    expect(document.activeElement).toBe(selected);
    expect(document.activeElement).not.toBe(byTestId("response-pass"));

    // The old Chain action becomes a neutral "Respond…" that only reopens the modal.
    const chainAction = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="chain-action"]',
    );
    expect(chainAction?.textContent).toBe("Respond…");
    expect(chainAction?.getAttribute("data-respond")).toBe("true");

    // Background is inert/aria-hidden while the modal is open.
    expect(byTestId("match-table")?.hasAttribute("inert")).toBe(true);
    expect(byTestId("match-table")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps Tab inside the dialog and clicking the scrim changes nothing", () => {
    const controller = p2ResponseController();
    renderResponse(controller);
    const seq = controller.getState().seq;
    const focusables = [
      ...dialog()!.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ];
    expect(focusables.length).toBeGreaterThan(2);
    const last = focusables[focusables.length - 1]!;
    last.focus();
    keydown("Tab");
    expect(document.activeElement).toBe(focusables[0]);
    keydown("Tab", document, true);
    expect(document.activeElement).toBe(last);

    act(() => layer()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    act(() => layer()!.click());
    expect(dialog()).not.toBeNull();
    expect(controller.getState().seq).toBe(seq);
  });

  it("Escape minimizes (never passes), focuses the pill, and the pill / Chain Respond… reopen focusing the selection", () => {
    const controller = p2ResponseController();
    renderResponse(controller);
    const seq = controller.getState().seq;
    keydown("Escape");
    expect(dialog()).toBeNull();
    expect(controller.getState().seq).toBe(seq);
    expect(byTestId("match-table")?.hasAttribute("inert")).toBe(false);
    expect(byTestId("match-table")?.hasAttribute("aria-hidden")).toBe(false);
    const pill = byTestId<HTMLButtonElement>("response-pill");
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain("Respond to Abandoned Hall");
    expect(document.activeElement).toBe(pill);
    expect(byTestId("response-reopen-bar")?.textContent).toContain("Your Priority · Chain 2");
    expect(document.body.querySelector('[data-testid="response-pass"]')).toBeNull();

    // Pill reopens and focuses the selected legal response.
    act(() => pill!.click());
    expect(dialog()).not.toBeNull();
    expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement?.textContent).toContain("Defy");

    // Minimize again, then use the neutral Chain "Respond…" button.
    keydown("Escape");
    expect(dialog()).toBeNull();
    const chainAction = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="chain-action"]',
    )!;
    act(() => chainAction.click());
    expect(dialog()).not.toBeNull();
    expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true");
  });

  it("selecting another legal response updates the primary, and Respond with Defy dispatches the engine intent", () => {
    const controller = p2ResponseController({ extraFlash: true });
    renderResponse(controller);
    const flash = responseOptions().find((option) => option.textContent?.includes("Flash"))!;
    act(() => flash.click());
    expect(flash.getAttribute("aria-pressed")).toBe("true");
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Flash");

    const defy = responseOptions().find((option) => option.textContent?.includes("Defy"))!;
    act(() => defy.click());
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Defy");
    const before = controller.getState().seq;
    act(() => byTestId<HTMLButtonElement>("response-primary")!.click());
    expect(controller.getState().seq).toBeGreaterThan(before);
    const state = controller.getState();
    expect(
      state.chain.items.some(
        (item) =>
          item.controller === "p2" &&
          item.sourceId !== undefined &&
          controller.defs[state.cards[item.sourceId]!.defId]?.name === "Defy",
      ),
    ).toBe(true);
    expect(state.pendingDecision).not.toBeNull();
    expect(dialog()).toBeNull();
  });

  it("Pass dispatches passPriority and closes the window", () => {
    const controller = p2ResponseController();
    renderResponse(controller);
    const before = controller.getState().seq;
    act(() => byTestId<HTMLButtonElement>("response-pass")!.click());
    expect(controller.getState().seq).toBeGreaterThan(before);
    expect(dialog()).toBeNull();
    expect(byTestId("response-pill")).toBeNull();
  });

  it("zoom opens the large card dialog without passing; Escape closes only the zoom and keeps selection", () => {
    const controller = p2ResponseController({ extraFlash: true });
    renderResponse(controller);
    const flash = responseOptions().find((option) => option.textContent?.includes("Flash"))!;
    act(() => flash.click());
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Flash");
    const seq = controller.getState().seq;

    // Opponent card zoom: keyboard-style activation (detail 0, no pointer).
    const topCard = byTestId<HTMLButtonElement>("response-top-card")!;
    expect(topCard.getAttribute("aria-label")).toBe("Zoom Abandoned Hall");
    act(() => topCard.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    let preview = document.body.querySelector<HTMLElement>('[aria-label*="large preview"]');
    expect(preview?.getAttribute("aria-label")).toBe("Abandoned Hall, large preview");
    expect(preview?.textContent).toContain("Abandoned");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close preview");
    expect(dialog()).not.toBeNull();
    // Escape only closes the zoom; the modal and selection stay, nothing is dispatched.
    keydown("Escape", document.activeElement ?? document);
    expect(document.body.querySelector('[aria-label*="large preview"]')).toBeNull();
    expect(dialog()).not.toBeNull();
    expect(flash.getAttribute("aria-pressed")).toBe("true");
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Flash");
    expect(document.activeElement).toBe(topCard);
    expect(controller.getState().seq).toBe(seq);

    // Response card zoom keeps the current (Flash) selection untouched.
    const defyZoom = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="response-option-zoom"][data-card-name="Defy"]',
    )!;
    expect(defyZoom.getAttribute("aria-label")).toBe("Zoom Defy");
    act(() => defyZoom.click());
    preview = document.body.querySelector<HTMLElement>('[aria-label*="large preview"]');
    expect(preview?.getAttribute("aria-label")).toBe("Defy, large preview");
    expect(preview?.textContent).toContain("Counter");
    act(() => preview!.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')!.click());
    expect(dialog()).not.toBeNull();
    expect(flash.getAttribute("aria-pressed")).toBe("true");
    expect(byTestId("response-primary")?.textContent).toContain("Respond with Flash");
    expect(document.activeElement).toBe(defyZoom);
    expect(controller.getState().seq).toBe(seq);
  });

  it("reconnect pauses the timer and disables Respond/Pass while keeping View board available", () => {
    const controller = p2ResponseController();
    renderResponse(controller, {
      connection: "reconnecting",
      clocks: { actionDeadlineAt: { p2: Date.now() + 18_000 }, disconnectDeadlineAt: {} },
    });
    expect(byTestId("response-reconnect")?.textContent).toContain("Reconnecting…");
    expect(byTestId("response-primary")?.hasAttribute("disabled")).toBe(true);
    expect(byTestId("response-pass")?.hasAttribute("disabled")).toBe(true);
    expect(byTestId("response-timer")?.textContent).toBe("Paused");
    expect(byTestId("response-timer")?.getAttribute("aria-label")).toBe("Timer paused");
    expect(byTestId("response-minimize")?.hasAttribute("disabled")).toBe(false);
    const before = controller.getState().seq;
    act(() => byTestId<HTMLButtonElement>("response-minimize")!.click());
    expect(dialog()).toBeNull();
    expect(controller.getState().seq).toBe(before);
  });

  it("keeps a minimized window minimized across reconnect/re-render (no auto reopen) and reopens on the pill", () => {
    const controller = p2ResponseController();
    renderResponse(controller, { connection: "connected" });
    act(() => byTestId<HTMLButtonElement>("response-minimize")!.click());
    expect(dialog()).toBeNull();
    expect(byTestId("response-pill")).not.toBeNull();
    const root = mounted[mounted.length - 1]!.root;
    const rerender = (connection: ConnectionStatus) =>
      act(() =>
        root.render(
          <MatchProvider controller={controller}>
            <OnlineResponseProvider
              seat="p2"
              opponentName="Bia"
              connection={connection}
              clocks={EMPTY_CLOCKS}
              pendingIntent={false}
            >
              <div data-testid="match-table">
                <ChainPanel seat="p2" defs={controller.defs} />
                <ResponseReopenSlot connection={connection} />
              </div>
            </OnlineResponseProvider>
          </MatchProvider>,
        ),
      );
    rerender("reconnecting");
    expect(dialog()).toBeNull();
    expect(byTestId("response-pill")).not.toBeNull();
    rerender("connected");
    expect(dialog()).toBeNull();
    act(() => byTestId<HTMLButtonElement>("response-pill")!.click());
    expect(dialog()).not.toBeNull();
    expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the server deadline countdown when clocks exist, and excludes finished matches", () => {
    const controller = p2ResponseController();
    renderResponse(controller, {
      clocks: { actionDeadlineAt: { p2: Date.now() + 65_000 }, disconnectDeadlineAt: {} },
    });
    expect(byTestId("response-timer")?.textContent).toMatch(/^\d+:\d{2}$/);
    expect(byTestId("response-timer")?.getAttribute("aria-label")).toMatch(/^Time left \d+:\d{2}$/);
    act(() => {
      controller.dispatch({ type: "concede", seat: "p1" });
    });
    expect(dialog()).toBeNull();
    expect(byTestId("response-pill")).toBeNull();
  });

  it("PriorityNotice gives the response hint and suppresses its live region while the modal is open", () => {
    const controller = p2ResponseController();
    renderResponse(controller, { extra: <PriorityNotice room={ROOM} seat="p2" /> });
    const notice = byTestId("online-priority-notice");
    expect(notice?.getAttribute("data-response")).toBe("true");
    expect(byTestId("online-priority-hint")?.textContent).toBe(
      "Respond to Abandoned Hall or Pass.",
    );
    expect(notice?.getAttribute("aria-live")).toBe("off");
    act(() => byTestId<HTMLButtonElement>("response-minimize")!.click());
    expect(notice?.getAttribute("aria-live")).toBe("polite");
    expect(byTestId("online-priority-hint")?.textContent).toBe(
      "Respond to Abandoned Hall or Pass.",
    );
  });
});
