// @vitest-environment happy-dom
// A game against the bosses from its first bid to its results: each boss sits at a seat of its
// own under its own name, with its face and its things, and plays in its own way. A plain game,
// the hardest too, knows nothing of them.
import type { GameState } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { DominoPokerGame } from "../../components/DominoPokerGame";
import type { BotBehaviorChoice } from "../../lib/bot/difficulty";
import { safetyMove } from "../../lib/bot/liveness";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { setUniformTiles } from "../../lib/uniformTiles";
import type { AudioSettings } from "../../lib/useAudioSettings";
import type { BossMatch } from "../../lib/boss/bosses";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
const asked = vi.hoisted(() => new Map<number, unknown>());
vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number, _level: string, behavior?: BotBehaviorChoice) => {
    asked.set(seat, behavior?.objective);
    return safetyMove(state.players[seat]!, state);
  }
}));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const DEVICES = [["a computer", false], ["a phone", true]] as const;
const AVATARS = ".playerProfileWrap, .mpmProfileWrap";
const NAMES = { en: ["The Architect", "The Warden", "The Raider"], lv: ["Arhitekts", "Uzraugs", "Sirotājs"] } as const;
const FACES = ["architect", "warden", "raider"].map((name) => `/assets/shop/boss/${name}-face.webp`);

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const leave = vi.fn();
const game = ({ boss = true, kind = "weekly", exitWarning, locale = "en", avatarUrl = "/me.svg" }: { boss?: boolean; kind?: BossMatch["kind"]; exitWarning?: string; locale?: Locale; avatarUrl?: string | null } = {}) => (
  <DominoPokerGame
    audio={audio}
    difficulty="epic"
    {...(boss ? { bossMatch: { kind } } : {})}
    {...(exitWarning === undefined ? {} : { exitWarning, outcome: <p className="testOutcome">+5 boss points</p> })}
    humanProfile={{ avatarUrl, displayName: "Tester", title: null }}
    labels={getAppStrings(locale)}
    numberOfRounds={2}
    onExitToLobby={leave}
  />
);

/** What a seat's avatar shows: who sits there, and the picture in the circle. */
const seated = () =>
  all(AVATARS).map((avatar) => ({
    name: avatar.querySelector(".profileName")?.textContent ?? avatar.querySelector("[aria-label]")!.getAttribute("aria-label"),
    face: avatar.querySelector(".profileAvatarImage, .mpmProfileAvatar")?.getAttribute("src"),
    frame: /frame\/([a-z-]+?)(?:-192)?\.webp/u.exec(avatar.querySelector(".frameImg")?.getAttribute("src") ?? "")?.[1],
    title: avatar.querySelector(".profileTitle, .mpmProfileTitle")?.textContent
  }));

/** Everything the page says, seen or only read out. */
const said = () => [document.body.textContent, ...all("[aria-label], [title]").flatMap((one) => [one.getAttribute("aria-label"), one.getAttribute("title")])].join("\n");

/** Answers whatever the game asks of the player, and looks at the page at each step. */
async function playUntil(done: () => boolean, look: () => void = () => undefined): Promise<void> {
  for (let step = 0; step < 1_600 && !done(); step += 1) {
    const offered = [...all(".bidDialog .bidButton, .numberDialog .numberChoices button, .primaryButton"), ...all(".humanTileButton.valid, .mpmHandTile.valid")] as HTMLButtonElement[];
    const button = offered.find((one) => !one.disabled && one.closest("[inert]") === null);
    if (button) act(() => button.click());
    await wait(250);
    look();
  }
  expect(done(), "the game came so far").toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers();
  // The faces' moving pictures do not come: the still ones stay.
  vi.stubGlobal("fetch", async () => ({ ok: false }));
  vi.spyOn(Math, "random").mockImplementation(mulberry32(20261218));
});
afterEach(() => {
  cleanup();
  asked.clear();
  leave.mockReset();
  phone.portrait = false;
  setUniformTiles(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(DEVICES)("on %s", (_, portrait) => {
  beforeEach(() => void (phone.portrait = portrait));

  it.each(["en", "lv"] as const)("each boss sits at its own seat with its name (%s), its face, its frame and no title", (locale) => {
    render(game({ locale }));
    const [architect, warden, raider] = NAMES[locale];
    const seats = [
      { name: "Tester", face: "/me.svg", frame: undefined, title: undefined },
      { name: architect, face: FACES[0], frame: "astrolabe", title: undefined },
      { name: warden, face: FACES[1], frame: "clockwork", title: undefined },
      { name: raider, face: FACES[2], frame: "molten-obsidian", title: undefined }
    ];
    const byName = (a: { name: string | null }, b: { name: string | null }) => a.name!.localeCompare(b.name!);
    expect(seated().sort(byName)).toEqual(seats.sort(byName));
  });

  it("they are called by their names all through the game, and each is asked to play its own way", async () => {
    render(game());
    const told = { points: new Set<string>(), trick: new Set<string>(), round: new Set<string>() };
    await playUntil(
      () => all(".finalScores").length > 0,
      () => {
        expect(said()).not.toMatch(/\bAI \d/u);
        for (const name of all(".scorePlayerName, .mpmSummaryName")) told.points.add(name.textContent!);
        for (const name of all(".playedName")) told.trick.add(name.textContent!);
        for (const name of all(".summaryDialog td:first-child, .summaryScores dt")) told.round.add(name.textContent!);
      }
    );
    const everyone = ["Tester", ...NAMES.en].sort();
    expect([...told.points].sort()).toEqual(everyone);
    expect([...told.round].sort()).toEqual(everyone);
    // A phone writes no names on a trick.
    expect([...told.trick].sort()).toEqual(portrait ? [] : everyone);
    expect(all(".finalScores dt").map((name) => name.textContent).sort()).toEqual(everyone);
    expect([...asked].sort()).toEqual([[1, "inclusion"], [2, "denyHuman"], [3, "aggressiveVsHuman"]]);
  }, 30_000);

  it("the results of a round and of the game show each player's face beside the name, with a ring of the frame's colour", async () => {
    render(game());
    const facesIn = (rows: string) => all(rows).map((row) => [row.querySelector(".resultFace")?.getAttribute("src"), row.querySelector<HTMLElement>(".resultFace")?.style.borderColor !== ""]);
    await playUntil(() => all(".summaryDialog tbody tr").length > 0);
    expect(facesIn(".summaryDialog tbody tr")).toEqual([["/me.svg", false], ...FACES.map((face) => [face, true])]);
    await playUntil(() => all(".finalScores").length > 0);
    const byName = new Map(all(".finalScores > div").map((row) => [row.querySelector("dt")!.textContent, row.querySelector(".resultFace")?.getAttribute("src")]));
    expect(byName).toEqual(new Map([...byName.keys()].map((name) => [name, name === "Tester" ? "/me.svg" : FACES[NAMES.en.findIndex((boss) => boss === name)]])));
  }, 30_000);

  it("their tiles are made of what they chose, relics all, and are standard ones for who sees all tiles the same", async () => {
    render(game());
    const trick = ".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile";
    await playUntil(() => all(trick).length === 4);
    const materials = () => all(trick).map((tile) => tile.dataset.mat).filter((material) => material !== undefined).sort();
    expect(materials()).toEqual(["gold", "marble", "obsidian"]);
    expect(all(trick).filter((tile) => tile.dataset.vault === "3")).toHaveLength(3);
    act(() => setUniformTiles(true));
    expect(materials()).toEqual([]);
    expect(seated().map(({ face }) => face)).toEqual(expect.arrayContaining(FACES));
  });

  it("a plain game of the hardest bots has none of it: no boss's name or face, no way of playing of their own", async () => {
    render(game({ boss: false }));
    expect(seated().map(({ name }) => name).sort()).toEqual(["AI 1", "AI 2", "AI 3", "Tester"]);
    await playUntil(() => all(".finalScores").length > 0, () => expect(said()).not.toMatch(/Architect|Warden|Raider/u));
    expect(all("img").filter((image) => image.getAttribute("src")?.includes("/boss/"))).toEqual([]);
    expect(all(".resultFace")).toEqual([]);
    expect(new Set(asked.values())).toEqual(new Set([undefined]));
  }, 30_000);
});

describe("the browser's Back", () => {
  const EXIT = ".exitDialog";
  /** Back takes away the game's own entry in the history. */
  const back = () =>
    act(() => {
      window.history.replaceState(null, "", "/#boss-arena");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
  const press = (name: string) => act(() => all(`${EXIT} button`).find((button) => button.textContent === name)!.click());
  const t = getAppStrings("en");
  let forward: MockInstance<() => void>;

  beforeEach(() => {
    window.history.replaceState({ bossGame: true }, "", "/#boss-arena");
    forward = vi.spyOn(window.history, "forward").mockImplementation(() => {
      window.history.replaceState({ bossGame: true }, "", "/#boss-arena");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("asks in a boss game as the exit button does, as often as it is pressed; to stay changes nothing", async () => {
    render(game());
    const before = said();
    for (const presses of [1, 2]) {
      for (let at = 0; at < presses; at += 1) back();
      expect(all(EXIT)).toHaveLength(1);
      press(t.cancel);
      await wait(0);
      expect(leave).not.toHaveBeenCalled();
      expect(window.history.state).toEqual({ bossGame: true });
    }
    await wait(400);
    expect(said()).toBe(before);
    back();
    press(t.exit);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("leaves at once when the game is over", async () => {
    render(game());
    await playUntil(() => all(".finalScores").length > 0);
    back();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(forward).not.toHaveBeenCalled();
    expect(all(EXIT)).toEqual([]);
  }, 30_000);

  it("is nothing to a plain game", () => {
    render(game({ boss: false }));
    back();
    expect(all(EXIT)).toEqual([]);
    expect(forward).not.toHaveBeenCalled();
  });
});

describe("a game on a ticket", () => {
  /** Whether the browser asks before the page goes. */
  const asksToClose = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("on an obsidian one all three attack, leaving says what it costs until the end, and the result says what it brought", async () => {
    render(game({ kind: "obsidian", exitWarning: "The ticket is lost." }));
    expect(asksToClose()).toBe(true);
    act(() => all(".exitButton")[0]!.click());
    expect(all(".exitDialog")[0]!.textContent).toContain("The ticket is lost.");
    act(() => all(".exitDialog button").find((button) => button.textContent === getAppStrings("en").cancel)!.click());
    await playUntil(() => all(".finalScores").length > 0);
    expect([...asked].sort()).toEqual([1, 2, 3].map((seat) => [seat, "aggressiveVsHuman"]));
    expect(all(".summaryDialog .testOutcome")).toHaveLength(1);
    expect(asksToClose()).toBe(false);
  }, 30_000);

  it("no other game asks before its page is closed", () => {
    render(game());
    expect(asksToClose()).toBe(false);
    act(() => all(".exitButton")[0]!.click());
    expect(all(".exitContent p")).toHaveLength(2);
  });
});

it("on a computer the bosses' hands lie under the backs they chose", () => {
  render(game());
  const backs = all(".hiddenTile img").map((image) => /back\/([a-z-]+)\.svg/u.exec(image.getAttribute("src")!)?.[1]);
  const seven = (back: string) => Array.from({ length: 7 }, () => back);
  expect(backs).toEqual([...seven("golden-filigree"), ...seven("obsidian-circuit"), ...seven("crimson-deco")]);
});
