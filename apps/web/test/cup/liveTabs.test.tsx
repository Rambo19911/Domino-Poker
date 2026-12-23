// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupChampions } from "../../components/cup/CupChampions";
import { CupOverview } from "../../components/cup/CupOverview";
import { CupPlayers } from "../../components/cup/CupPlayers";
import { CupTables } from "../../components/cup/CupTables";
import { PlayerWindows } from "../../components/profile/PlayerWindows";
import { cupFormat } from "../../lib/cup/format";
import type { ListAnswer, PlayersPage, PlayersQuery } from "../../lib/cup/live/cupLive";
import { parseCupFrame } from "../../lib/cup/live/frames";
import { EMPTY_LIVE, receive, type LiveState } from "../../lib/cup/live/liveState";
import { liveCupView } from "../../lib/cup/live/liveView";
import { shownStage } from "../../lib/cup/live/topics";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import { cupModel, type CupModel } from "../../lib/cup/model";
import { cupTexts } from "../../lib/cup/texts";
import { getAppStrings } from "../../lib/i18n";

import afterCup from "./live/frames-after-cup.json";
import heats from "./live/frames-heats.json";
import { profileServer } from "../profile/profileServer";
import { keyOf } from "../publicKey";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");
const CUP_P1 = "17870f53-8b83-43a8-8c59-9bb4030f9861";

afterEach(cleanup);

function held(frames: readonly unknown[]): LiveState {
  let state = EMPTY_LIVE;
  for (const frame of frames) {
    const parsed = parseCupFrame(frame);
    if (parsed !== null) state = receive(state, parsed, 1_000).state;
  }
  return state;
}

function modelOf(state: LiveState): CupModel {
  const view = liveCupView(state, true, 1_000);
  if (view === null) throw new Error("the frames tell no cup");
  return cupModel(view, state.summary?.data.played ?? null);
}

function rowsOf(frames: readonly unknown[], type: string): unknown {
  return (frames.find((frame) => (frame as { type: string }).type === type) as { rows: unknown }).rows;
}

/** The live API as the arena gets it, over recorded frames; the lists answer what the test says. */
function liveOf(state: LiveState, lists: Partial<Pick<CupLiveApi, "players" | "champions">> = {}): CupLiveApi {
  return {
    link: "open",
    state,
    stage: shownStage(state.summary?.data.played ?? null, null),
    showStage: vi.fn(),
    players: lists.players ?? (() => new Promise(() => undefined)),
    champions: lists.champions ?? (() => new Promise(() => undefined)),
    table: { subscribe: () => () => undefined, send: () => false }
  };
}

describe("the Tables tab", () => {
  it("draws every table of the stage being played, the viewer's own marked, and the stages of the cup", () => {
    const state = held(heats);
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} />);

    expect(document.querySelectorAll(".cupCard")).toHaveLength(26);
    const mine = document.querySelector('.cupCard[data-mine]');
    expect(mine?.textContent).toContain("Table 9");
    expect(mine?.textContent).toContain("Your table");
    expect(mine?.textContent).toContain("cup_p1");
    expect(mine?.textContent).toContain("round 1 of 7");
    expect(screen.getByText("26 tables, 26 playing")).toBeTruthy();
    const rail = screen.getByRole("group", { name: "Stages" });
    expect(within(rail).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Heatslive26 of 26 playing",
      "Round of 328 tables, 32 players",
      "Semifinals4 tables, 16 players",
      "Final1 table, 4 players"
    ]);
    expect(within(rail).getAllByRole("button")[0]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("is not a control: watching a table is not open, so no table can be pressed", () => {
    const state = held(heats);
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} />);
    expect(document.querySelector(".cupCardOpen")).toBeNull();
  });

  it("opens the viewer's own table, and says up front that watching waits until it is over", () => {
    const state = held(heats);
    const open = vi.fn();
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} onOpenTable={open} canOpenOwn />);
    expect(screen.getByText("You can watch other tables once your own is over.")).toBeTruthy();
    expect([...document.querySelectorAll(".cupCardOpen")].map((button) => button.parentElement!.querySelector("b")?.textContent)).toEqual(["Table 9"]);
    fireEvent.click(document.querySelector(".cupCardOpen")!);
    expect(open).toHaveBeenCalledWith(0, 9, true);
  });

  it("watches any table for an account that plays no table, and none for a guest", () => {
    const model = modelOf(held(heats));
    const state: LiveState = { ...held(heats), me: null };
    const open = vi.fn();
    render(<CupTables cup={model} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} onOpenTable={open} />);
    expect(document.querySelectorAll(".cupCardOpen")).toHaveLength(26);
    fireEvent.click(document.querySelectorAll(".cupCardOpen")[3]!);
    expect(open).toHaveBeenCalledWith(0, 4, false);
    cleanup();

    render(<CupTables cup={model} live={liveOf(state)} viewerId={null} t={t} f={f} onOpenTable={open} />);
    expect(document.querySelectorAll(".cupCardOpen")).toHaveLength(0);
    expect(screen.getByText("Sign in to watch tables.")).toBeTruthy();
  });

  it("a player's picture on a table's card opens the player, and the rest of the card the table: no button in a button", () => {
    profileServer();
    // The frames were recorded when a player was told by an account's ID: here, by a key.
    const keyed = held(JSON.parse(JSON.stringify(heats).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => id.replaceAll("-", ""))) as unknown[]);
    const model = modelOf(keyed);
    const state: LiveState = { ...keyed, me: null };
    const open = vi.fn();
    render(
      <PlayerWindows labels={getAppStrings("en")} playClick={() => undefined}>
        <CupTables cup={model} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} onOpenTable={open} />
      </PlayerWindows>
    );
    const card = document.querySelectorAll<HTMLElement>(".cupCard")[3]!;
    expect(document.querySelector("button button, button a, a button")).toBeNull();
    expect(within(card).getByRole("button", { name: /^Table 4\./ })).toBeTruthy();
    fireEvent.click(within(card).getAllByRole("button", { name: /^Profile of/ })[0]!);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });

  it("offers nothing at a finished table: not a button, no Watch, only the word that it is finished", () => {
    const state = held(afterCup);
    const open = vi.fn();
    render(<CupTables cup={modelOf(state)} live={{ ...liveOf(state), stage: 0 }} viewerId={CUP_P1} t={t} f={f} onOpenTable={open} canOpenOwn />);
    const cards = [...document.querySelectorAll(".cupCard")];
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.tagName).toBe("ARTICLE");
      expect(card.getAttribute("role")).toBeNull();
      expect(card.querySelector(".cupCardState")?.textContent).toBe("finished");
      expect(card.querySelector(".cupCardWatch")).toBeNull();
      fireEvent.click(card);
    }
    expect(screen.queryByText("Watch")).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens nothing from the viewer's own table once it is finished, and watches the others", () => {
    const heatsHeld = held(heats);
    const stage = heatsHeld.stages[0]!.data!;
    const tables = stage.tables.map((table): cup.LiveTable => (table.no === 9 ? { ...table, st: "done" } : table));
    const state: LiveState = { ...heatsHeld, stages: { ...heatsHeld.stages, 0: { ...heatsHeld.stages[0]!, data: { ...stage, tables } } } };
    const open = vi.fn();
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} onOpenTable={open} canOpenOwn />);
    const mine = document.querySelector(".cupCard[data-mine]")!;
    expect(mine.tagName).toBe("ARTICLE");
    expect(mine.querySelector(".cupCardState")?.textContent).toBe("finished");
    fireEvent.click(mine);
    expect(open).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".cupCardOpen")).toHaveLength(25);
  });

  it("finds a table by number or player, and filters to the viewer's own", () => {
    const state = held(heats);
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} />);

    fireEvent.change(screen.getByRole("searchbox", { name: "Find a player or table" }), { target: { value: "cup_p2" } });
    expect(document.querySelectorAll(".cupCard")).toHaveLength(1);
    expect(screen.getByText("Showing 1 of 26")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "My table" }));
    expect([...document.querySelectorAll(".cupCard")].map((card) => card.querySelector("b")?.textContent)).toEqual(["Table 9"]);

    fireEvent.click(screen.getByRole("button", { name: "Finished" }));
    expect(screen.getByText("No table matches.")).toBeTruthy();
  });

  it("shows the runners-up race beside the heats: the cut under the sixth place, and the viewer's own row", () => {
    const state = held(heats);
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={CUP_P1} t={t} f={f} />);
    const rows = [...document.querySelectorAll(".cupRaceRow")];
    expect(rows.length).toBe(16);
    expect(rows[5]?.querySelector(".cupRaceCut")?.textContent).toBe("through above this line");
    expect(rows.findIndex((row) => row.hasAttribute("data-mine"))).toBe(8);
    expect(screen.queryByText(/^You: \d/u)).toBeNull();
    expect(screen.getByText(/The 6 best second places go through with the table winners. 26 tables are still playing/u)).toBeTruthy();
  });

  it("tells the viewer's place in the race when its row is further down than the rows sent", () => {
    const state = held(heats);
    render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId="not-in-the-rows" t={t} f={f} />);
    expect(screen.getByText("You: 17th")).toBeTruthy();
  });

  it("asks to follow a stage the viewer picks, and the stage being played again when it is picked", () => {
    const state = held(heats);
    const live = liveOf(state);
    render(<CupTables cup={modelOf(state)} live={live} viewerId={CUP_P1} t={t} f={f} />);
    const [heatsStage, roundOf] = within(screen.getByRole("group", { name: "Stages" })).getAllByRole("button");
    fireEvent.click(roundOf!);
    fireEvent.click(heatsStage!);
    expect(live.showStage).toHaveBeenNthCalledWith(1, 1);
    expect(live.showStage).toHaveBeenNthCalledWith(2, null);
  });

  it("tells the last cup's tables, with every fate, until the next one is drawn", () => {
    const state = held(afterCup);
    const { rerender } = render(<CupTables cup={modelOf(state)} live={liveOf(state)} viewerId={null} t={t} f={f} />);
    expect(screen.getByText(/Last challenge/u).textContent).toBe("Last challenge · Week 52");
    // After the last stage the final is the stage shown; the recording holds only the heats, so it is on its way.
    expect(within(screen.getByRole("group", { name: "Stages" })).getAllByRole("button")[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Loading the tables…")).toBeTruthy();

    rerender(<CupTables cup={modelOf(state)} live={{ ...liveOf(state), stage: 0 }} viewerId={null} t={t} f={f} />);
    expect(document.querySelectorAll('.cupSeat[data-fate="through"]')).toHaveLength(4);
    expect(document.querySelectorAll('.cupSeat[data-fate="out"]')).toHaveLength(5);
    expect(screen.getAllByText("finished")).not.toHaveLength(0);
  });

  it("tells the final's places once it is played, best first", () => {
    const state = held(afterCup);
    const final = state.stages[0]!;
    // The recording's heats table, told as a final: the server marks a done final's seats with their places.
    const asFinal: LiveState = { ...state, stages: { 1: final } };
    render(<CupTables cup={modelOf(state)} live={{ ...liveOf(asFinal), stage: 1 }} viewerId={null} t={t} f={f} />);
    const card = document.querySelector(".cupCard[data-final]");
    expect([...card!.querySelectorAll(".cupSeat")].map((seat) => seat.querySelector("[data-mark=place]")?.textContent ?? "-")).toEqual([
      "1Final: 1st",
      "2Final: 2nd",
      "-",
      "3Final: 3rd"
    ]);
  });
});

describe("the Players tab", () => {
  it("lists the page the server sends, the viewer marked, and each person's state in words", async () => {
    const state = held(heats);
    const page = rowsOf(heats, "CUP_PLAYERS_PAGE") as cup.PlayerRow[];
    const players = vi.fn((): Promise<ListAnswer<PlayersPage>> => Promise.resolve({ ok: true, value: { rows: page, next: "c-50" } }));
    render(<CupPlayers cupId={modelOf(state).id} live={liveOf(state, { players })} viewerId={CUP_P1} t={t} f={f} />);
    await act(async () => undefined);

    expect(players).toHaveBeenCalledWith({ filter: "all" });
    expect(document.querySelectorAll(".cupPerson")).toHaveLength(page.length);
    expect(document.querySelector(".cupPerson[data-mine]")?.textContent).toBe("cup_p1Heats, table 9");
    // Every person is drawn with the picture of their avatar key, the viewer's own ringed.
    expect(document.querySelectorAll(".cupPerson img.cupAvatar")).toHaveLength(document.querySelectorAll(".cupPerson").length);
    expect(document.querySelector(".cupPerson[data-mine] img.cupAvatar")?.hasAttribute("data-own")).toBe(true);
    expect(screen.getByText("101 players, 101 still in")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });

  it("asks again once typing rests, and with the filter, forgetting what the old search brought", async () => {
    vi.useFakeTimers();
    try {
      const state = held(heats);
      const asked: PlayersQuery[] = [];
      const players = (query: PlayersQuery): Promise<ListAnswer<PlayersPage>> => {
        asked.push(query);
        return Promise.resolve({ ok: true, value: { rows: [], next: null } });
      };
      render(<CupPlayers cupId={modelOf(state).id} live={liveOf(state, { players })} viewerId={null} t={t} f={f} />);
      fireEvent.change(screen.getByRole("searchbox", { name: "Find a player" }), { target: { value: "c" } });
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cup" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      fireEvent.click(screen.getByRole("button", { name: "Out" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(asked).toEqual([{ filter: "all" }, { q: "cup", filter: "all" }, { q: "cup", filter: "out" }]);
      expect(screen.getByText("No player matches.")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("adds the next page under the first", async () => {
    const state = held(heats);
    const page = rowsOf(heats, "CUP_PLAYERS_PAGE") as cup.PlayerRow[];
    const players = vi.fn((query: PlayersQuery): Promise<ListAnswer<PlayersPage>> =>
      Promise.resolve(
        query.cursor === undefined
          ? { ok: true, value: { rows: page.slice(0, 2), next: "c-2" } }
          : { ok: true, value: { rows: page.slice(2, 3), next: null } }
      )
    );
    render(<CupPlayers cupId={modelOf(state).id} live={liveOf(state, { players })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    });

    expect(players).toHaveBeenLastCalledWith({ filter: "all", cursor: "c-2" });
    expect(document.querySelectorAll(".cupPerson")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("says whose players they are once that cup is over, and counts no one still in", async () => {
    const state = held(afterCup);
    const page = rowsOf(afterCup, "CUP_PLAYERS_PAGE") as cup.PlayerRow[];
    const players = (): Promise<ListAnswer<PlayersPage>> => Promise.resolve({ ok: true, value: { rows: page, next: null } });
    render(<CupPlayers cupId={modelOf(state).id} live={liveOf(state, { players })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    expect(screen.getByText(/Last challenge/u).textContent).toBe("Last challenge · Week 52");
    expect(screen.getByText("Players: 9.")).toBeTruthy();
  });

  it("says the list needs a connection when the server cannot be asked", async () => {
    const state = held(heats);
    render(<CupPlayers cupId={modelOf(state).id} live={{ ...liveOf(state), link: "lost" }} viewerId={null} t={t} f={f} />);
    expect(screen.getByText("The list needs a live connection.")).toBeTruthy();
  });
});

describe("the Champions tab", () => {
  it("lists the paid cups latest first, with their week, field and prize, and who won most", async () => {
    const state = held(afterCup);
    const rows = rowsOf(afterCup, "CUP_CHAMPIONS_LIST") as cup.ChampionRow[];
    render(<CupChampions live={liveOf(state, { champions: () => Promise.resolve({ ok: true, value: rows }) })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);

    expect([...document.querySelectorAll(".cupChampionTable tbody tr")].map((row) => row.textContent)).toEqual([
      "Week 52cup_p49190,000",
      "Week 51cup_p49190,000"
    ]);
    expect(screen.getByText("2 challenges")).toBeTruthy();
  });

  it("rings a champion in the colour of the frame they wear, wherever they are named; a look it does not know is no look", async () => {
    const [last, before] = rowsOf(afterCup, "CUP_CHAMPIONS_LIST") as [cup.ChampionRow, cup.ChampionRow];
    const rows = [{ ...last, loadout: { frame: "frame.gold-casino" } }, { ...before, u: "other", loadout: { frame: "../../evil" } }];
    const frame = parseCupFrame({ type: "CUP_CHAMPIONS_LIST", requestId: "c-1", rows });
    if (frame?.kind !== "champions") throw new Error("the list was not read");
    const state = held(afterCup);
    render(<CupChampions live={liveOf(state, { champions: () => Promise.resolve({ ok: true, value: frame.rows }) })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    const rings = [...document.querySelectorAll<HTMLElement>(".cupAvatar")].map((picture) => picture.style.borderColor);
    expect(rings).toEqual(["#e5b949", "", "#e5b949", "", "#e5b949", ""]);
  });

  it("marks a champion's name with the stripe of the nameplate they wear, wherever they are named", async () => {
    const [last, before] = rowsOf(afterCup, "CUP_CHAMPIONS_LIST") as [cup.ChampionRow, cup.ChampionRow];
    const rows = [{ ...last, loadout: { plate: "plate.steel" } }, { ...before, u: keyOf("other") }];
    const state = held(afterCup);
    render(<CupChampions live={liveOf(state, { champions: () => Promise.resolve({ ok: true, value: rows }) })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    const names = [...document.querySelectorAll<HTMLElement>(".cupChampion > span, .cupPersonName")];
    expect(names.map((name) => name.dataset.plate)).toEqual(["steel", undefined, "steel", undefined, "steel", undefined]);
  });

  it("says so when no cup has been won", async () => {
    const state = held(afterCup);
    render(<CupChampions live={liveOf(state, { champions: () => Promise.resolve({ ok: true, value: [] }) })} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    expect(screen.getByText("No challenge has been won yet.")).toBeTruthy();
  });
});

describe("the Overview's path once the cup is played", () => {
  it("marks the stage being played and tells how far it is, from the stages the cup plays", () => {
    const state = held(heats);
    render(<CupOverview cup={modelOf(state)} t={t} f={f} now={() => 1_000} patrons={{ viewerId: null, onGive: vi.fn(), onShowAll: vi.fn() }} />);
    const steps = document.querySelectorAll(".cupPath li");
    expect(steps).toHaveLength(4);
    expect(steps[0]?.getAttribute("aria-current")).toBe("step");
    expect(steps[0]?.textContent).toContain("now");
    expect(steps[0]?.textContent).toContain("0 of 26 tables done");
    expect(steps[1]?.getAttribute("aria-current")).toBeNull();
  });
});
