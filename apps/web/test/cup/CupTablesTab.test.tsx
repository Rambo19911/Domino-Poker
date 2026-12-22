// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTablesTab } from "../../components/cup/CupTablesTab";
import { cupFormat } from "../../lib/cup/format";
import { parseCupFrame } from "../../lib/cup/live/frames";
import { EMPTY_LIVE, receive, type LiveState } from "../../lib/cup/live/liveState";
import { shownStage } from "../../lib/cup/live/topics";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import { cupModel, type CupModel } from "../../lib/cup/model";
import { cupTexts } from "../../lib/cup/texts";

import { playedFrames, type PlayedUpTo } from "./played";
import { START, viewOf, type ViewInput } from "./views";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");

afterEach(cleanup);

interface World {
  readonly model: CupModel;
  readonly live: CupLiveApi;
}

/** The arena's data for a cup; `played` is the cup the live topics tell, by its own id when it is another week's. */
function world(view: ViewInput, played: (PlayedUpTo & { readonly cupId?: string }) | null): World {
  const now = view.now ?? START;
  const shown = viewOf(view);
  let state: LiveState = EMPTY_LIVE;
  if (played !== null) {
    for (const frame of playedFrames(played, shown.cup, played.cupId)) {
      const parsed = parseCupFrame({ ...frame, now });
      if (parsed !== null) state = receive(state, parsed, now).state;
    }
  }
  const cup = state.summary?.data.played ?? null;
  return {
    model: cupModel(shown, cup),
    live: {
      link: "open",
      state,
      stage: shownStage(cup, null),
      showStage: vi.fn(),
      players: () => new Promise(() => undefined),
      champions: () => new Promise(() => undefined),
      table: { subscribe: () => () => undefined, send: () => false }
    }
  };
}

const running: ViewInput = { guest: true, state: "running", now: START + 9 * 60_000, entries: 22, checkedIn: 22 };
const show = ({ model, live }: World, more: Partial<Parameters<typeof CupTablesTab>[0]> = {}) =>
  render(<CupTablesTab cup={model} live={live} viewerId={null} t={t} f={f} {...more} />);
const cards = (state: string) => document.querySelectorAll(`.cupGridCard[data-state="${state}"]`);

describe("the grid of the whole cup", () => {
  it("before the draw shows as many empty tables as the registered players fill, and says when they are drawn", () => {
    for (const [entries, tables] of [
      [3, 4],
      [22, 9],
      [200, 71]
    ] as const) {
      show(world({ guest: true, entries }, null));
      expect(cards("empty")).toHaveLength(tables);
      expect(document.querySelectorAll(".cupGridCard .cupAvatar")).toHaveLength(0);
      expect(screen.getByText("The tables are drawn when the challenge starts.")).toBeTruthy();
      expect(screen.queryByRole("searchbox")).toBeNull();
      cleanup();
    }
  });

  it("shows four faces at every table of a drawn stage, a bot among them, and leaves the next stages empty", () => {
    show(world(running, { field: 22, drawn: 1, done: 2 }));
    expect(cards("play")).toHaveLength(4);
    expect(cards("done")).toHaveLength(2);
    expect(cards("empty")).toHaveLength(3);
    expect(document.querySelectorAll(".cupGridCard .cupAvatar")).toHaveLength(22);
    expect(document.querySelectorAll(".cupGridCard .cupSeatBot")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Table 1. finished. Player 1, Player 7, Player 13, Player 19" })).toBeTruthy();
  });

  it("ends with the champion's name", () => {
    show(world(running, { field: 22, drawn: 3, done: 1 }));
    expect(document.querySelector(".cupGridChampion[data-known]")).not.toBeNull();
    expect(screen.getByText("Champion").parentElement?.textContent).toBe("ChampionPlayer 1");
  });

  it("tells a pressed table in full, watches it, and Escape puts it away without closing the cup", () => {
    const open = vi.fn();
    const escape = vi.fn((event: KeyboardEvent) => event.defaultPrevented);
    document.addEventListener("keydown", escape);
    show(world(running, { field: 22, drawn: 1, done: 2 }), { viewerId: "someone", onOpenTable: open });
    fireEvent.click(screen.getByRole("button", { name: /^Table 4\. round 3 of 7/u }));
    const details = screen.getByRole("dialog", { name: "Table 4" });
    expect(within(details).getByText("Player 10")).toBeTruthy();
    fireEvent.click(within(details).getByRole("button"));
    expect(open).toHaveBeenCalledWith(0, 4, false);

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(escape).toHaveReturnedWith(true);
    document.removeEventListener("keydown", escape);
  });

  it("finds a player's tables through the stages, or a table by its number", () => {
    show(world(running, { field: 22, drawn: 2 }));
    const search = screen.getByRole("searchbox", { name: "Find a player or table" });
    const lit = () => [...document.querySelectorAll("[data-lit]")].map((card) => card.getAttribute("data-key"));
    fireEvent.change(search, { target: { value: "player 22" } });
    expect(lit()).toEqual(["0/4"]);
    fireEvent.change(search, { target: { value: "2" } });
    expect(lit()).toEqual(["0/2", "1/2"]);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(lit()).toEqual([]);
    expect(screen.getByText("No table matches.")).toBeTruthy();
  });

  it("opens a stage's list from its heading, and the grid again from the list", () => {
    const here = world(running, { field: 22, drawn: 1 });
    show(here);
    fireEvent.click(screen.getByRole("button", { name: /^Heats/u }));
    expect(here.live.showStage).toHaveBeenCalledWith(0);
    expect(document.querySelectorAll(".cupCard")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Full bracket" }));
    expect(document.querySelectorAll(".cupGridCard")).toHaveLength(9);
  });

  it("after a cup, shows the next one's empty tables, and the last one at a press", () => {
    show(world({ guest: true, entries: 40 }, { field: 22, drawn: 3, done: 1, cupId: "cup-2026-W50" }));
    expect(cards("empty")).toHaveLength(15);
    fireEvent.click(screen.getByRole("button", { name: /^Last challenge/u }));
    expect(cards("empty")).toHaveLength(0);
    expect(cards("done")).toHaveLength(9);
  });

  it("keeps showing the cup someone watched to its end when the next one opens", () => {
    const over: PlayedUpTo = { field: 22, drawn: 3, done: 1 };
    const { rerender } = show(world(running, over));
    const id = viewOf(running).cup.id;
    const next = world({ guest: true, entries: 0 }, { ...over, cupId: id });
    const model: CupModel = { ...next.model, id: "cup-2026-W99" };
    rerender(<CupTablesTab cup={model} live={next.live} viewerId={null} t={t} f={f} />);
    expect(cards("done")).toHaveLength(9);
  });

  it("marks the viewer's own table", () => {
    const here = world(running, { field: 22, drawn: 1 });
    const seat: cup.MySeat = { stage: 0, tableNo: 3, seat: 0, control: "player", race: null };
    const me = { v: 1, data: { seat } } as unknown as LiveState["me"];
    show({ ...here, live: { ...here.live, state: { ...here.live.state, me } } }, { viewerId: "p3" });
    expect([...document.querySelectorAll(".cupGridCard[data-mine]")].map((card) => card.getAttribute("data-key"))).toEqual(["0/3"]);
  });
});
