// @vitest-environment happy-dom
import type { cup, PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { cupModel, type CupModel } from "../../lib/cup/model";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import { EMPTY_TABLES, reduceTables, type TableAction, type TableState } from "../../lib/cup/table/tableState";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import type { UseCup } from "../../lib/cup/useCup";
import { getAppStrings } from "../../lib/i18n";
import type { LinkState } from "../../lib/live/sharedConnection";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { SHOWN_MS } from "../../lib/victory/effects/victoryFx";
import { KEY, ME, NEXT_KEY, OTHER_KEY, publicFrame, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";
import { viewOf } from "../cup/views";
import { keyOf } from "../publicKey";
import { stubPen, wantMotion } from "../slam/table";
import { moveNothing } from "../teams/moving";
import { CRYSTAL_WINNER, frostAndCrest, OWLS, spreadPlayers } from "./frost";

/** The end of a match at a cup's table: the winner's own effect before the result, and in the final, and only there, the laurel. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const noop = (): void => undefined;
let heard: string[] = [];
const audio = { play: (name: string) => void (name.endsWith("Click") || heard.push(name)) } as unknown as AudioSettings;

beforeEach(() => {
  heard = [];
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  wantMotion(true);
  stubPen();
});

afterEach(() => {
  cleanup();
  moveNothing();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ALEKS = keyOf("u-aleks");
const CIDS = keyOf("u-cids");
const ANNA = keyOf("u-anna");
const TILE = { side1: 6, side2: 6 };
const LOOKS: Readonly<Record<number, PublicLoadout>> = { 0: { victory: "victory.coin-rain" }, 2: { victory: "victory.fireworks", frame: "frame.clockwork", plate: "plate.gold" } };

/** Four people: Marta in seat 0, Anna in 1, Aleks77 in 2 and Cids, whom the autopilot plays, in 3. */
const PEOPLE = seatsOf({
  0: { loadout: LOOKS[0]! },
  1: { kind: "user", publicKey: ANNA, displayName: "Anna", avatar: "avatar-05", control: "player", presence: "online" } as never,
  2: { loadout: LOOKS[2]! },
  3: { control: "autopilot" }
});
/** Aleks77 is first; Marta and Cids have the same points, and the server put Cids before Marta. */
const RESULT: cup.TableResultView = {
  ranking: [
    { kind: "user", seat: 2, points: 140, exactBids: 4, lastRoundPoints: 20, publicKey: ALEKS, place: 1 },
    { kind: "user", seat: 3, points: 90, exactBids: 3, lastRoundPoints: 0, publicKey: CIDS, place: 2 },
    { kind: "user", seat: 0, points: 90, exactBids: 2, lastRoundPoints: 5, publicKey: ME, place: 3 },
    { kind: "user", seat: 1, points: 40, exactBids: 1, lastRoundPoints: 5, publicKey: ANNA, place: 4 }
  ]
};

/** The last trick: three tiles of it are down, or all four, or the match is over with it. */
function moment(at: "three" | "four" | "over", more: SeatFrameInput = {}): SeatFrameInput {
  const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: TILE }));
  const whole = at !== "three";
  return {
    v: { three: 10, four: 11, over: 12 }[at],
    seats: PEOPLE,
    game: { phase: at === "over" ? "gameEnd" : whole ? "roundEnd" : "playing", currentRound: 7, completedTricks: Array.from({ length: whole ? 7 : 6 }, () => trick), currentTrick: whole ? [] : trick.slice(0, 3) },
    ...(at === "over" ? { result: RESULT, moment: { kind: "over" } } : {}),
    ...more
  };
}

const stageOf = (rule: "final" | "heats"): cup.Stage => ({ index: 0, rule, name: rule === "final" ? "final" : "heats", players: 4, tables: 1, rounds: 7, bots: 0 }) as cup.Stage;
const cupPlaying = (rule: "final" | "heats"): CupModel => ({ ...cupModel(viewOf({ state: "running" })), id: KEY.cupId, stages: [{ stage: stageOf(rule), minutes: 21, progress: null }] });

interface Seen {
  readonly rule?: "final" | "heats";
  /** Whose screen it is. */
  readonly viewer?: string;
  readonly watches?: boolean;
  readonly locale?: "en" | "lv";
}

/** A screen at the table, as the server's messages change it. */
function open({ rule = "final", viewer = ME, watches = false, locale = "en" }: Seen = {}, look: SeatFrameInput = {}) {
  let state: TableState = watches ? reduceTables(EMPTY_TABLES, { type: "watch", key: OTHER_KEY, requestId: "w-1" }) : EMPTY_TABLES;
  let link: LinkState = "open";
  const cupApi = { data: { status: "ready", cup: cupPlaying(rule), stale: null }, live: null } as unknown as UseCup;
  const draw = () => {
    const api: CupTableApi = { state, link, screen: tableScreen(state, { cancelled: null, seatedAt: KEY }, Date.now()), ownMatch: "playing", canGo: false, notice: null, reactions: null, open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop };
    return <CupTableScreen api={api} cup={cupApi} locale={locale} audio={audio} labels={getAppStrings(locale)} viewerId={viewer} />;
  };
  const step = (action: TableAction) => void (state = reduceTables(state, action));
  const frame = (input: SeatFrameInput) => step({ type: "frame", message: watches ? publicFrame({ ...input, ...look }) : seatFrame({ ...input, ...look }), now: Date.now() });
  frame(moment("three"));
  const view = render(draw());
  const redraw = () => view.rerender(draw());
  return {
    view,
    send: (input: SeatFrameInput) => (frame(input), redraw()),
    /** A message of another table. */
    sendOther: (input: SeatFrameInput) => (step({ type: "frame", message: seatFrame(input), now: Date.now() }), redraw()),
    setLink: (to: LinkState) => ((link = to), redraw())
  };
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** How long the last tile is seen before the winner is shown, and how soon after it the server ends the match. */
const SEEN_MS = 1_050;
const SERVER_MS = 800;

/** Plays the last tile, and waits until the winner is due. */
async function toEnd(seen: Seen = {}, look: SeatFrameInput = {}) {
  const table = open(seen, look);
  table.send(moment("four"));
  await wait(SERVER_MS);
  table.send(moment("over"));
  await wait(SEEN_MS - SERVER_MS);
  return table;
}

const shown = () => {
  const victory = document.querySelector<HTMLElement>(".victory:not([data-state='closing'])");
  return victory === null
    ? null
    : { effect: victory.dataset.effect, title: victory.querySelector(".victoryTitle")?.textContent, name: victory.querySelector(".victoryName")?.textContent, face: victory.querySelector(".profileAvatarImage")?.getAttribute("src") ?? null };
};
const result = () => document.querySelector<HTMLElement>(".cupTableEnd");
const CHAMPION = { effect: "laurel.champion", title: "Champion", name: "Aleks77", face: "/assets/avatars/avatar-07.svg" };

describe("the end of a cup's final", () => {
  it.each<[string, Seen]>([
    ["the champion", { viewer: ALEKS }],
    ["one who watches", { viewer: keyOf("u-fan"), watches: true }]
  ])("shows %s the champion in the laurel, and then the result", async (_, seen) => {
    await toEnd(seen);
    expect([shown(), result()]).toEqual([CHAMPION, null]);
    expect(document.querySelector(".victory .frameImg")?.getAttribute("src")).toContain("clockwork");
    expect(document.querySelector(".victoryName")?.getAttribute("data-plate")).toBe("gold");
    await wait(SHOWN_MS - 50);
    expect(result()).toBeNull();
    await wait(300);
    expect([shown(), result() !== null]).toEqual([null, true]);
    expect(heard.filter((sound) => sound === "matchWin")).toHaveLength(1);
  });

  it("shows a finalist their own name in the laurel, and then who has won", async () => {
    await toEnd({ viewer: ME });
    expect(shown()).toEqual({ effect: "laurel.finalist", title: "Finalist", name: "Marta", face: expect.stringContaining("u-marta") });
    await wait(SHOWN_MS - 50);
    expect(result()).toBeNull();
    await wait(300);
    expect([shown(), within(result()!).getByText("Aleks77").textContent]).toEqual([null, "Aleks77"]);
  });

  it("goes by the places the server gave, also where the points are even", async () => {
    const even = { ranking: RESULT.ranking.map((row) => ({ ...row, points: 90, exactBids: 2, lastRoundPoints: 5 })) } as unknown as cup.TableResultView;
    for (const [viewer, title, name] of [[ALEKS, "Champion", "Aleks77"], [CIDS, "Finalist", "Cids"], [ME, "Finalist", "Marta"], [ANNA, "Finalist", "Anna"]] as const) {
      const table = open({ viewer });
      table.send(moment("four"));
      await wait(SERVER_MS);
      table.send(moment("over", { result: even }));
      await wait(SEEN_MS - SERVER_MS);
      expect(shown()).toMatchObject({ title, name });
      cleanup();
    }
  });

  it("calls a player whom the autopilot plays by their own name, with their own picture", async () => {
    await toEnd({ viewer: CIDS });
    expect(shown()).toEqual({ effect: "laurel.finalist", title: "Finalist", name: "Cids", face: "/assets/avatars/avatar-12.svg" });
  });

  it("says it in the player's language", async () => {
    await toEnd({ viewer: ALEKS, locale: "lv" });
    expect(shown()?.title).toBe("Čempions");
    cleanup();
    await toEnd({ viewer: ME, locale: "lv" });
    expect(shown()?.title).toBe("Finālists");
  });

  it("goes on to the result at once by a click", async () => {
    await toEnd();
    act(() => void fireEvent.click(document.querySelector(".victory")!));
    expect([shown(), result()?.contains(document.activeElement)]).toEqual([null, true]);
  });

  it("is a still picture, for a shorter time, for who wants less motion", async () => {
    wantMotion(false);
    await toEnd({ viewer: ALEKS });
    expect(shown()).toEqual(CHAMPION);
    await wait(1_150);
    expect(result()).toBeNull();
    await wait(60);
    expect(result()).not.toBeNull();
  });

  it("shows only the result, and at once, to who has the effects turned off", async () => {
    tableEffects.set(false);
    const table = open({ viewer: ALEKS });
    table.send(moment("four"));
    await wait(SERVER_MS);
    table.send(moment("over"));
    expect([document.querySelector(".victory"), result() !== null]).toEqual([null, true]);
  });

  it("shows only the result to who comes when it is over, had lost the link, or was in another tab", async () => {
    // A player's own table that is over does not open again; one who watches is still shown it.
    const anew = open({ viewer: keyOf("u-fan"), watches: true }, moment("over"));
    expect([shown(), result() !== null]).toEqual([null, true]);
    anew.view.unmount();

    const back = open();
    back.setLink("lost");
    await wait(5_000);
    back.setLink("open");
    back.send(moment("over"));
    await wait(20);
    expect([shown(), result() !== null]).toEqual([null, true]);
    back.view.unmount();

    const hidden = open();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    hidden.send(moment("four"));
    await wait(SERVER_MS);
    hidden.send(moment("over"));
    await wait(SEEN_MS);
    expect([shown(), result() !== null, heard]).toEqual([null, true, []]);
  });

  it("leaves the result on the screen long enough to be read before the screen goes back to the cup", async () => {
    const table = open({ viewer: ALEKS }, { seats: seatsOf({ ...PEOPLE, 0: { ...PEOPLE[0], loadout: { slam: "slam.nebula" } } as never }) });
    table.send(moment("four"));
    await wait(SERVER_MS);
    const endedAt = Date.now();
    table.send(moment("over"));
    for (let ms = 0; ms < 10_000 && result() === null; ms += 50) await wait(50);
    const seconds = Number(/\d+/u.exec(result()!.querySelector(".cupTableEndSecsNow")!.textContent!)![0]);
    // The time to go back is what it was, and has not moved.
    expect(Math.abs(seconds - (15 - (Date.now() - endedAt) / 1_000))).toBeLessThanOrEqual(1);
    expect(seconds).toBeGreaterThanOrEqual(7);
  });
});

describe("the end of any other table of the cup", () => {
  it("shows the winner in the winner's own effect, whoever looks, and never the laurel", async () => {
    for (const seen of [{ viewer: ALEKS }, { viewer: ME }, { viewer: keyOf("u-fan"), watches: true }] as const) {
      await toEnd({ rule: "heats", ...seen });
      expect([shown(), result()]).toEqual([{ ...CHAMPION, effect: "victory.fireworks", title: "Winner" }, null]);
      await wait(SHOWN_MS);
      expect([shown(), result() !== null]).toEqual([null, true]);
      cleanup();
    }
  });

  it.each<[string, Seen]>([
    ["themselves", { viewer: ALEKS }],
    ["one who lost", { viewer: ME }],
    ["one who watches", { viewer: keyOf("u-fan"), watches: true }]
  ])("lets the frost of Crystal Victory begin at the winner's place, for %s", async (_, seen) => {
    await spreadPlayers();
    await toEnd({ rule: "heats", ...seen }, { seats: seatsOf({ ...PEOPLE, 2: { loadout: CRYSTAL_WINNER } } as never) });
    await wait(0);
    expect(frostAndCrest()).toEqual({ from: "Aleks77", crest: OWLS });
  });

  it("has the plain light for a winner who wears nothing, or asks for the laurel", async () => {
    for (const loadout of [{}, { victory: "laurel.champion" }, { victory: "victory.royal-laurel" }]) {
      await toEnd({ rule: "heats" }, { seats: seatsOf({ 2: { loadout } }) });
      expect(shown()).toMatchObject({ effect: "plain", name: "Aleks77" });
      cleanup();
    }
  });

  it("calls the first of the people the winner where a bot has more points", async () => {
    const bot = { kind: "filler", seat: 1, points: 200, exactBids: 5, lastRoundPoints: 0 } as const;
    const table = open({ rule: "heats" }, { seats: seatsOf() });
    table.send(moment("four"));
    await wait(SERVER_MS);
    table.send(moment("over", { result: { ranking: [bot, ...RESULT.ranking.slice(0, 3)] } }));
    await wait(SEEN_MS - SERVER_MS);
    expect(shown()?.name).toBe("Aleks77");
  });

  it("does not hold up a player whose next table is already played", async () => {
    const next = (kind: "countdown" | "play"): SeatFrameInput => ({ key: NEXT_KEY, v: 2 ** 32 + (kind === "play" ? 1 : 0), moment: kind === "play" ? { kind } : { kind, startsAt: 160_000 }, serverNow: 100_000 });
    const table = await toEnd({ rule: "heats" });
    // The next stage is drawn as its last table ends, and is played a minute later.
    table.sendOther(next("countdown"));
    expect(shown()?.name).toBe("Aleks77");
    table.sendOther(next("play"));
    expect([shown(), within(result()!).getByRole("button", { name: "My table" }) !== null]).toEqual([null, true]);
  });
});
