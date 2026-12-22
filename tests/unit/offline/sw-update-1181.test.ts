import { describe, expect, it, vi } from "vitest";
import { createSwUpdate } from "@/lib/offline/sw-update";

function worker(state: ServiceWorkerState, post: (message: unknown) => void = vi.fn()) {
  const fake = {
    state,
    postMessage: vi.fn(post),
    setState(next: ServiceWorkerState) {
      fake.state = next;
    },
  };
  return fake;
}

function setup(hasController = true) {
  let controller = hasController;
  const reload = vi.fn();
  const changes: boolean[] = [];
  const update = createSwUpdate({
    hasController: () => controller,
    reload,
    onChange: (available) => changes.push(available),
  });
  return {
    update,
    reload,
    changes,
    lastChange: () => changes.at(-1),
    setController(value: boolean) {
      controller = value;
    },
  };
}

describe("service worker update lifecycle (#1181)", () => {
  it("ignores a waiting worker when the page has no controller yet", () => {
    const { update, changes } = setup(false);
    update.markWaiting(worker("installed"));
    expect(changes).toEqual([]);
  });

  it("does not reload on the first controllerchange (initial claim)", () => {
    const { update, reload, changes } = setup();
    update.markWaiting(null);
    update.handleControllerChange();
    expect(reload).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });

  it("reloads and clears the banner when another tab activates the waiting update", () => {
    const { update, reload, changes } = setup();
    const waiting = worker("installed");
    update.markWaiting(waiting);
    expect(changes).toEqual([true]);
    waiting.setState("activated");
    update.handleControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)).toBe(false);
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  it("posts SKIP_WAITING on Reload and reloads on the following controllerchange", () => {
    const { update, reload, changes } = setup();
    const waiting = worker("installed");
    update.markWaiting(waiting);
    update.applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(reload).not.toHaveBeenCalled();
    waiting.setState("activated");
    update.handleControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)).toBe(false);
  });

  it("reloads instead of posting to an already active worker", () => {
    const { update, reload, changes } = setup();
    const waiting = worker("installed");
    update.markWaiting(waiting);
    waiting.setState("activated");
    update.applyUpdate();
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)).toBe(false);
  });

  it("dismisses the banner when the waiting worker is already redundant", () => {
    const { update, reload, changes } = setup();
    const waiting = worker("installed");
    update.markWaiting(waiting);
    waiting.setState("redundant");
    update.applyUpdate();
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(changes.at(-1)).toBe(false);
  });

  it("dismisses a stale banner when Reload is clicked without a waiting worker", () => {
    const { update, reload, changes } = setup();
    update.applyUpdate();
    expect(reload).not.toHaveBeenCalled();
    expect(changes).toEqual([false]);
  });

  it("reloads if posting SKIP_WAITING throws", () => {
    const { update, reload, changes } = setup();
    const waiting = worker("installed", () => {
      throw new Error("worker gone");
    });
    update.markWaiting(waiting);
    update.applyUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)).toBe(false);
  });
});
