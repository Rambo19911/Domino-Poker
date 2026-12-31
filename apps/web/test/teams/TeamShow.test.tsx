// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, CRYSTAL_LEVELS } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SCENES, TeamShow, type Scene } from "../../components/teams/TeamShow";
import { teamMessagesOf, teamTexts } from "../../lib/teams/texts";
import { after, endWorld, later, missing, pictures, picturesCome, startWorld, world } from "./filmKit";

/** The presentation for who is in no team: scenes that go round, words that go with the pictures, and what is there where nothing may move. */

const t = teamTexts("en");
const [crest, bank, crystal, bonuses, rank] = SCENES as readonly [Scene, Scene, Scene, Scene, Scene];
const SCENE = 3_900;
const LEAVES = 420;
const play = vi.fn();
const show = (scenes?: readonly Scene[]) => render(<TeamShow titleId="title" t={t} locale="en" playClick={play} {...(scenes === undefined ? {} : { scenes })} />);

/** Another scene, for a longer list. */
const another = (name: string, way: Scene["way"]): Scene => ({ ...crest, film: `/${name}.avif`, poster: `/${name}.webp`, way, words: () => [`${name}|gold`, "more"] });

const on = (): HTMLElement | null => document.querySelector('[data-stage="on"]');
/** The words of the scene that is seen, each line by itself. */
const lines = (): readonly string[] => [...(on()?.querySelectorAll(".tmSceneLines > span") ?? [])].map((line) => line.textContent!.trim());
const tally = (): string | undefined => on()?.querySelector(".tmTally")?.textContent ?? undefined;
const bars = (): readonly HTMLElement[] => screen.getAllByRole("button");
const current = (): readonly number[] => bars().flatMap((bar, nth) => (bar.getAttribute("aria-current") === "true" ? [nth] : []));
/** The first line of what is seen, scene after scene. */
async function goRound(times: number): Promise<readonly string[]> {
  const seen: string[] = [];
  for (let nth = 0; nth < times; nth += 1) {
    await picturesCome();
    seen.push(lines()[0]!);
    await later(SCENE);
  }
  return seen;
}
const hide = (isHidden: boolean): Promise<void> => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(isHidden ? "hidden" : "visible");
  return act(async () => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  startWorld();
  play.mockReset();
});
afterEach(() => {
  cleanup();
  document.querySelector("[aria-modal]")?.remove();
  endWorld();
});

it("tells of what the game has: the crest, the bank, the crystal, what it opens and the ranking, and nothing else", () => {
  const words = teamMessagesOf("en");
  expect(SCENES.map((scene) => scene.words(t))).toEqual([
    [words.showCrest, words.showCrestMore],
    [words.showBank, words.showBankMore],
    [words.showCrystal, words.showCrystalMore],
    [words.showBonuses, "The crystal opens one with each level from 21 on."],
    [words.showRank, words.showBonusesMore]
  ]);
  // The film is the one that a member sees of Crystal Slam.
  expect([bonuses.film, bonuses.poster]).toEqual(["/assets/teams/films/B25-crystal-slam.avif", "/assets/teams/films/B25-crystal-slam-poster.webp"]);
});

describe("its scenes", () => {
  it.each([
    [2, ["Ten players,", "One bank"]],
    [3, ["Ten players,", "One bank", "A crystal that pays"]],
    [4, ["Ten players,", "One bank", "A crystal that pays", "Bonuses nobody"]],
    [5, ["Ten players,", "One bank", "A crystal that pays", "Bonuses nobody", "Above"]],
    [6, ["Ten players,", "One bank", "A crystal that pays", "Bonuses nobody", "Above", "sixth"]]
  ])("go round, %i of them, and each has a bar", async (count, names) => {
    show([...SCENES, another("sixth", "depth")].slice(0, count));
    expect(await goRound(count + 1)).toEqual([...names, names[0]]);
    expect(bars()).toHaveLength(count);
  });

  it("have each their own words, in two lines and one that tells what they mean, and a film of its own address each time", async () => {
    show();
    await picturesCome();
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(t("noTeamTitle"));
    expect([lines(), on()!.querySelector(".tmSceneMore")!.textContent]).toEqual([["Ten players,", "one crest"], t("showCrestMore")]);
    await later(SCENE);
    await picturesCome();
    expect(lines()).toEqual(["One bank", "for all"]);
    await later(SCENE);
    await picturesCome();
    expect([lines(), on()!.querySelector(".tmSceneMore")!.textContent]).toEqual([["A crystal that pays", "every day"], t("showCrystalMore")]);
    await later(SCENE);
    await picturesCome();
    expect([lines(), on()!.querySelector(".tmSceneMore")!.textContent]).toEqual([["Bonuses nobody", "can buy"], "The crystal opens one with each level from 21 on."]);
    await later(SCENE);
    await picturesCome();
    expect([lines(), on()!.querySelector(".tmSceneMore")!.textContent]).toEqual([["Above", "all teams"], t("showBonusesMore")]);
    await later(SCENE);
    await picturesCome();
    expect(lines()).toEqual(["Ten players,", "one crest"]);
    expect(world.made).toEqual(["blob:1", "blob:2", "blob:3", "blob:4", "blob:5", "blob:6"]);
    // Each file came once, while the scene before it was seen.
    expect(world.asked).toEqual([crest.film, bank.film, crystal.film, bonuses.film, rank.film]);
  });

  it.each([
    ["the longest line of all scenes, which has to fit in one row", "Kaksitoista", 12],
    ["not one that takes two rows in any case: of that the longer row", "A crystal that pays", 12],
    ["also when that row is the longest", "Kristallin maksamat kolikot", 16]
  ])("have titles of one size: it is measured by %s", async (_, line, signs) => {
    show([crest, { ...bank, words: () => [`${line}|x`, "more"] }]);
    expect(document.querySelector<HTMLElement>(".tmShow")!.style.getPropertyValue("--longest")).toBe(String(signs));
  });

  it("change sides, and none comes as the one before it", async () => {
    show();
    await picturesCome();
    const first = on()!;
    expect([first.dataset.side, first.dataset.way]).toEqual(["right", "fall"]);
    await later(SCENE);
    await picturesCome();
    expect([on()!.dataset.side, on()!.dataset.way]).toEqual(["left", "depth"]);
    expect(first.dataset.stage).toBe("leaving");
    expect(document.querySelectorAll(".tmStreaks")).toHaveLength(1);
    await later(LEAVES);
    expect(first.isConnected).toBe(false);
    expect(pictures(), "one film at a time").toEqual(["blob:2"]);
    expect([...world.held]).toEqual(["blob:2"]);
    await later(SCENE - LEAVES);
    await picturesCome();
    expect([on()!.dataset.side, on()!.dataset.way]).toEqual(["right", "whip"]);
    expect(document.querySelector<HTMLElement>('[data-stage="leaving"]')!.dataset.way).toBe("depth");
    await later(SCENE);
    await picturesCome();
    expect([on()!.dataset.side, on()!.dataset.way]).toEqual(["left", "rise"]);
    const ways = SCENES.map(({ way }) => way);
    expect(ways.filter((way, nth) => way === ways[(nth + 1) % ways.length]), "round and round").toEqual([]);
  });

  it("wait for the next one where they are: nothing is ever empty", async () => {
    show();
    await picturesCome();
    await later(SCENE + 1);
    expect(lines()).toEqual(["Ten players,", "one crest"]);
    await picturesCome();
    expect(lines()).toEqual(["One bank", "for all"]);
  });
});

it("asks for the next film while the one before is seen", async () => {
  show();
  await picturesCome();
  expect(world.asked).toEqual([crest.film, bank.film]);
});

it("begins when the window it lies in has come in, and asks for its film before that", async () => {
  let hasComeIn = (): void => undefined;
  const window = Object.assign(document.body.appendChild(document.createElement("div")), {
    getAnimations: () => [{ finished: new Promise<void>((resolve) => void (hasComeIn = resolve)) }]
  });
  render(<TeamShow titleId="title" t={t} locale="en" playClick={play} />, { container: window });
  await later(300);
  expect([pictures(), world.asked]).toEqual([[], [crest.film]]);
  hasComeIn();
  await picturesCome();
  expect(lines()[0]).toBe("Ten players,");
  cleanup();
  window.remove();
});

describe("the number beside a scene", () => {
  it.each([[0, "0 / 10"], [360, "0 / 10"], [400, "1 / 10"], [1_000, "5 / 10"], [1_760, "10 / 10"], [SCENE - 20, "10 / 10"]])("goes with the tiles that land: after %i ms %s", async (ms, seen) => {
    show();
    await picturesCome();
    await later(ms);
    expect(tally()).toBe(seen);
  });

  it("goes with the coins that fall, up to the sum of the bank", async () => {
    show([bank]);
    await picturesCome();
    await later(600);
    expect(tally()).toBe("0");
    await later(1_400);
    const half = Number(tally()!.replaceAll(",", ""));
    expect(half).toBeGreaterThan(8_000_000);
    expect(half).toBeLessThan(13_000_000);
    await later(1_330);
    expect(tally()).toBe("25,000,000");
  });

  it("goes with the crystal that grows, from the first level to the last, with the word for it in the player's language", async () => {
    show([crystal]);
    await picturesCome();
    expect(tally()).toBe("Level 1");
    await later(1_700);
    const half = Number(tally()!.replace("Level ", ""));
    expect(half).toBeGreaterThan(13);
    expect(half).toBeLessThan(18);
    await later(1_680);
    expect(tally()).toBe(`Level ${CRYSTAL_LEVELS.length}`);
    cleanup();
    render(<TeamShow titleId="title" t={teamTexts("lv")} locale="lv" playClick={play} scenes={[crystal]} />);
    await picturesCome();
    expect(tally()).toBe(`${teamTexts("lv")("showCrystalLevel")} 1`);
  });

  it("goes with the crystals that stand up as the tile has struck, one for each bonus", async () => {
    show([bonuses]);
    await picturesCome();
    await later(1_000);
    expect(tally(), "the tile still hangs over the table").toBe("0");
    await later(950);
    expect(tally()).toBe(String(CRYSTAL_BONUSES.length));
  });

  it("goes with the team that climbs, from the twelfth place to the first", async () => {
    show([rank]);
    await picturesCome();
    await later(300);
    expect(tally()).toBe("# 12");
    await later(1_800);
    expect(tally()).toBe("# 1");
    // It begins to climb when the step does, half-way it is seventh, and first only when it is on top.
    expect([350, 1_200, 2_040, 2_050].map((ms) => rank.tally.at(ms))).toEqual([12, 7, 2, 1]);
  });

  it("is at the first place before the words say so, and what they mean is there while the team climbs", async () => {
    show([rank]);
    await picturesCome();
    const comesAt = (part: string) => [...on()!.querySelectorAll<HTMLElement>(part)].map((one) => parseInt(one.style.getPropertyValue("--at"), 10));
    expect(Math.min(...comesAt(".tmSceneLines i"))).toBeGreaterThanOrEqual(2_050);
    expect(Math.max(...comesAt(".tmSceneLines i"))).toBeLessThan(2_600);
    expect(comesAt(".tmSceneMore")[0]).toBeLessThan(1_300);
  });

  it.each([[0, "10 / 10"], [1, "25,000,000"], [2, "Level 30"], [3, "10"], [4, "# 1"]])("is at its end at once where nothing moves (scene %i)", async (nth, seen) => {
    world.lessMotion = true;
    show([SCENES[nth]!]);
    await picturesCome();
    expect(tally()).toBe(seen);
  });
});

describe("a bar", () => {
  it("brings its scene at once, with the click of a button, and the round goes on from there", async () => {
    show();
    await picturesCome();
    expect([bars().map((bar) => bar.getAttribute("aria-label")), current()]).toEqual([["Ten players, one crest", "One bank for all", "A crystal that pays every day", "Bonuses nobody can buy", "Above all teams"], [0]]);
    await later(1_000);
    fireEvent.click(bars()[1]!);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["One bank", [1]]);
    expect(play).toHaveBeenCalledOnce();
    await later(SCENE);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["A crystal that pays", [2]]);
    await later(SCENE);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["Bonuses nobody", [3]]);
    await later(SCENE);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["Above", [4]]);
    await later(SCENE);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["Ten players,", [0]]);
  });

  it("of the scene that is seen begins it anew, and it does not make way for itself", async () => {
    show();
    await picturesCome();
    await later(2_000);
    expect(tally()).toBe("10 / 10");
    fireEvent.click(bars()[0]!);
    await picturesCome();
    expect(tally()).toBe("0 / 10");
    expect(document.querySelectorAll(".tmScene")).toHaveLength(1);
    await later(SCENE - 1);
    expect(current(), "it has all of its time again").toEqual([0]);
  });

  it("pressed one after the other: the last one is what comes", async () => {
    show();
    await picturesCome();
    for (const nth of [1, 0, 1]) fireEvent.click(bars()[nth]!);
    await picturesCome();
    expect(lines()[0]).toBe("One bank");
    await later(LEAVES);
    expect(document.querySelectorAll(".tmScene")).toHaveLength(1);
  });

  it("pressed while a scene still leaves lets that one leave to its end", async () => {
    show();
    await picturesCome();
    fireEvent.click(bars()[1]!);
    await picturesCome();
    fireEvent.click(bars()[0]!);
    await picturesCome();
    expect([...document.querySelectorAll<HTMLElement>(".tmScene")].map(({ dataset }) => dataset.stage)).toEqual(["leaving", "leaving", "on"]);
    await later(LEAVES);
    expect(document.querySelectorAll(".tmScene")).toHaveLength(1);
  });

  it("pressed last is what comes and stays, though the film of one pressed before it comes later", async () => {
    const third = another("third", "whip");
    world.answers.set(third.film, after(600));
    show([crest, bank, third]);
    await picturesCome();
    for (const nth of [2, 1]) fireEvent.click(bars()[nth]!);
    await picturesCome();
    await later(600);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["One bank", [1]]);
  });

  it("holds although the scene that is seen is over before the pressed one can begin", async () => {
    const third = another("third", "whip");
    world.answers.set(third.film, after(600));
    show([crest, bank, third]);
    await picturesCome();
    await later(SCENE - 200);
    fireEvent.click(bars()[2]!);
    await later(600);
    await picturesCome();
    expect([lines()[0], current()]).toEqual(["third", [2]]);
  });

  it("is full behind the scene that is seen, runs with it, and is empty before it", async () => {
    show([crest, bank, another("third", "whip")]);
    await picturesCome();
    expect(bars().map((bar) => bar.dataset.bar)).toEqual(["runs", "comes", "comes"]);
    fireEvent.click(bars()[1]!);
    expect(bars().map((bar) => bar.dataset.bar)).toEqual(["passed", "comes", "comes"]);
    await picturesCome();
    expect(bars().map((bar) => bar.dataset.bar)).toEqual(["passed", "runs", "comes"]);
  });
});

describe("where no film can be shown", () => {
  it.each([
    ["with less motion", () => void (world.lessMotion = true)],
    ["on a phone", () => void (world.isPhone = true)],
    ["on a slow line", () => vi.stubGlobal("navigator", { connection: { effectiveType: "2g" } })]
  ])("the last pictures stand there with their words, one after another (%s), and no film is asked for", async (_, given) => {
    given();
    show();
    expect(await goRound(6)).toEqual(["Ten players,", "One bank", "A crystal that pays", "Bonuses nobody", "Above", "Ten players,"]);
    expect([world.asked, world.made]).toEqual([[], []]);
    expect(pictures(), "the next one waits until its picture is there").toEqual([crest.poster, bank.poster]);
    expect(on()!.dataset.moves, "nothing flies").toBeUndefined();
    expect(document.querySelector('.tmStreaks, [data-stage="leaving"]')).toBeNull();
  });

  it("because its file does not come, its last picture stands there, and the others move", async () => {
    world.answers.set(crest.film, missing);
    show();
    await picturesCome();
    expect([lines()[0], on()!.dataset.moves, pictures()]).toEqual(["Ten players,", undefined, [crest.poster]]);
    await later(SCENE);
    await picturesCome();
    expect([lines()[0], on()!.dataset.moves, pictures()]).toEqual(["One bank", "true", ["blob:1"]]);
  });
});

describe("while nobody can look", () => {
  const cover = (): void => {
    const window = document.createElement("div");
    window.setAttribute("aria-modal", "true");
    document.body.append(window);
  };
  const uncover = (): void => document.querySelector("[aria-modal]")!.remove();
  /** Under a window, or in a tab that is not in front; and back again. */
  const WAYS = [
    ["a window lies over it", () => act(async () => cover()), () => act(async () => uncover())],
    ["the page is hidden", () => hide(true), () => hide(false)]
  ] as const;

  it.each(WAYS)("%s: it stands on the last picture of its scene, and begins that scene anew afterwards", async (_, cease, resume) => {
    show();
    await goRound(1);
    await picturesCome();
    await later(1_000);
    await cease();
    await picturesCome();
    expect([lines()[0], tally(), pictures()]).toEqual(["One bank", "25,000,000", [bank.poster]]);
    expect([...world.held], "no film runs").toEqual([]);
    await later(5 * SCENE);
    expect(lines()[0]).toBe("One bank");
    await resume();
    await picturesCome();
    expect([lines()[0], tally(), pictures()]).toEqual(["One bank", "0", ["blob:3"]]);
    await later(SCENE);
    await picturesCome();
    expect(lines()[0]).toBe("A crystal that pays");
  });
});

it("leaves nothing behind when it goes", async () => {
  const { unmount } = show();
  await picturesCome();
  await later(1_000);
  unmount();
  expect([...world.held]).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  const looks = vi.spyOn(document, "querySelector");
  await act(async () => void document.body.append(document.createElement("p")));
  expect(looks, "it watches for no window any more").not.toHaveBeenCalled();
  show();
  await later();
  expect(world.asked, "and it kept no film").toEqual([crest.film, bank.film, crest.film]);
});
