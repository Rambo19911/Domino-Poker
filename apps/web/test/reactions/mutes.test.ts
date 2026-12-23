// @vitest-environment happy-dom
import type { PublicKey } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Player } from "../../lib/profile/player";

const account = (key: string): Player => ({ kind: "account", key: key as PublicKey, name: "Janis", avatarSrc: null, loadout: undefined });
const guest = (name: string): Player => ({ kind: "guest", name, avatarSrc: null, loadout: undefined });
const bot: Player = { kind: "bot", name: "AI 4", avatarSrc: null, loadout: undefined };

/** The page as it opens: it knows only what the browser kept. */
const opened = async () => {
  vi.resetModules();
  return import("../../lib/reactions/mutes");
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("a muted player", () => {
  it("with an account stays muted in every room, and on the next visit", async () => {
    const { mutes } = await opened();
    mutes.set(account("a1"), "room-1", true);
    expect(mutes.has(account("a1"), "room-1")).toBe(true);
    expect(mutes.has(account("b2"), "room-1")).toBe(false);
    const { mutes: later } = await opened();
    expect(later.has(account("a1"), "room-9")).toBe(true);
    later.set(account("a1"), "room-9", false);
    expect(later.has(account("a1"), "room-9")).toBe(false);
  });

  it("without one is muted until the room ends, also after the page is loaded again", async () => {
    const { mutes } = await opened();
    mutes.set(guest("#00012"), "room-1", true);
    const { mutes: reloaded } = await opened();
    expect(reloaded.has(guest("#00012"), "room-1")).toBe(true);
    expect(reloaded.has(guest("#00012"), "room-2")).toBe(false);
    reloaded.set(guest("#00077"), "room-2", true);
    expect(reloaded.has(guest("#00012"), "room-1"), "the room before is over").toBe(false);
  });

  it("is never a bot", async () => {
    const { mutes } = await opened();
    mutes.set(bot, "room-1", true);
    expect(mutes.has(bot, "room-1")).toBe(false);
  });

  it("is told to who draws the table, from another tab as well", async () => {
    const { mutes } = await opened();
    const listener = vi.fn();
    const stop = mutes.subscribe(listener);
    const before = mutes.get();
    mutes.set(account("a1"), "room-1", true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(mutes.get()).not.toBe(before);
    localStorage.setItem("domino-poker-muted-players", JSON.stringify(["c3"]));
    window.dispatchEvent(new StorageEvent("storage", { key: "domino-poker-muted-players" }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect([mutes.has(account("a1"), "r"), mutes.has(account("c3"), "r")]).toEqual([false, true]);
    stop();
  });

  it("is read past whatever else the browser holds under the name", async () => {
    for (const kept of ["{", "7", '{"a":1}', '["a1", 5]']) {
      localStorage.setItem("domino-poker-muted-players", kept);
      sessionStorage.setItem("domino-poker-muted-guests", kept);
      const { mutes } = await opened();
      expect(mutes.has(account("zz"), "room-1")).toBe(false);
      expect(mutes.has(guest("zz"), "room-1")).toBe(false);
    }
  });

  it("the list keeps the latest five hundred", async () => {
    const { mutes } = await opened();
    localStorage.setItem("domino-poker-muted-players", JSON.stringify(Array.from({ length: 500 }, (_, nth) => `k${nth}`)));
    window.dispatchEvent(new StorageEvent("storage", { key: "domino-poker-muted-players" }));
    mutes.set(account("new"), "room-1", true);
    expect(JSON.parse(localStorage.getItem("domino-poker-muted-players")!)).toHaveLength(500);
    expect([mutes.has(account("k0"), "r"), mutes.has(account("k1"), "r"), mutes.has(account("new"), "r")]).toEqual([false, true, true]);
  });
});
