// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { watchBrowserConnectivity } from "../../lib/mp/browserConnectivity";

/** Sāk klausīties un pieraksta, kuri apstrādātāji tika izsaukti. */
function watch() {
  const heard: string[] = [];
  const stop = watchBrowserConnectivity({
    onOnline: () => heard.push("online"),
    onVisible: () => heard.push("visible")
  });
  return { heard, stop };
}

function changeVisibility(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

function showPage(persisted: boolean): void {
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
}

let stopWatching: (() => void) | undefined;

afterEach(() => {
  stopWatching?.();
  stopWatching = undefined;
  vi.restoreAllMocks();
});

describe("watchBrowserConnectivity", () => {
  it("reports the browser's `online` event", () => {
    const { heard, stop } = watch();
    stopWatching = stop;

    window.dispatchEvent(new Event("online"));

    expect(heard).toEqual(["online"]);
  });

  it("says nothing on `offline`", () => {
    const { heard, stop } = watch();
    stopWatching = stop;

    window.dispatchEvent(new Event("offline"));

    expect(heard).toEqual([]);
  });

  it("reports the page becoming visible, not the page being hidden", () => {
    const { heard, stop } = watch();
    stopWatching = stop;

    changeVisibility("hidden");
    expect(heard).toEqual([]);

    changeVisibility("visible");
    expect(heard).toEqual(["visible"]);
  });

  it("reports a page restored from the back/forward cache, not an ordinary page load", () => {
    const { heard, stop } = watch();
    stopWatching = stop;

    showPage(false);
    expect(heard).toEqual([]);

    showPage(true);
    expect(heard).toEqual(["visible"]);
  });

  it("hears nothing after it is told to stop", () => {
    const { heard, stop } = watch();

    stop();
    window.dispatchEvent(new Event("online"));
    changeVisibility("visible");
    showPage(true);

    expect(heard).toEqual([]);
  });
});
