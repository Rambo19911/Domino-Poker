// @vitest-environment happy-dom
import type { GameState } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { TableSettingsPanel } from "../components/TableSettingsPanel";
import { safetyMove } from "../lib/bot/liveness";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import type { MpHint } from "../lib/mp/useMpHint";
import { LoadoutContext } from "../lib/store/LoadoutContext";
import type { AudioSettings } from "../lib/useAudioSettings";
import { seatFrame, seatsOf } from "./cup/table/messages";
import { keyOf } from "./publicKey";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
vi.mock("../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state),
  decideHint: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const KEY = "domino-poker-uniform-tiles";
const STANDARD = "standard";
const TRICK = ".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile";
const HAND = ".humanTileButton .dominoTile, .mpmHandTile .dominoTile";
const DEVICES = [["a computer", false], ["a phone", true]] as const;

const tiles = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
/** What each tile is made of. */
const made = (selector: string) => tiles(selector).map((tile) => tile.dataset.mat ?? STANDARD);
/** How the tiles of the hand are seen. */
const states = () => [...new Set(tiles(HAND).map((tile) => tile.dataset.st))];
const theSwitch = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Show all tiles the same" });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  // Another tab forgets everything: the switch is off again.
  localStorage.clear();
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: null })));
  phone.portrait = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LOOKS: readonly PublicLoadout[] = [
  { material: "mat.jade", back: "back.obsidian-hex" },
  { material: "mat.walnut", back: "back.obsidian-hex" },
  { material: "mat.gold" },
  { material: "mat.marble" }
];

/** The room and the cup share this table; the cup's own view feeds it here. Seat 2 leads the trick. */
function table({ viewer = 0, turn = viewer, played = 4, phase = "playing", looks = LOOKS, hint }: { readonly viewer?: 0 | 2; readonly phase?: "bidding" | "playing"; readonly turn?: 0 | 1 | 2; readonly played?: number; readonly looks?: readonly PublicLoadout[]; readonly hint?: string } = {}) {
  const person = (seat: 0 | 1 | 2 | 3) => ({ kind: "user" as const, publicKey: keyOf(`u-${seat}`), displayName: `P${seat}`, avatar: "avatar-07", control: "player" as const, presence: "online" as const, loadout: looks[seat]! });
  const currentTrick = [
    { playerIndex: 2, tile: { side1: 5, side2: 2 }, declaredNumber: 5 },
    { playerIndex: 3, tile: { side1: 1, side2: 1 } },
    { playerIndex: 0, tile: { side1: 5, side2: 5 } },
    { playerIndex: 1, tile: { side1: 5, side2: 4 } }
  ].slice(0, played);
  const view = cupTableView(
    seatFrame({ seat: viewer, seats: seatsOf({ 0: person(0), 1: person(1), 2: person(2), 3: person(3) }), game: { phase, currentPlayerIndex: turn, turnId: "t1", currentTrick, ...(played > 0 ? { leadTile: currentTrick[0]!.tile, requiredNumber: 5 } : {}) } }),
    { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }
  );
  const advice: MpHint | undefined = hint === undefined ? undefined : { hintsRemaining: 1, hintComputing: false, recommendedTileKey: hint, recommendedDeclaredNumber: undefined, hintEnabled: true, useHint: vi.fn() };
  return <MpPlayStage audio={audio} labels={labels} table={view} errorToast={null} hint={advice} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />;
}

describe.each(DEVICES)("at a table with others, on %s", (_, portrait) => {
  beforeEach(() => {
    phone.portrait = portrait;
  });

  it.each([[0, "jade"], [2, "gold"]] as const)("a tile in the trick is made of what its player chose; seen from seat %i the hand is of %s", (viewer, own) => {
    render(table({ viewer }));
    expect(made(TRICK)).toEqual(["gold", "marble", "jade", "walnut"]);
    expect(made(HAND)).toEqual(Array.from({ length: 7 }, () => own));
  });

  it("nobody else's tile changes with one player's choice", () => {
    render(table({ looks: [{}, { material: "mat.crystal" }, { material: "mat.of-tomorrow" }, {}] }));
    expect(made(TRICK)).toEqual([STANDARD, STANDARD, STANDARD, "crystal"]);
    expect(made(HAND)).toEqual(Array.from({ length: 7 }, () => STANDARD));
  });

  it("a material that nobody can buy is a tile's as the store's are, and light lives in its tiles alone, other in each", () => {
    render(table({ looks: [{ material: "reward.mat.living-crystal" }, { material: "mat.crystal" }, { material: "reward.mat.of-tomorrow" }, { material: "reward.plate.crystal" }] }));
    expect(made(TRICK)).toEqual([STANDARD, STANDARD, "living-crystal", "crystal"]);
    expect(made(HAND)).toEqual(Array.from({ length: 7 }, () => "living-crystal"));
    const lights = tiles(`${TRICK}, ${HAND}`).map((tile) => [...tile.querySelectorAll<HTMLElement>(".livingCloud")].map(({ style }) => style.transform).join());
    expect(lights.filter((light) => light !== "")).toHaveLength(8);
    expect(new Set(lights).size).toBe(9);
  });

  it("the hand waits for its turn in what it is made of, and on it a tile that may not be played goes grey", () => {
    render(table({ turn: 1 }));
    expect(states()).toEqual(["wait"]);
    cleanup();
    render(table({ played: 1 }));
    expect(states()).toContain("off");
    expect(states()).not.toContain("wait");
  });

  it("the hand waits also while its player bids: they read it then, and no tile is any worse than another", () => {
    render(table({ phase: "bidding", played: 0 }));
    expect(document.querySelector(".bidDialog")).not.toBeNull();
    expect(states()).toEqual(["wait"]);
  });

  it("a standard hand looks the same while it waits as a tile that may not be played", () => {
    render(table({ turn: 1, looks: [{}, {}, {}, {}] }));
    expect(new Set(tiles(HAND).map((tile) => tile.className))).toEqual(new Set(["dominoTile disabledTile"]));
  });

  it.each([["an ace", "6-6", "ace pick"], ["a trump", "1-6", "trump pick"]])("%s that is advised stands out and is still seen to be one", (_name, hint, state) => {
    render(table({ played: 0, hint }));
    expect(tiles(".recommended .dominoTile").map((tile) => tile.dataset.st)).toEqual([state]);
    expect(tiles(HAND).filter((tile) => tile.dataset.st?.includes("pick"))).toHaveLength(1);
  });
});

describe.each(DEVICES)("against bots, on %s", (_, portrait) => {
  const human = { avatarUrl: null, displayName: "Tester", title: null };
  const press = async (selector: string) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find((each) => !each.disabled && each.closest("[inert]") === null);
    if (button) act(() => button.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(250)));
  };

  it("the player's hand, their tile in the trick and the one advised are made of what they chose, and no bot's is", async () => {
    phone.portrait = portrait;
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ owned: ["bot.sage.apprentice"] })));
    render(
      <LoadoutContext.Provider value={{ material: "mat.jade" }}>
        <DominoPokerGame audio={audio} difficulty="medium" humanProfile={human} isAuthed getToken={() => "token-1"} labels={labels} numberOfRounds={2} onExitToLobby={vi.fn()} />
      </LoadoutContext.Provider>
    );
    expect(made(HAND)).toEqual(Array.from({ length: 7 }, () => "jade"));

    const playable = ".humanTileButton.valid, .mpmHandTile.valid";
    const whileBidding = new Set<string | undefined>();
    for (let step = 0; step < 100 && tiles(playable).length === 0; step += 1) {
      if (tiles(".bidDialog").length > 0) states().forEach((state) => whileBidding.add(state));
      await press(".bidDialog .bidButton");
    }
    expect([...whileBidding]).toEqual(["wait"]);
    await press(".hintButton, .mpmHintButton");
    expect(tiles(".recommended .dominoTile").map((tile) => tile.dataset.st?.split(" ").at(-1))).toEqual(["pick"]);

    const before = tiles(TRICK).length;
    await press(playable);
    if (tiles(TRICK).length === before) await press(".numberDialog .numberChoices button");
    const trick = made(TRICK);
    expect(trick[before]).toBe("jade");
    expect(trick.filter((material) => material === "jade")).toEqual(["jade"]);
  });
});

describe("the switch that shows all tiles the same", () => {
  const settings = <TableSettingsPanel locale="en" onClick={vi.fn()} />;

  it.each(DEVICES)("changes an open table at once, the viewer's own tiles too, and back again (%s)", (_, portrait) => {
    phone.portrait = portrait;
    render(<>{settings}{table()}</>);
    const backs = () => tiles(".hiddenTile img").length;
    const worn = backs();
    fireEvent.click(theSwitch());
    expect(new Set(made(`${TRICK}, ${HAND}`))).toEqual(new Set([STANDARD]));
    // It is about what tiles are made of, not about their backs.
    expect(backs()).toBe(worn);
    fireEvent.click(theSwitch());
    expect(made(TRICK)).toEqual(["gold", "marble", "jade", "walnut"]);
  });

  it("is off until it is chosen, and is kept on this device", () => {
    render(settings);
    expect(theSwitch().checked).toBe(false);
    fireEvent.click(theSwitch());
    expect(theSwitch().checked).toBe(true);
    expect(localStorage.getItem(KEY)).toBe("on");
  });

  it("is followed from another tab", () => {
    render(table());
    localStorage.setItem(KEY, "on");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY })));
    expect(new Set(made(TRICK))).toEqual(new Set([STANDARD]));
  });

  it("works where the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<>{settings}{table()}</>);
    fireEvent.click(theSwitch());
    expect(theSwitch().checked).toBe(true);
    expect(new Set(made(TRICK))).toEqual(new Set([STANDARD]));
  });
});
