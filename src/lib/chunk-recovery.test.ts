import { describe, expect, it, vi } from "vitest";
import { runInThisContext } from "node:vm";
import { chunkRecoveryScript } from "./chunk-recovery";

/** Runs the inline recovery script the way the page does, with the fixture as its window. */
function runRecoveryScript(target: EventTarget) {
  const run: unknown = runInThisContext(`(function (window) {${chunkRecoveryScript}\n})`);
  if (typeof run !== "function") throw new Error("Recovery script did not compile");
  run(target);
}

function fixture(storage = new Map<string, string>()) {
  const target = new EventTarget();
  const reload = vi.fn();
  Object.assign(target, {
    location: { reload },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
  runRecoveryScript(target);
  return { target, reload, storage };
}

function fail(target: EventTarget, message = "Failed to fetch dynamically imported module: /assets/routes-old.js") {
  const event = new Event("vite:preloadError", { cancelable: true });
  Object.assign(event, { payload: new TypeError(message) });
  target.dispatchEvent(event);
  return event;
}

describe("chunk recovery", () => {
  it("reloads once for a failed route module and prevents the failed preload", () => {
    const { target, reload } = fixture();
    expect(fail(target).defaultPrevented).toBe(true);
    fail(target);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("does not loop when the next page load also fails", () => {
    const first = fixture();
    fail(first.target);
    const second = fixture(first.storage);
    expect(fail(second.target).defaultPrevented).toBe(false);
    expect(second.reload).not.toHaveBeenCalled();
  });
  it("leaves non-module errors alone", () => {
    const { target, reload } = fixture();
    fail(target, "Account service is unavailable");
    expect(reload).not.toHaveBeenCalled();
  });
  it("ships a standalone early installer without imported dependencies", () => {
    const target = new EventTarget();
    const reload = vi.fn();
    Object.assign(target, { location: { reload }, sessionStorage: { getItem: () => null, setItem: vi.fn() } });
    runRecoveryScript(target);
    const event = new Event("unhandledrejection", { cancelable: true });
    Object.assign(event, { reason: new TypeError("Importing a module script failed") });
    target.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});