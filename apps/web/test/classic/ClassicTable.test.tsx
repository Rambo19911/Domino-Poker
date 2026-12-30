// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useReducer } from "react";
import { botLoadout, titleName } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Person } from "../../components/classic/ClassicSeats";
import { ClassicTable } from "../../components/classic/ClassicTable";
import { spStep, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { classicTexts } from "../../lib/classic/texts";
import { markTutorialUsed } from "../../lib/classic/tutorial/firstMatch";
import { getAppStrings } from "../../lib/i18n";
import { setUniformTiles } from "../../lib/uniformTiles";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { blocking, fivesToPlay, goingOut, humanToPlay, midRound, placed, tile } from "./fixtures";

/**
 * The Classic table as the player uses it: tapping tiles, choosing an end, reading a
 * round's result and the match's places. The match is the step function's; time is
 * `useClassicSp`'s and is tested with the screen.
 */

const audio = { play: () => undefined } as unknown as AudioSettings;
const labels = getAppStrings("en");

function Table({
  initial,
  onLeave,
  onPlayAgain,
  me = { name: "You", avatarUrl: null, title: null }
}: {
  initial: SpMatch;
  onLeave?: () => void;
  onPlayAgain?: () => void;
  me?: Person;
}) {
  const [match, act] = useReducer(spStep, initial);
  return (
    <ClassicTable
      match={match}
      act={act}
      me={me}
      player={{ kind: "guest" }}
      t={classicTexts("en")}
      labels={labels}
      locale="en"
      audio={audio}
      onPlayAgain={onPlayAgain ?? (() => undefined)}
      onLeave={onLeave ?? (() => undefined)}
    />
  );
}

const play = (match: SpMatch, ...actions: SpAction[]) => actions.reduce(spStep, match);
const lineTiles = () => [...document.querySelectorAll(".classicLine .classicTile")].map((n) => n.getAttribute("data-tile"));
const seat = (n: number) => document.querySelector<HTMLElement>(`.classicSeat[data-seat="${n}"]`)!;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

// Each match here is the browser's first, whose bots are plain, unless a test says otherwise.
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ClassicTable: the seats", () => {
  it("seats a signed-in player under their own name, picture and title, and the bots as AI 1-3", () => {
    render(<Table initial={humanToPlay()} me={{ name: "Marta", avatarUrl: "/avatars/marta.webp", title: "Rookie" }} />);
    const mine = [...document.querySelectorAll<HTMLElement>(".classicProfile")].find((profile) => profile.closest(".classicSeat") === null)!;
    expect(within(mine).getByText("Marta")).toBeTruthy();
    expect(within(mine).getByText("Rookie")).toBeTruthy();
    expect(mine.querySelector("img")!.getAttribute("src")).toBe("/avatars/marta.webp");
    expect([1, 2, 3].map((n) => seat(n).querySelector(".profileName")!.textContent)).toEqual(["AI 1", "AI 2", "AI 3"]);
    expect(seat(1).querySelector("img")).toBeNull();
    // On a computer the bots' tiles lie face down as Domino Poker's do.
    expect(seat(2).querySelectorAll(".hiddenTile")).toHaveLength(2);
    expect(document.querySelector('.classicRow[data-seat="0"] .classicRowName')!.textContent).toBe("Marta");
  });
});

describe("ClassicTable: the frame the player wears", () => {
  const GOLD = { name: "Marta", avatarUrl: "/avatars/marta.webp", title: "Rookie", loadout: { frame: "frame.gold-casino" } };
  const mine = () => [...document.querySelectorAll<HTMLElement>(".classicProfile")].find((profile) => profile.closest(".classicSeat") === null)!;
  /** What is written on the player's avatar. */
  const written = () => [...mine().querySelector(".profileBottom")!.children].map((line) => line.textContent);

  it("is around the picture on a computer, with the name and the title over it, and on nobody else", () => {
    render(<Table initial={humanToPlay()} me={GOLD} />);
    expect([...document.querySelectorAll(".frameImg")].map((frame) => frame.getAttribute("src"))).toEqual(["/assets/shop/frame/gold-casino-192.webp"]);
    expect(mine().querySelector(".frameImg.turn")).not.toBeNull();
    expect(mine().querySelector(".playerProfile")!.textContent).toBe("");
    expect(written()).toEqual(["Marta", "Rookie"]);
  });

  it("is a ring of its colour on a phone, the player's own avatar too", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("portrait"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Table initial={humanToPlay()} me={GOLD} />);
    expect(document.querySelector(".classicPhone")).not.toBeNull();
    expect(document.querySelector(".frameImg")).toBeNull();
    expect(mine().querySelector<HTMLElement>(".playerProfile")!.style.borderColor).toBe("#e5b949");
  });

  it("leaves one line under the name: the round's points take the title's place, which without a frame stands with them", () => {
    const over = play(goingOut([0, 0, 0, 0]), { type: "tap", tile: tile(5, 6) });
    render(<Table initial={over} me={GOLD} />);
    expect(written()).toEqual(["Marta", expect.stringMatching(/^\+\d+$/u)]);
    cleanup();
    render(<Table initial={over} me={{ ...GOLD, loadout: undefined }} />);
    expect(written()).toEqual(["Marta", "Rookie", expect.stringMatching(/^\+\d+$/u)]);
  });
});

describe("ClassicTable: what the player's tiles are made of", () => {
  const ME = { name: "Marta", avatarUrl: null, title: null, loadout: { material: "mat.jade" } };
  /** Each tile of a part of the table, with what it is made of and its state. */
  const made = (selector: string) => [...document.querySelectorAll<HTMLElement>(`${selector} .classicTile`)].map((one) => `${one.dataset.tile} ${one.dataset.mat ?? "standard"} ${one.dataset.st ?? ""}`.trim());
  const HAND = ".classicHand";

  it("is seen in the hand on the player's turn: the tiles that fit as they are, one that does not greyed, the one picked still marked", () => {
    render(<Table initial={humanToPlay()} me={ME} />);
    expect(made(HAND)).toEqual(["0-0 jade off", "0-3 jade open", "3-5 jade open", "5-6 jade open"]);
    click("Play 3-5");
    expect(made(HAND)).toEqual(["0-0 jade off", "0-3 jade open", "3-5 jade pick", "5-6 jade open"]);
  });

  it("stays in the line on the tile the player lays, and the hand then waits in it; a tile that says nothing of who played it is a standard one", () => {
    render(<Table initial={humanToPlay()} me={ME} />);
    click("Play 5-6");
    expect(made(".classicLine")).toEqual(["3-1 standard", "1-5 standard", "5-6 jade open"]);
    expect(made(HAND)).toEqual(["0-0 jade wait", "0-3 jade wait", "3-5 jade wait"]);
  });

  it("is on the player's open hand at the round's end, and not on the bots' hands or tiles", () => {
    const line = [placed(3, 1, 1), placed(1, 5, 0)];
    const round = blocking([tile(2, 2)]);
    const { phase } = round.game;
    if (phase.kind !== "playing") throw new Error("expected a round in play");
    const over = play({ ...round, game: { ...round.game, phase: { ...phase, line: { tiles: line, first: 0 } } } }, { type: "tap", tile: tile(0, 3) }, ...Array.from({ length: 4 }, () => ({ type: "passShown" }) as SpAction));
    render(<Table initial={over} me={ME} />);
    expect(made(".classicLine")).toEqual(["0-3 jade open", "3-1 standard", "1-5 jade open"]);
    expect([...document.querySelectorAll<HTMLElement>(".classicOpen")].map((one) => `${one.dataset.tile} ${one.dataset.mat ?? "standard"}`).sort()).toEqual(["1-6 standard", "2-2 standard", "2-4 standard", "4-4 standard", "4-6 standard", "6-6 jade"]);
  });

  it("tells a screen reader the open ends at the line; the side panel has none", () => {
    render(<Table initial={humanToPlay()} me={ME} />);
    const told = screen.getByText("Play a 3 or a 5");
    expect(told.className).toBe("srOnly");
    expect(told.nextElementSibling?.className).toBe("classicLine");
    expect(document.querySelector(".classicPanel")!.textContent).not.toContain("Open ends");
  });

  it("is on no tile for a player who chose to see all tiles the same", () => {
    const { container } = render(<Table initial={humanToPlay()} me={ME} />);
    localStorage.clear();
    const plain = render(<Table initial={humanToPlay()} me={{ ...ME, loadout: undefined }} />).container.innerHTML;
    expect(container.innerHTML).not.toBe(plain);
    act(() => setUniformTiles(true));
    expect(container.innerHTML).toBe(plain);
    act(() => setUniformTiles(false));
  });
});

describe("ClassicTable: the title and the nameplate the player wears", () => {
  const ME = { name: "Marta", avatarUrl: "/avatars/marta.webp", title: "Rookie", loadout: { title: "title.cool-head", plate: "plate.steel" } };
  const mine = () => [...document.querySelectorAll<HTMLElement>(".classicProfile")].find((profile) => profile.closest(".classicSeat") === null)!;

  it.each([["computer", ""], ["phone", "portrait"]])("%s: the name stands on the plate, beside the circle, with the title chosen under it", (_, screenIs) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: screenIs !== "" && query.includes(screenIs), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Table initial={humanToPlay()} me={ME} />);
    expect(mine().querySelector(".playerProfile")!.textContent).toBe("");
    expect([...mine().querySelector(".nameLayer .profileBottom")!.children].map((line) => [line.textContent, (line as HTMLElement).dataset.plate])).toEqual([["Marta", "steel"], ["Cool Head", undefined]]);
    const listed = [...document.querySelectorAll<HTMLElement>(".classicRowName")];
    expect(listed.map((name) => [name.dataset.plate, name.classList.contains("plateStripe")])).toEqual([["steel", true], [undefined, false], [undefined, false], [undefined, false]]);
  });
});

describe("ClassicTable: what the bots wear", () => {
  const at = (level: SpMatch["settings"]["level"], seed = "match-1"): SpMatch => ({ ...humanToPlay(), settings: { level, target: 100, seed } });
  const framesAt = () => [1, 2, 3].map((n) => seat(n).querySelector(".frameImg")?.getAttribute("src"));
  const frame = (id: string | undefined) => `/assets/shop/frame/${id!.slice("frame.".length)}-192.webp`;

  it.each([["easy", "low"], ["normal", "low"], ["hard", "middle"]] as const)("against %s bots each wears the look of its match and seat: frame, title, back, and the stripe in the points", (level, tier) => {
    markTutorialUsed();
    render(<Table initial={at(level)} />);
    const looks = [1, 2, 3].map((n) => botLoadout("match-1", n, tier));
    expect(framesAt()).toEqual(looks.map((look) => frame(look.frame)));
    expect([1, 2, 3].map((n) => new Set([...seat(n).querySelectorAll(".hiddenTile img")].map((back) => back.getAttribute("src"))).size)).toEqual([1, 1, 1]);
    expect([1, 2, 3].map((n) => document.querySelector<HTMLElement>(`.classicRow[data-seat="${n}"] .classicRowName`)!.dataset.plate)).toEqual(looks.map((look) => look.plate?.slice("plate.".length)));
    // The player wears nothing here, and that stays so.
    expect(document.querySelector<HTMLElement>('.classicRow[data-seat="0"] .classicRowName')!.dataset.plate).toBeUndefined();
  });

  it("has a title on a computer and none on a phone, whose circles have no room for one: there it is a ring and a nameplate", () => {
    markTutorialUsed();
    const titles = () => [1, 2, 3].map((n) => seat(n).querySelector(".profileTitle")?.textContent);
    render(<Table initial={at("hard")} />);
    expect(titles()).toEqual([1, 2, 3].map((n) => titleName(botLoadout("match-1", n, "middle").title)));
    cleanup();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("portrait"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Table initial={at("hard")} me={{ name: "Marta", avatarUrl: null, title: null, loadout: { title: "title.cool-head" } }} />);
    expect(titles()).toEqual([undefined, undefined, undefined]);
    expect(screen.getByText("Cool Head")).toBeTruthy();
    expect([1, 2, 3].map((n) => seat(n).querySelector<HTMLElement>(".playerProfile")!.style.borderColor).filter((ring) => ring !== "")).toHaveLength(3);
    // The Store sells two nameplates at these prices: the third bot has none.
    expect(document.querySelectorAll(".classicSeat .nameLayer .plate")).toHaveLength(2);
  });

  it("stays the same as the match goes on, on the bots' open tiles too", () => {
    markTutorialUsed();
    const start = { ...goingOut([0, 0, 0, 0]), settings: at("hard").settings };
    render(<Table initial={start} />);
    const before = framesAt();
    click("Play 5-6");
    expect(framesAt()).toEqual(before);
    const open = [...seat(1).querySelectorAll<HTMLElement>(".classicOpen")].map((one) => `mat.${one.dataset.mat}`);
    expect(new Set(open)).toEqual(new Set([botLoadout("match-1", 1, "middle").material]));
  });

  it("is nothing in the browser's first match, whose hints they would draw the eye from, from its beginning to its end", () => {
    render(<Table initial={at("hard")} />);
    expect(framesAt()).toEqual([undefined, undefined, undefined]);
    click("Play 5-6");
    expect(framesAt()).toEqual([undefined, undefined, undefined]);
    expect(document.querySelectorAll(".classicSeat [data-mat], .classicSeat [data-plate]")).toHaveLength(0);
  });
});

describe("ClassicTable: the player's turn", () => {
  it("lights the tiles that fit an end and leaves the others unplayable", () => {
    render(<Table initial={humanToPlay()} />);
    expect(screen.getByRole("status").textContent).toBe("Your turn");
    for (const name of ["Play 3-5", "Play 0-3", "Play 5-6"]) {
      expect(screen.getByRole("button", { name }).className).toContain("can");
    }
    const none = screen.getByRole<HTMLButtonElement>("button", { name: "Play 0-0" });
    expect(none.disabled).toBe(true);
    expect(none.className).toContain("cant");
    expect(lineTiles()).toEqual(["3-1", "1-5"]);
  });

  it("puts a tile that fits one end there at once, and the turn goes to AI 1", () => {
    render(<Table initial={humanToPlay()} />);
    click("Play 5-6");
    expect(lineTiles()).toEqual(["3-1", "1-5", "5-6"]);
    expect(document.querySelector(".classicLine .last")?.getAttribute("data-tile")).toBe("5-6");
    expect(screen.queryByRole("button", { name: "Play 5-6" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(seat(1).querySelector(".playerProfile")!.className).toContain("active");
    // The panel says what the next player must match.
    expect(screen.getByText("Play a 3 or a 6")).toBeTruthy();
  });

  it("asks nothing when both ends show the same number, as after the opening 6-6: the tile goes down at once", () => {
    const afterOpening = midRound({
      hands: [[tile(3, 6), tile(0, 1)], [tile(1, 1)], [tile(2, 2)], [tile(4, 4)]],
      line: [placed(6, 6)],
      plays: ["left"]
    });
    render(<Table initial={afterOpening} />);
    click("Play 3-6");
    expect(lineTiles()).toEqual(["3-6", "6-6"]);
    expect(screen.queryByText("Choose an end")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Place at the/ })).toBeNull();
  });

  it("asks for the end when the tile fits both, and plays it at the end the player taps", () => {
    render(<Table initial={humanToPlay()} />);
    click("Play 3-5");
    expect(screen.getByRole("status").textContent).toBe("Choose an end");
    expect(screen.getByRole("button", { name: "Play 3-5" }).getAttribute("aria-pressed")).toBe("true");
    expect(lineTiles()).toEqual(["3-1", "1-5"]);
    click("Place at the right end");
    expect(lineTiles()).toEqual(["3-1", "1-5", "5-3"]);
    expect(screen.queryByRole("button", { name: "Place at the left end" })).toBeNull();
  });

  it("puts a picked tile back on a second tap, and plays it at the left end when chosen", () => {
    render(<Table initial={humanToPlay()} />);
    click("Play 3-5");
    click("Play 3-5");
    expect(screen.getByRole("status").textContent).toBe("Your turn");
    expect(screen.queryByRole("button", { name: "Place at the right end" })).toBeNull();
    click("Play 3-5");
    click("Place at the left end");
    expect(lineTiles()).toEqual(["5-3", "3-1", "1-5"]);
  });

  it("shows 'Pass' over each seat that cannot play", () => {
    render(<Table initial={humanToPlay()} />);
    click("Play 0-3");
    expect(within(seat(1)).getByText("Pass")).toBeTruthy();
    expect(within(seat(2)).queryByText("Pass")).toBeNull();
  });
});

describe("ClassicTable: the round's end", () => {
  it("opens every hand when the player goes out, and writes the gain as an addition", () => {
    render(<Table initial={goingOut([10, 0, 0, 0])} />);
    click("Play 5-6");
    expect(screen.getByRole("heading", { name: "You went out" })).toBeTruthy();
    expect(screen.getByText("4 + 8 + 1 = 13")).toBeTruthy();
    expect([...document.querySelectorAll(".classicOpen")].map((n) => n.getAttribute("data-tile"))).toEqual(["2-2", "4-4", "0-1"]);
    expect(within(seat(1)).getByLabelText("4 in hand").textContent).toBe("4");
    expect(within(seat(3)).getByLabelText("1 in hand").textContent).toBe("1");
    // The winner's points go up in the panel, with the gain beside them.
    const mine = document.querySelector('.classicRow[data-seat="0"]')!;
    expect(mine.querySelector(".classicTotal")!.textContent).toBe("23");
    expect(mine.querySelector("em")!.textContent).toBe("+13");
    expect(screen.getByText("Rounds so far")).toBeTruthy();
  });

  it("starts the next round when the player goes on", () => {
    render(<Table initial={goingOut([10, 0, 0, 0])} />);
    click("Play 5-6");
    click("Next round");
    expect(screen.queryByRole("heading", { name: "You went out" })).toBeNull();
    expect(screen.getByText("Round 4")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your turn");
    expect(lineTiles()).toEqual([]);
    expect(screen.getByText("Any tile starts the line")).toBeTruthy();
  });

  it.each([["computer", ""], ["phone", "portrait"]])("%s: while the last passes of a blocked round are shown its points and its row are not told; they come with the result", (_, screenIs) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: screenIs !== "" && query.includes(screenIs), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const told = (match: SpMatch) => {
      render(<Table initial={match} />);
      const words = (what: string) => [...document.querySelectorAll(`.classicPanel ${what}`)].map((one) => one.textContent);
      const seen = { points: words(".classicTotal"), gains: words(".classicRow em"), rounds: words("li > span:nth-child(2)"), result: document.querySelector(".classicVerdict h2")?.textContent };
      cleanup();
      return seen;
    };
    const start = blocking([tile(2, 2)]);
    const passed = (passes: number) => play({ ...start, game: { ...start.game, totals: [10, 20, 0, 0] } }, { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(passes).fill({ type: "passShown" }));
    for (const passes of [0, 1, 2, 3]) expect(told(passed(passes))).toEqual({ points: ["10", "20", "0", "0"], gains: ["", "", "", ""], rounds: [], result: undefined });
    expect(told(passed(4))).toEqual({ points: ["10", "63", "0", "0"], gains: ["", "+43", "", ""], rounds: ["Blocked: AI 1's hand was lowest"], result: "Blocked" });
  });

  it("says why a blocked round went to the lowest hand", () => {
    const over = play(blocking([tile(2, 2)]), { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(4).fill({ type: "passShown" }));
    render(<Table initial={over} />);
    expect(screen.getByRole("heading", { name: "Blocked" })).toBeTruthy();
    expect(screen.getByText("Nobody can play. Lowest hand wins: AI 1 with 4.")).toBeTruthy();
    expect(screen.getByText("12 + 18 + 13 = 43")).toBeTruthy();
  });

  it("says who shared the lowest hand when a blocked round has no winner", () => {
    const over = play(blocking([tile(2, 2), tile(2, 6)]), { type: "tap", tile: tile(0, 3) }, ...Array<SpAction>(4).fill({ type: "passShown" }));
    render(<Table initial={over} />);
    expect(screen.getByText("Nobody can play. Lowest hand is shared: You and AI 1 with 12. No points this round.")).toBeTruthy();
    expect(document.querySelector(".classicGain")).toBeNull();
  });
});

describe("ClassicTable: the match's end and leaving", () => {
  it("shows the last round, then the places, and plays again or goes back to the lobby", async () => {
    const onLeave = vi.fn();
    const onPlayAgain = vi.fn();
    render(<Table initial={goingOut([95, 30, 0, 30])} onLeave={onLeave} onPlayAgain={onPlayAgain} />);
    click("Play 5-6");
    expect(screen.queryByRole("dialog")).toBeNull();
    click("See the result");
    // The winner is shown before the places, once the last tile has been seen.
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }, { timeout: 3000 }));
    const dialog = document.querySelector<HTMLElement>(".classicResult")!;
    expect(within(dialog).getByText("You win!")).toBeTruthy();
    const rows = [...dialog.querySelectorAll(".finalScores > div")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]);
    expect(rows).toEqual([
      ["You", "108"],
      ["AI 1", "30"],
      ["AI 3", "30"],
      ["AI 2", "0"]
    ]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Play again" }));
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Back to lobby" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("asks before leaving a match that is not over", async () => {
    const onLeave = vi.fn();
    render(<Table initial={humanToPlay()} onLeave={onLeave} />);
    click("Exit");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(labels.exitGameConfirm)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: labels.cancel }));
    expect(onLeave).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    click("Exit");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: labels.exit }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe("ClassicTable: the buttons in the corner", () => {
  /** A computer's three, as they stand. */
  const corner = () => within(document.querySelector<HTMLElement>(".safeControls")!).getAllByRole("button").map((one) => one.getAttribute("aria-label"));

  it.each([
    ["Classic Domino", humanToPlay(), "Classic Domino rules", "All Fives rules"],
    ["All Fives", fivesToPlay(), "All Fives rules", "Classic Domino rules"]
  ] as const)("are sound, rules and exit at %s, whose own rules open over the table", (_, match, title, other) => {
    // Less motion: a dialog goes at once.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Table initial={match as SpMatch} />);
    expect(corner()).toEqual(["Sound settings", "Game rules", "Exit"]);
    click("Game rules");
    const rules = screen.getByRole("dialog", { name: title });
    expect(screen.queryByRole("dialog", { name: other })).toBeNull();
    fireEvent.click(within(rules).getByRole("button", { name: labels.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ClassicTable: an upright phone", () => {
  it("draws the phone table: the round's number, the leave button and the tiles counted", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    render(<Table initial={humanToPlay()} />);
    expect(document.querySelector("main")!.hasAttribute("data-phone")).toBe(true);
    expect(document.querySelector(".classicRoundNo")!.textContent).toBe("3");
    expect(document.querySelector(".classicPhone")!.getAttribute("style")).toContain("--k: 1");
    expect(within(seat(2)).getByText("2", { selector: ".classicCount" })).toBeTruthy();
    expect(seat(2).querySelectorAll(".classicBack")).toHaveLength(2);
    // Of a computer's three buttons it has the way out alone.
    expect(["Sound settings", "Game rules", "Exit"].map((name) => screen.queryAllByRole("button", { name }).length)).toEqual([0, 0, 1]);
    act(() => {
      click("Exit");
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
