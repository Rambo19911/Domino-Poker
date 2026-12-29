// @vitest-environment happy-dom
import type { social } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCrestNews } from "../../lib/profile/useCrestNews";
import type { SocialLine } from "../../lib/social/SocialLine";
import { SocialLineContext } from "../../lib/social/useSocial";
import { OwnedContext } from "../../lib/store/OwnedContext";

/** What the page is told over its line, and how often it asks then what the player wears. */
describe("the news that change the crest a player wears", () => {
  const load = vi.fn(() => Promise.resolve());
  let hearers: Set<(message: social.ServerMessage) => void>;
  let isOpen: boolean;
  let line: SocialLine;

  beforeEach(() => {
    load.mockClear();
    hearers = new Set();
    isOpen = true;
    line = {
      get: () => (isOpen ? KNOWN : null),
      subscribe: () => () => undefined,
      onNews: (hear: (message: social.ServerMessage) => void) => {
        hearers.add(hear);
        return () => hearers.delete(hear);
      }
    } as unknown as SocialLine;
  });
  afterEach(cleanup);

  const KNOWN = {};
  const Table = () => {
    useCrestNews();
    return null;
  };
  const sit = () => render(<SocialLineContext.Provider value={line}><OwnedContext.Provider value={{ owned: [], load }}><Table /></OwnedContext.Provider></SocialLineContext.Provider>);
  const tell = (message: object): void => act(() => hearers.forEach((hear) => hear(message as social.ServerMessage)));
  const asksAfter = (message: object): boolean => {
    load.mockClear();
    tell(message);
    return load.mock.calls.length > 0;
  };

  it.each([
    ["let in, put out or left", { type: "SOCIAL_TEAM_CHANGED", what: "self" }, true],
    ["something a later release tells", { type: "SOCIAL_TEAM_CHANGED", what: "unknown" }, true],
    ["the crystal has grown", { type: "SOCIAL_TEAM_LINE", line: { kind: "level", level: 10 } }, true],
    ["the house has mended the team", { type: "SOCIAL_TEAM_LINE", line: { kind: "renamed" } }, true],
    ["a line of the chat that a later release writes", { type: "SOCIAL_TEAM_LINE", line: { kind: "unknown" } }, true],
    ["coins came into the bank", { type: "SOCIAL_TEAM_CHANGED", what: "bank" }, false],
    ["another member came", { type: "SOCIAL_TEAM_LINE", line: { kind: "joined" } }, false],
    ["somebody has said something", { type: "SOCIAL_TEAM_LINE", line: { kind: "text", text: "Hi" } }, false],
    ["coins of the player's own", { type: "SOCIAL_COINS", balance: 5 }, false]
  ] as const)("%s", (_, message, asks) => {
    sit();
    expect(load).not.toHaveBeenCalled();
    expect(asksAfter(message)).toBe(asks);
  });

  it("asks when a line that was lost is back, for what was told meanwhile was missed; at its first word the page has just asked", () => {
    sit();
    expect(asksAfter({ type: "SOCIAL_STATE" })).toBe(true);
    cleanup();
    isOpen = false;
    sit();
    expect(asksAfter({ type: "SOCIAL_STATE" })).toBe(false);
  });
});
