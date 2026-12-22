// @vitest-environment jsdom
/**
 * #1266: online, a server `state` arriving between selecting a card (or a move)
 * and confirming must not drop the selection while the same action is still
 * legal in the new state; it must clear once the action is no longer legal.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { MatchProvider } from "@/lib/sim/client/react";
import { PlayTable } from "@/components/table/PlayTable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

class FakeConnection implements OnlineConnection {
  status: ConnectionStatus = "connected";
  readonly sent: ClientMessage[] = [];
  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.sent.push(message);
    return true;
  }
  close(): void {
    this.status = "closed";
  }
  dispose(): void {
    this.status = "closed";
  }
}

const ROOM = "ROOM1266";

function incinerateSession(): MatchSession {
  const scenario = SCENARIOS.incinerate;
  return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
}

function mount() {
  const session = incinerateSession();
  const connection = new FakeConnection();
  const controller = createRemoteMatchController({
    connection,
    roomCode: ROOM,
    seat: "p1",
    initial: session.snapshotFor("p1"),
  });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <PlayTable seat="p1" />
      </MatchProvider>,
    ),
  );
  const pushServerState = () => {
    const next = session.snapshotFor("p1");
    const message: Extract<ServerMessage, { type: "state" }> = {
      type: "state",
      v: PROTOCOL_VERSION,
      matchId: next.matchId,
      seq: next.seq,
      view: next.view,
      legal: next.legal,
      defsAdded: {},
      entry: next.log.at(-1)!,
      clocks: next.clocks,
      presence: next.presence,
      rematch: next.rematch,
    };
    act(() => controller.applyServerMessage(message));
  };
  return { session, connection, pushServerState };
}

function button(match: string | RegExp): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? "";
    const text = el.textContent ?? "";
    return typeof match === "string"
      ? label.startsWith(match) || text === match
      : match.test(label);
  });
  expect(found, String(match)).toBeDefined();
  return found!;
}

function queryButton(match: string | RegExp): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? "";
    const text = el.textContent ?? "";
    return typeof match === "string"
      ? label.startsWith(match) || text === match
      : match.test(label);
  });
}

describe("online selection across a delayed server state (#1266)", () => {
  it("keeps a card selected while the same play stays legal and confirms it after the state", () => {
    const { session, connection, pushServerState } = mount();
    const incinerate = button(/^Select Incinerate/);
    expect(incinerate.getAttribute("aria-label")).toContain("playable");
    act(() => incinerate.click());
    expect(button(/^Select Incinerate/).getAttribute("aria-pressed")).toBe("true");
    expect(queryButton("Confirm play")).toBeDefined();

    // A state from an earlier play arrives before the viewer confirms Incinerate:
    // Incinerate is still in hand and still playable (4 of 6 runes remain).
    const applied = session.apply("p1", {
      intentId: "play-poro",
      expectedSeq: session.state.seq,
      intent: {
        type: "playCard",
        seat: "p1",
        cardId: "c113",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c118", ability: "exhaust" },
          { runeId: "c119", ability: "exhaust" },
        ],
      },
    });
    expect(applied.ok).toBe(true);
    pushServerState();
    expect(button(/^Select Incinerate/).getAttribute("aria-pressed")).toBe("true");
    const confirm = queryButton("Confirm play");
    expect(confirm).toBeDefined();
    expect(confirm!.disabled).toBe(false);
    act(() => confirm!.click());
    const sent = connection.sent.at(-1);
    expect(sent?.type).toBe("intent");
    if (sent?.type !== "intent") throw new Error("no intent sent");
    expect(sent.intent).toMatchObject({ type: "playCard", cardId: "c120" });
  });

  it("keeps a move selection while the same move stays legal across a server state", () => {
    const { session, pushServerState } = mount();
    act(() => button(/^Move Pouty Poro/).click());
    expect(queryButton(/^Move here:/)).toBeDefined();
    const applied = session.apply("p1", {
      intentId: "play-poro-move",
      expectedSeq: session.state.seq,
      intent: {
        type: "playCard",
        seat: "p1",
        cardId: "c113",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c118", ability: "exhaust" },
          { runeId: "c119", ability: "exhaust" },
        ],
      },
    });
    expect(applied.ok).toBe(true);
    pushServerState();
    expect(button(/^Move Pouty Poro/).getAttribute("aria-pressed")).toBe("true");
    expect(queryButton(/^Move here:/)).toBeDefined();
  });

  it("clears the selection when the server state makes the play illegal", () => {
    const { session, pushServerState } = mount();
    act(() => button(/^Select Incinerate/).click());
    expect(button(/^Select Incinerate/).getAttribute("aria-pressed")).toBe("true");

    const applied = session.apply("p1", {
      intentId: "end-turn",
      expectedSeq: session.state.seq,
      intent: { type: "endTurn", seat: "p1" },
    });
    expect(applied.ok).toBe(true);
    pushServerState();
    expect(button(/^Select Incinerate/).getAttribute("aria-pressed")).toBe("false");
    expect(queryButton("Confirm play")).toBeUndefined();
    expect(queryButton(/^Play here:/)).toBeUndefined();
    expect(container.querySelector('[data-testid="play-action"]')).toBeNull();
  });
});
