// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicTable } from "../../../components/classic/ClassicTable";
import { ClassicRoomsScreen, type ClassicAccount } from "../../../components/classic/rooms/ClassicRoomsScreen";
import { spStep, type SpAction, type SpMatch } from "../../../lib/classic/spMatch";
import { DESKTOP, FIVES_DESKTOP, phonePlaces } from "../../../lib/classic/tableLayout";
import { classicTexts } from "../../../lib/classic/texts";
import { TUTORIAL_USED_KEY } from "../../../lib/classic/tutorial/firstMatch";
import { CLASSIC_CONFIG, type MatchState } from "@domino-poker/core/classic";

import { HINT_MS, HINT_SETTLE_MS } from "../../../lib/classic/tutorial/hints";
import { getAppStrings, type Locale } from "../../../lib/i18n";
import { LiveConnectionProvider } from "../../../lib/live/LiveConnection";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { fakeConnection } from "../../live/fakeServer";
import { blocking, goingOut, humanToPlay, tile } from "../fixtures";
import { fivesTurn } from "./fivesTable";
import { bot, eventFrame, human, listFrame, outResult, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "../rooms/frames";

/**
 * The first game's hints as the player meets them at the two tables: against
 * the computer and in a room. A table opened in a browser with no note of a
 * first match is a first match; the hints' own code comes a moment after the
 * table (it is loaded only for such a table), so the tests wait for it.
 */

const audio = { play: () => undefined } as unknown as AudioSettings;
const labels = getAppStrings("en");

const PLAY = "Tap a lit tile to play it: one of its numbers matches an end of the line.";
const CHOOSE = "This tile fits both ends of the line. Tap the end where it should go.";
const PASS = "None of your tiles fits, so the game passes for you. There is no pile to draw from.";
const WON = "Whoever plays their last tile wins the round and scores the dots left in the other hands.";
const BLOCKED = "When nobody can play, the hand with the fewest dots wins the round. A tie scores nothing.";
const TARGET = "Points add up from round to round. The first to reach 100 wins the game.";
const CLOCK = "A turn lasts 20 seconds. After that, the game plays a tile for you.";

function Table<State extends MatchState>({ initial, locale = "en" }: { initial: SpMatch<State>; locale?: Locale }) {
  const [match, act] = useReducer(spStep<State>, initial);
  return (
    <ClassicTable
      match={match}
      act={act}
      me={{ name: "You", avatarUrl: null, title: null }}
      player={{ kind: "guest" }}
      t={classicTexts(locale)}
      labels={labels}
      locale={locale}
      audio={audio}
      onPlayAgain={() => undefined}
      onLeave={() => undefined}
    />
  );
}

const play = (match: SpMatch, ...actions: SpAction[]) => actions.reduce(spStep, match);
const inRound = (match: SpMatch, round: number): SpMatch => ({ ...match, game: { ...match.game, round } });
const first = (match: SpMatch) => inRound(match, 1);
const click = (name: string) => act(() => fireEvent.click(screen.getByRole("button", { name })));
/** Time passes, and what was waiting on it (the hints' code, a timer) is done. */
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const hint = () => document.querySelector<HTMLElement>(".classicHint");
const hintText = () => document.querySelector(".classicHintText")?.textContent ?? null;
/** The hint on the table, once its code has come. */
const shown = async () => {
  await vi.waitFor(() => expect(hint()).not.toBeNull());
  return hintText();
};
const px = (length: string) => Number.parseFloat(length);
const used = () => window.localStorage.getItem(TUTORIAL_USED_KEY) !== null;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // A computer's window that asks for less motion: a hint comes and goes at once.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the first match against the computer", () => {
  it("says on the player's first turn which tiles can be played and why, politely, with one way to skip", async () => {
    render(<Table initial={first(humanToPlay())} />);
    expect(await shown()).toBe(PLAY);
    expect(hint()!.closest("[aria-live]")!.getAttribute("aria-live")).toBe("polite");
    expect(screen.getAllByRole("button", { name: "Skip tutorial" })).toHaveLength(1);
    expect(used()).toBe(true);
  });

  it("stands in the table's own place for a hint, and takes no focus from the hand", async () => {
    render(<Table initial={first(humanToPlay())} />);
    screen.getByRole("button", { name: "Play 5-6" }).focus();
    await shown();
    const { x, y, w, h } = DESKTOP.hint.play;
    expect(px(hint()!.style.left)).toBeCloseTo(x, 3);
    expect(px(hint()!.style.top)).toBeCloseTo(y, 3);
    expect(px(hint()!.style.width)).toBeCloseTo(w, 3);
    expect(px(hint()!.style.maxHeight)).toBeCloseTo(h, 3);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play 5-6" }));
  });

  it("goes when the player has played, and the table goes on as ever", async () => {
    render(<Table initial={first(humanToPlay())} />);
    await shown();
    click("Play 5-6");
    expect(hint()).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip tutorial" })).toBeNull();
    expect(screen.queryByText("Your turn")).toBeNull();
  });

  it("explains the choice of an end when the tile tapped fits both, and goes when the end is chosen", async () => {
    render(<Table initial={first(humanToPlay())} />);
    await shown();
    click("Play 3-5");
    expect(await shown()).toBe(CHOOSE);
    click("Place at the left end");
    expect(hint()).toBeNull();
  });

  it("draws nothing for a moment that only flickers by, and keeps its hint for the next such moment", async () => {
    render(<Table initial={first(humanToPlay())} />);
    await shown();
    // A tile that fits both ends is tapped, and put back before the choice could be read about.
    click("Play 3-5");
    expect(hint()).toBeNull();
    await wait(HINT_SETTLE_MS / 4);
    expect(hint()).toBeNull();
    click("Play 3-5");
    await wait(2 * HINT_SETTLE_MS);
    expect(hint()).toBeNull();
    // Tapped again and held: now the hint comes, a moment after the choice is asked.
    click("Play 3-5");
    await wait(HINT_SETTLE_MS / 2);
    expect(hint()).toBeNull();
    await wait(HINT_SETTLE_MS);
    expect(hintText()).toBe(CHOOSE);
  });

  it("goes by itself when its time is up, with the turn still the player's", async () => {
    render(<Table initial={first(humanToPlay())} />);
    await shown();
    // The page's clock runs on while the test waits, so the moment is met with a margin.
    await wait(HINT_MS - 1_000);
    expect(hintText()).toBe(PLAY);
    await wait(1_000);
    expect(hint()).toBeNull();
    expect(screen.getByText("Your turn")).toBeTruthy();
  });

  it("explains a pass when the player's turn is passed", async () => {
    render(<Table initial={{ ...first(humanToPlay()), beat: { kind: "pass", seats: [0] } }} />);
    expect(await shown()).toBe(PASS);
  });

  it("explains where the points come from when someone has gone out, beside the result and its button", async () => {
    render(<Table initial={play(first(goingOut([0, 0, 0, 0])), { type: "tap", tile: tile(5, 6) })} />);
    expect(await shown()).toBe(WON);
    expect(screen.getByText("4 + 8 + 1 = 13")).toBeTruthy();
    click("Next round");
    expect(hintText()).not.toBe(WON);
  });

  it("explains a blocked round", async () => {
    render(<Table initial={play(first(blocking([tile(2, 2)])), { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(4).fill({ type: "passShown" }))} />);
    expect(await shown()).toBe(BLOCKED);
  });

  it("says what the game is played to in a later round, with the points the table has", async () => {
    render(<Table initial={play(inRound(humanToPlay(), 2), { type: "tap", tile: tile(5, 6) })} />);
    expect(await shown()).toBe(TARGET);
  });

  it("is ended for good by \"Skip tutorial\": no hint comes at the next moment either", async () => {
    render(<Table initial={first(humanToPlay())} />);
    await shown();
    click("Skip tutorial");
    expect(hint()).toBeNull();
    click("Play 3-5");
    expect(screen.getByText("Choose an end")).toBeTruthy();
    await wait(50);
    expect(hint()).toBeNull();
    expect(document.querySelector(".classicTutorial")).toBeNull();
  });

  it("shows no hint under the match's result", async () => {
    render(<Table initial={play(first(goingOut([95, 30, 0, 30])), { type: "tap", tile: tile(5, 6) })} />);
    await shown();
    click("See the result");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(hint()).toBeNull();
  });

  it("speaks the player's language", async () => {
    render(<Table initial={first(humanToPlay())} locale="lv" />);
    expect(await shown()).toBe("Pieskaries izgaismotam kauliņam, lai to noliktu: viens no tā skaitļiem sakrīt ar virknes galu.");
    expect(hint()!.getAttribute("lang")).toBe("lv");
    expect(screen.getByRole("button", { name: "Izlaist pamācību" })).toBeTruthy();
  });

  it("stands beside the player's seat on a phone: right of it during play, left of it beside a round's result", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    const places = phonePlaces(390, 844);
    const playing = render(<Table initial={first(humanToPlay())} />);
    await shown();
    expect(px(hint()!.style.left)).toBeCloseTo(places.hint.play.x, 3);
    playing.unmount();
    window.localStorage.clear();
    render(<Table initial={play(first(goingOut([0, 0, 0, 0])), { type: "tap", tile: tile(5, 6) })} />);
    await shown();
    expect(px(hint()!.style.left)).toBeCloseTo(places.hint.result.x, 3);
  });
});

describe("the first match of All Fives against the computer", () => {
  // Who has played Classic is new to the points all the same.
  beforeEach(() => window.localStorage.setItem(TUTORIAL_USED_KEY, "used"));

  it("says what the points at a tile are, under them, and then what the tile played has brought about", async () => {
    render(<Table initial={fivesTurn()} />);
    expect(await shown()).toBe("+5 at a tile is what it scores if you play it now.");
    expect(px(hint()!.style.top)).toBe(FIVES_DESKTOP.hint.play.y);
    click("Play 3-5");
    expect(await shown()).toBe("The first double has a tile on both sides now, so two more arms are open: play there too.");
  });

  it("says how the hands left score beside a round's result, and is ended by \"Skip tutorial\"", async () => {
    render(<Table initial={spStep(fivesTurn({ hand: [tile(3, 5)] }), { type: "tap", tile: tile(3, 5) })} />);
    expect(await shown()).toBe("Whoever goes out scores the dots left in the other hands, to the nearest 5.");
    click("Skip tutorial");
    click("Next round");
    await wait(2 * HINT_SETTLE_MS);
    expect(document.querySelector(".classicTutorial")).toBeNull();
  });

  it("speaks the player's language", async () => {
    render(<Table initial={fivesTurn()} locale="lv" />);
    expect(await shown()).toBe("+5 pie kauliņa rāda, cik punktu iegūsi, ja to liksi tagad.");
  });

  it("is not in the second match", async () => {
    render(<Table initial={fivesTurn()} />).unmount();
    render(<Table initial={fivesTurn()} />);
    await wait(2 * HINT_SETTLE_MS);
    expect(document.querySelector(".classicTutorial")).toBeNull();
  });
});

describe("the second match", () => {
  it("has no hint and nothing of the tutorial on its table", async () => {
    render(<Table initial={first(humanToPlay())} />).unmount();
    render(<Table initial={first(humanToPlay())} />);
    await wait(50);
    expect(screen.getByText("Your turn")).toBeTruthy();
    expect(hint()).toBeNull();
    expect(document.querySelector(".classicTutorial")).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip tutorial" })).toBeNull();
  });
});

describe("the first match at a room's table", () => {
  const guest: ClassicAccount = { identity: "guest", guest: true, player: { kind: "guest" }, balance: null, refresh: () => undefined };
  const seats = [human("Anna"), human("Ben"), bot, bot] as const;

  function room(account: ClassicAccount = guest) {
    const world = fakeConnection();
    render(
      <LiveConnectionProvider connection={world.connection} token="token-1">
        <ClassicRoomsScreen account={account} labels={labels} locale="en" audio={audio} onExit={() => undefined} />
      </LiveConnectionProvider>
    );
    const socket = world.last();
    act(() => socket.up());
    return { emit: (frame: object) => act(() => socket.emit(frame)), socket };
  }

  beforeEach(() => vi.setSystemTime(10_000));

  it("waits through the seats and the countdown, unused, and starts with the match", async () => {
    const { emit } = room();
    emit(roomFrame({ state: "COUNTDOWN", seats: [...seats], startsAt: 20_000 }, 0));
    await wait(50);
    expect(hint()).toBeNull();
    expect(used()).toBe(false);
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    expect(await shown()).toBe(PLAY);
    expect(used()).toBe(true);
  });

  it("explains the turn's clock once the hint on playing has had its time, while the clock runs on", async () => {
    const { emit } = room();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    await shown();
    await wait(HINT_MS);
    expect(hint()).toBeNull();
    expect(await shown()).toBe(CLOCK);
    expect(screen.getByRole("timer", { name: /^Seconds left: \d+$/u })).toBeTruthy();
  });

  it("sends the player's tile as ever with a hint on the table", async () => {
    const { emit, socket } = room();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    await shown();
    click("Play 6-3");
    expect(socket.sent.filter((frame) => frame.type === "CLASSIC_PLAY")).toHaveLength(1);
    expect(hint()).toBeNull();
  });

  it("explains the round's points beside its result", async () => {
    const { emit } = room();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(roundOverTable()));
    expect(await shown()).toBe(WON);
  });

  it("explains a blocked round once its last passes have been shown, though its result is on the table for an instant before them", async () => {
    const { emit } = room();
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    await shown();
    // The round's last frame comes between two ticks of the table's clock, with two passes still to be shown:
    // until the next tick the table shows the result already, then the passes one after another, then the result.
    vi.setSystemTime(Date.now() + 100);
    const result = { ...outResult, kind: "blocked" as const, hands: [outResult.hands[0], [{ side1: 0, side2: 0 }], outResult.hands[2], outResult.hands[3]] as const };
    const table = roundOverTable({ phase: { kind: "roundOver", result, nextLead: 1 }, gains: [{ round: 1, kind: "blocked", seat: 1, gain: 19 }], nextRoundAt: 30_000 });
    emit(
      eventFrame(
        [
          { type: "PASSED", seat: 2 },
          { type: "PASSED", seat: 3 }
        ],
        table,
        0,
        Date.now()
      )
    );
    expect(screen.getByText("Blocked")).toBeTruthy();
    expect(hint()).toBeNull();
    await wait(CLASSIC_CONFIG.passPauseMs);
    expect(screen.queryByText("Blocked")).toBeNull();
    expect(hint()).toBeNull();
    await wait(CLASSIC_CONFIG.passPauseMs);
    expect(await shown()).toBe(BLOCKED);
    expect(screen.getByText("Blocked")).toBeTruthy();
  });

  it("shows one who watches no hint, and leaves the tutorial for their own first match", async () => {
    const { emit } = room();
    emit(listFrame([summary({ state: "PLAYING", seats: [...seats] })]));
    click("Watch");
    const { hand: _hand, ...noHand } = playingTable().phase as Extract<ReturnType<typeof playingTable>["phase"], { kind: "playing" }>;
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, null));
    emit(stateFrame(playingTable({}, { ...noHand }), null));
    await wait(50);
    expect(screen.getByText("You are watching")).toBeTruthy();
    expect(hint()).toBeNull();
    expect(document.querySelector(".classicTutorial")).toBeNull();
    expect(used()).toBe(false);
  });

  it("shows an account that has Classic games no hint, on a browser new to it", async () => {
    const stats = { games: 4, wins: 1, winRate: 0.25, points: 310, roundsWon: 9, places: [1, 1, 1, 1], rated: { games: 0, wins: 0 } };
    const fetched = vi.fn(async (_url: string) => new Response(JSON.stringify(stats), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetched);
    const { emit } = room({ identity: "token-anna", guest: false, player: { kind: "account", id: "u-anna", token: "token-anna" }, balance: 500, refresh: () => undefined });
    emit(roomFrame({ state: "PLAYING", seats: [...seats] }, 0));
    emit(stateFrame(playingTable()));
    await wait(50);
    expect(new URL(String(fetched.mock.calls[0]![0])).pathname).toBe("/classic/stats/me");
    expect(screen.getByText("Your turn")).toBeTruthy();
    expect(hint()).toBeNull();
    expect(used()).toBe(true);
  });
});
