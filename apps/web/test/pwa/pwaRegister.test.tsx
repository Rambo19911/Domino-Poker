// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PwaRegister } from "../../components/PwaRegister";
import { reloadGate } from "../../lib/pwa/reloadGate";
import { versionReload } from "../../lib/pwa/versionReload";

/** A new service worker takes over an open page: what the page does about it. */

const answers = vi.hoisted(() => ({ fetchUpdateStatus: vi.fn() }));
vi.mock("../../lib/update/updateApi", () => answers);

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

/** The page with `PwaRegister` on it, already run by a worker or not. */
async function mount(controlled = true) {
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
  const serverIs = vi.spyOn(versionReload, "serverIs").mockImplementation(() => undefined);
  const worker = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    register: vi.fn(async () => ({ update: async () => undefined }))
  });
  vi.stubGlobal("navigator", { serviceWorker: worker });
  render(<PwaRegister />);
  const newWorker = async () => {
    worker.dispatchEvent(new Event("controllerchange"));
    await settle();
  };
  return { reload, serverIs, newWorker };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  answers.fetchUpdateStatus.mockResolvedValue({ kind: "absent" });
});
afterEach(() => {
  cleanup();
  reloadGate.whenOpen(null);
  reloadGate.setPlace("unknown");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a new service worker", () => {
  it("goes by the version the server says, the same way as an update the server tells of", async () => {
    answers.fetchUpdateStatus.mockResolvedValue({ kind: "status", status: { version: "8.9", notice: null } });
    reloadGate.setPlace("free");
    const page = await mount();
    await page.newWorker();
    expect(page.serverIs).toHaveBeenCalledWith("8.9");
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("without the server's word reloads the page, but only when the player is back in the lobby", async () => {
    reloadGate.setPlace("busy");
    const page = await mount();
    await page.newWorker();
    expect(page.reload).not.toHaveBeenCalled();
    reloadGate.setPlace("free");
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a public page the button instead of reloading it", async () => {
    const page = await mount();
    await page.newWorker();
    const button = await screen.findByRole("button", undefined, { timeout: 5_000 });
    expect(page.reload).not.toHaveBeenCalled();
    act(() => button.click());
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("leaves a page alone that had no worker before", async () => {
    reloadGate.setPlace("free");
    const page = await mount(false);
    await page.newWorker();
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.serverIs).not.toHaveBeenCalled();
  });
});
