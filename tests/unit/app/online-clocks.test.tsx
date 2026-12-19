// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchClocks } from "@/lib/sim/online";
import type { Seat } from "@/lib/sim/engine";
import { PlayerNamesProvider, useSeatPlate } from "@/components/table/player-names";
import { formatClock, useOnlineSeatPlates } from "@/app/online/slots/online-plates";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = Date.UTC(2026, 11, 19, 12, 0, 0);
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function SeatClock({ seat }: { readonly seat: Seat }) {
  const plate = useSeatPlate(seat);
  return (
    <span data-testid={`seat-${seat}`}>
      {plate?.name}:{plate?.clock ?? "none"}
    </span>
  );
}

function ClocksProbe({
  clocks,
  seat = "p1",
  opponentSeat = "p2",
}: {
  readonly clocks: MatchClocks;
  readonly seat?: Seat;
  readonly opponentSeat?: Seat;
}) {
  const plates = useOnlineSeatPlates({ seat, opponentSeat, opponentName: "Bia", clocks });
  return (
    <PlayerNamesProvider plates={plates}>
      <SeatClock seat={seat} />
      <SeatClock seat={opponentSeat} />
    </PlayerNamesProvider>
  );
}

describe("formatClock", () => {
  it("formats the remaining time rounded up and clamps expired deadlines to 0:00", () => {
    expect(formatClock(undefined, BASE)).toBeUndefined();
    expect(formatClock(BASE + 125_000, BASE)).toBe("2:05");
    expect(formatClock(BASE + 119_999, BASE)).toBe("2:00");
    expect(formatClock(BASE + 65_000, BASE)).toBe("1:05");
    expect(formatClock(BASE + 1, BASE)).toBe("0:01");
    expect(formatClock(BASE - 5_000, BASE)).toBe("0:00");
  });
});

describe("useOnlineSeatPlates with PlayerNamesProvider", () => {
  it("shows the action and disconnect deadlines per seat and ticks every second", () => {
    const clocks: MatchClocks = {
      actionDeadlineAt: { p1: BASE + 119_999 },
      disconnectDeadlineAt: { p2: BASE + 65_000 },
    };
    act(() => root.render(<ClocksProbe clocks={clocks} />));
    expect(container.querySelector('[data-testid="seat-p1"]')?.textContent).toBe("You:2:00");
    expect(container.querySelector('[data-testid="seat-p2"]')?.textContent).toBe("Bia:1:05");

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(container.querySelector('[data-testid="seat-p1"]')?.textContent).toBe("You:1:59");
    expect(container.querySelector('[data-testid="seat-p2"]')?.textContent).toBe("Bia:1:04");
  });

  it("hides the clock for a seat without a deadline and uses the opponent seat's name", () => {
    const clocks: MatchClocks = {
      actionDeadlineAt: { p2: BASE + 30_000 },
      disconnectDeadlineAt: {},
    };
    act(() => root.render(<ClocksProbe clocks={clocks} seat="p2" opponentSeat="p1" />));
    expect(container.querySelector('[data-testid="seat-p2"]')?.textContent).toBe("You:0:30");
    expect(container.querySelector('[data-testid="seat-p1"]')?.textContent).toBe("Bia:none");
  });
});
