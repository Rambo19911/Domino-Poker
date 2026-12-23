// @vitest-environment happy-dom
import { cup } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupChampions } from "../../components/cup/CupChampions";
import { CupLastOutcome } from "../../components/cup/CupOverview";
import { CupTables } from "../../components/cup/CupTables";
import { CupTablesTab } from "../../components/cup/CupTablesTab";
import { cupFormat } from "../../lib/cup/format";
import { parseCupFrame } from "../../lib/cup/live/frames";
import { EMPTY_LIVE, receive } from "../../lib/cup/live/liveState";
import type { CupLiveApi } from "../../lib/cup/live/useCupLive";
import { cupModel } from "../../lib/cup/model";
import { cupTexts } from "../../lib/cup/texts";
import { keyOf } from "../publicKey";

import { playedFrames } from "./played";
import { LAST_PAID, START, viewOf } from "./views";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");
const LAST = "cup-2026-W50";
const GONE = { gone: true, u: "", n: "—", a: "" } as const;

afterEach(cleanup);

/**
 * Last week's cup of ten, paid: three tables of heats, two bots at the last, and the final. Player 1
 * won it and the heats' first table, and has deleted the account since; so has a runner-up who went out.
 */
function live(champions: cup.LiveChampionsList["rows"] = []): CupLiveApi {
  const goneAt: Record<string, readonly number[]> = { "stage:0": [0], "stage:1": [0] };
  const race = {
    cupId: LAST, lucky: 1, tables: 3, tablesDone: 3, final: true,
    rows: [{ u: keyOf("p4"), n: "Player 4", a: "avatar-04", t: 1, pts: 75, live: false }, { u: keyOf("p5"), n: "Player 5", a: "avatar-05", t: 2, pts: 75, live: false }, { ...GONE, t: 0, pts: 0, live: false }]
  };
  let state = EMPTY_LIVE;
  for (const frame of playedFrames({ field: 10, drawn: 2, done: 1 }, viewOf({ guest: true }).cup, LAST)) {
    const stage = frame.data as cup.StageTopic;
    const data =
      frame.topic === "race"
        ? race
        : !(frame.topic in goneAt)
          ? frame.data
          : { ...stage, tables: stage.tables.map((table) => (table.no !== 1 ? table : { ...table, s: table.s.map((seat, at) => (goneAt[frame.topic]!.includes(at) ? { p: null, pts: 0, gone: true, pl: 1 } : seat)) })) };
    const parsed = parseCupFrame({ ...frame, now: START, data });
    if (parsed === null) throw new Error(`${frame.topic} was not read`);
    state = receive(state, parsed, START).state;
  }
  return {
    link: "open",
    state,
    stage: 0,
    showStage: vi.fn(),
    players: () => new Promise(() => undefined),
    champions: () => Promise.resolve({ ok: true, value: champions }),
    table: { subscribe: () => () => undefined, send: () => false }
  };
}

const model = () => cupModel(viewOf({ guest: true, last: LAST_PAID }));
const seatsOf = (card: Element) => [...card.querySelectorAll(".cupSeat")].map((seat) => [seat.querySelector(".cupSeatName")?.textContent, seat.querySelector(".cupSeatPoints")?.textContent, seat.querySelector(".cupAvatar") !== null]);

describe("a paid cup once an account that played in it is deleted", () => {
  it("lists the seat with a dash for the name and the points, in its place, with no picture, and not as a bot's", () => {
    render(<CupTables cup={model()} live={live()} viewerId={null} t={t} f={f} />);
    const [first, , last] = document.querySelectorAll(".cupCard");
    expect(seatsOf(first!)).toEqual([["—", "—", false], ["Player 4", "75", true], ["Player 7", "60", true], ["Player 10", "45", true]]);
    expect(first!.querySelector(".cupSeatBot, [data-bot]")).toBeNull();
    // A bot is one still.
    expect(seatsOf(last!).at(-1)).toEqual(["Bot", "20", false]);
  });

  it("keeps the line in the race, without a picture or a table", () => {
    render(<CupTables cup={model()} live={live()} viewerId={null} t={t} f={f} />);
    const rows = [...document.querySelectorAll(".cupRaceRow")];
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Player 4T175"), "2Player 5T275", "3——"]);
    expect(rows[2]!.querySelector(".cupAvatar")).toBeNull();
  });

  it("the grid says a dash for the seat and for the champion, who is known to have won; the final has the place", () => {
    render(<CupTablesTab cup={model()} live={live()} viewerId={null} t={t} f={f} />);
    fireEvent.click(screen.getByRole("button", { name: /Last challenge/u }));
    expect(screen.getAllByRole("button", { name: "Table 1. finished. —, Player 4, Player 7, Player 10" })).toHaveLength(1);
    expect(document.querySelector(".cupGridChampion[data-known] .cupAvatar")).toBeNull();
    expect(document.querySelector(".cupGridChampion[data-known]")).not.toBeNull();
    expect(screen.getByText("Champion").parentElement?.textContent).toBe("Champion—");

    // Only the winner of the final is marked as the champion: not the winner of a table before it.
    const marks = (key: string) => [...document.querySelectorAll<HTMLElement>(`.cupGridCard[data-key="${key}"] .cupGridSeat`)].map((seat) => seat.dataset.fate);
    expect(marks("1/1")).toEqual(["champion", undefined, undefined, undefined]);
    expect(marks("0/1")[0]).toBeUndefined();

    fireEvent.click(document.querySelector('.cupGridCard[data-key="1/1"]')!);
    const final = within(screen.getByRole("dialog"));
    expect(final.getAllByRole("listitem")[0]!.textContent).toBe("—1Final: 1st—");
  });

  it("the champions keep the cup and its prize; who won most counts only who is known", async () => {
    const paid = { localStart: "2026-12-12T10:00", timeZone: "Europe/Riga", fieldSize: 10 };
    const frame = parseCupFrame({
      type: "CUP_CHAMPIONS_LIST",
      requestId: "c",
      rows: [{ ...GONE, ...paid, cupId: LAST, prize: 300_000 }, { ...GONE, ...paid, cupId: "cup-2026-W49", prize: 200_000 }, { ...paid, u: keyOf("p1"), n: "Ilze", a: "avatar-01", cupId: "cup-2026-W48", prize: 190_000 }]
    });
    if (frame?.kind !== "champions") throw new Error("the list was not read");
    render(<CupChampions live={live(frame.rows)} viewerId={null} t={t} f={f} />);
    await act(async () => undefined);
    expect([...document.querySelectorAll(".cupChampionTable tbody tr")].map((row) => row.textContent)).toEqual(["Week 50—10300,000", "Week 49—10200,000", "Week 48Ilze10190,000"]);
    const [most, biggest] = document.querySelectorAll(".cupPeopleSmall");
    expect(most!.textContent).toBe("Ilze1 challenge");
    expect([...biggest!.children].map((row) => row.textContent)).toEqual(["—Week 50: 300,000", "—Week 49: 200,000", "IlzeWeek 48: 190,000"]);
    expect(document.querySelectorAll(".cupAvatar")).toHaveLength(3);
  });

  it("the last cup's final keeps the place and its prize", () => {
    if (LAST_PAID.state !== "paid") throw new Error("not a paid cup");
    const [champion, ...others] = LAST_PAID.places;
    const last: cup.OverCup = { ...LAST_PAID, places: [{ gone: true, place: 1, name: cup.GONE_NAME, prize: champion!.prize }, ...others] };
    render(<CupLastOutcome last={cupModel(viewOf({ guest: true, last })).lastCup} t={t} f={f} />);
    expect(screen.getByText("Champion").closest("div")?.textContent).toBe("Champion—280,000");
  });

  it("does not read a seat marked gone that somebody holds, or one without its place", () => {
    const [stage] = playedFrames({ field: 10, drawn: 2, done: 1 }, viewOf({ guest: true }).cup, LAST).filter((frame) => frame.topic === "stage:0");
    const withSeat = (seat: object) => {
      const data = structuredClone(stage!.data) as { tables: { s: object[] }[] };
      data.tables[0]!.s[0] = seat;
      return parseCupFrame({ ...stage, data });
    };
    expect(withSeat({ p: null, pts: 0, gone: true, pl: 1 })).not.toBeNull();
    for (const seat of [{ p: null, pts: 0, gone: true }, { p: 0, pts: 0, gone: true, pl: 1 }, { p: null, pts: 0, gone: "yes", pl: 1 }]) expect(withSeat(seat)).toBeNull();
  });
});
