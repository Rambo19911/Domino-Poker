// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VictoryPreview } from "../../components/shop/VictoryPreview";
import { soundEffects } from "../../lib/audio/soundEffects";
import { PLATES } from "../../lib/crystal/victoryPlates";
import { buildVictory } from "../../lib/crystal/victoryScene";
import { extentOf, PANE } from "../../lib/crystal/victoryTimes";
import { BRIGHTEST_FLASH } from "../../lib/slam/ceilings";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { screenShake, tableEffects } from "../../lib/tableEffects";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import type { PreviewProps } from "../../components/shop/ItemPreview";
import { SHOWN_MS, type BuiltStage } from "../../lib/victory/effects/victoryFx";
import { stubPen, wantMotion } from "../slam/table";
import { moveNothing, moving, type Moved } from "../teams/moving";
import { CRYSTAL_WINNER, frostAndCrest, OWLS, spreadPlayers } from "./frost";
import { endOfRoom as endOf, wait, type EndOfRoom, type Looks } from "./room";

/** Crystal Victory over a table: what is seen of it and when, and that nothing of it stays. */

/** The pictures: what was asked for, what has come, and what never does or only when the test says so. */
const pictures = vi.hoisted(() => ({ asked: [] as string[], here: new Set<string>(), lost: /never/u, late: /never/u, come: [] as (() => void)[] }));
vi.mock("../../lib/crystal/pictures", () => ({
  askFor: async (address: string) => {
    pictures.asked.push(address);
    if (pictures.late.test(address)) await new Promise<void>((come) => void pictures.come.push(come));
    if (!pictures.lost.test(address)) pictures.here.add(address);
  },
  isHere: (address: string) => pictures.here.has(address)
}));

let heard: string[] = [];
const endOfRoom = (looks: Looks = { 2: CRYSTAL_WINNER }, more: Partial<EndOfRoom> = {}) => endOf(looks, { play: (name) => void heard.push(name), ...more });

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers();
  heard = [];
  pictures.here.clear();
  [pictures.asked, pictures.come, pictures.lost, pictures.late] = [[], [], /never/u, /never/u];
  wantMotion(true);
  stubPen();
  await spreadPlayers();
  vi.spyOn(soundEffects, "play").mockImplementation((name) => void heard.push(name));
  vi.spyOn(soundEffects, "loadSound").mockReturnValue(undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  moveNothing();
  tableEffects.set(true);
  screenShake.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement | undefined => all(selector)[0];
const effect = () => one(".victory")?.dataset.effect;
const table = (): HTMLElement => one(".fixedStage")!;
const crestsAsked = (): string[] => pictures.asked.filter((address) => address.includes("/teams/crest/"));
const sceneMotions = (): readonly Moved[] => moving().filter(({ element }) => element.closest(".victory") !== null);
const motionsOf = (selector: string): readonly Moved[] => sceneMotions().filter(({ element }) => element.matches(selector));
const skip = () => act(() => one(".victorySkip")!.click());
/** The dark ground of the last act covers all of the table. */
const cover = async () => {
  moving().find(({ element }) => element.matches(".icyGround"))!.end();
  await wait(0);
};

describe("the end of a match in Crystal Victory", () => {
  it("freezes the table from the winner's place, and lets the crest of the winner's team rise, for one who lost as well", async () => {
    await endOfRoom();
    expect(one(".icyStage")!.style.visibility).toBe("hidden");
    await wait(800);
    expect([one(".icyStage"), one(".victoryWords"), one(".icyGround")].map((part) => part!.style.visibility)).toEqual(["", "", ""]);
    expect([effect(), frostAndCrest()]).toEqual(["victory.crystal", { from: "Aleks77", crest: OWLS }]);
    expect([one(".victoryTitle")!.textContent, one(".victoryName")!.textContent, all(".icyFace img").length]).toEqual(["Winner", "Aleks77", 1]);
  });

  it("puts a lid of frost on each of the four", async () => {
    await endOfRoom();
    expect(all(".icyFerns > .icyRoot").filter(({ style }) => style.scale === String(20 / 150)).map(({ style }) => style.left)).toEqual(["110px", "210px", "310px", "410px"]);
  });

  it("keeps the last trick on the table under its ice", async () => {
    await endOfRoom();
    await wait(1_500);
    expect([all(".fixedStage .playedTileWithLabel").length, all(".icyFerns > .icyRoot").filter(({ style }) => style.scale === "0").length]).toEqual([4, 4]);
  });

  it("asks for the crest of the winner alone, once the match is over", async () => {
    const others = { 0: { crest: { code: "1-2-1-1-9-1-v1", setting: 5 } }, 2: CRYSTAL_WINNER } as Looks;
    const isShown = () => one(".victory") !== undefined;
    let before = [0, 0];
    await endOfRoom(others, { onLastTile: () => (before = [crestsAsked().length, 0]), onOver: () => (before = [before[0]!, isShown() ? NaN : crestsAsked().length]) });
    expect(before).toEqual([0, 1]);
    expect(new Set(crestsAsked().map((address) => address.replace(/^.*crest\//u, "")))).toEqual(new Set([`${OWLS}?s=1024`]));
  });

  it.each<[string, Looks[2], () => void]>([
    ["is in no team", { victory: CRYSTAL_WINNER.victory! }, () => undefined],
    ["has a crest whose picture does not come", CRYSTAL_WINNER, () => void (pictures.lost = /crest/u)]
  ])("is whole for a winner who %s", async (_, look, turn) => {
    turn();
    await endOfRoom({ 2: look! });
    await wait(1_500);
    expect([effect(), frostAndCrest()]).toEqual(["victory.crystal", { from: "Aleks77", crest: undefined }]);
    expect([all(".icyFan > i").length, all(".icyFace img").length, one(".victoryName")!.textContent]).toEqual([15, 1, "Aleks77"]);
  });

  it("lets a crest that comes late rise then, and none at all once the winner is gone", async () => {
    const clock = { currentTime: 10_000 };
    Object.defineProperty(document, "timeline", { configurable: true, value: clock });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (this: Element, ...how) {
      return Object.assign(animate.apply(this, how), { startTime: 10_000 });
    };
    pictures.late = /crest/u;
    await endOfRoom();
    await wait(2_000);
    expect(one(".icyCrest")).toBeUndefined();
    clock.currentTime = 13_000;
    pictures.come.forEach((come) => come());
    await wait(0);
    expect([frostAndCrest().crest, motionsOf(".icyCrest")[0]!.delay]).toEqual([OWLS, 3_000]);
    cleanup();

    pictures.here.clear();
    pictures.come = [];
    const view = await endOfRoom();
    view.unmount();
    pictures.come.forEach((come) => come());
    await wait(0);
    expect([one(".icyCrest"), moving().filter(({ element }) => element.matches(".icyCrest"))]).toEqual([undefined, []]);
    Reflect.deleteProperty(document, "timeline");
  });

  it("waits for no picture: a winner whose ice has not come is shown in the plain light, with the table's sound, until they go", async () => {
    pictures.late = /victory/u;
    await endOfRoom();
    expect([effect(), heard.filter((name) => /matchWin|crystal/u.test(name))]).toEqual(["plain", ["matchWin"]]);
    pictures.come.forEach((come) => come());
    await wait(1_000);
    expect(effect()).toBe("plain");
    skip();
    expect([effect(), one(".victory")!.dataset.state, one(".summaryDialog") !== undefined]).toEqual(["plain", "closing", true]);
  });

  it("brings the result when every other victory does, with nothing left of itself", async () => {
    await endOfRoom();
    await wait(1_700);
    await cover();
    await wait(SHOWN_MS - 1_700 - 100);
    expect(one(".summaryDialog")).toBeUndefined();
    await wait(100);
    expect(one(".summaryDialog")).toBeDefined();
    await wait(400);
    expect([one(".victory"), sceneMotions(), table().style.contentVisibility]).toEqual([undefined, [], ""]);
  });

  it("lets the table rest while nobody sees it, and gives it back at the press of a button, for good", async () => {
    await endOfRoom();
    await wait(700);
    expect(table().style.contentVisibility).toBe("");
    await cover();
    expect(table().style.contentVisibility).toBe("hidden");
    skip();
    expect([one(".victory")!.dataset.state, table().style.contentVisibility]).toEqual(["closing", ""]);
    cleanup();

    await endOfRoom();
    await wait(700);
    skip();
    await cover();
    expect(table().style.contentVisibility).toBe("");
  });

  it.each([50, 300, 1_000, 3_000])("leaves nothing behind when the table is left after %i ms", async (ms) => {
    const view = await endOfRoom();
    await wait(ms);
    view.unmount();
    await wait(0);
    expect([vi.getTimerCount(), moving().filter(({ element }) => element.isConnected)]).toEqual([0, []]);
  });

  it("is a still picture for who wants less motion: the crown, the crest and the name, without its ice and its sounds", async () => {
    wantMotion(false);
    await endOfRoom();
    expect([effect(), sceneMotions(), one(".icyPlates"), one(".icyFront")]).toEqual(["victory.crystal", [], undefined, undefined]);
    expect([frostAndCrest().crest, all(".icyFan > i").length, one(".victoryName")!.textContent]).toEqual([OWLS, 15, "Aleks77"]);
    expect(pictures.asked.filter((address) => address.includes("crystal-victory"))).toEqual(["/assets/shop/victory/crystal-victory.webp"]);
    expect(heard).toContain("matchWin");
    await wait(1_210);
    expect(one(".summaryDialog")).toBeDefined();
  });

  it("shakes the picture only for who wants a shaken screen", async () => {
    await endOfRoom();
    await wait(200);
    expect(motionsOf(".icyScene")).toHaveLength(1);
    cleanup();
    screenShake.set(false);
    await endOfRoom();
    await wait(200);
    expect([motionsOf(".icyScene"), motionsOf(".icyFlash").length]).toEqual([[], 1]);
  });

  it("moves only what the graphics card moves by itself, each thing by one motion at a time, and flashes once and gently", async () => {
    await endOfRoom();
    await wait(800);
    const motions = sceneMotions();
    const properties = ({ frames }: Moved): string[] => [...new Set(frames.flatMap(Object.keys))].filter((name) => !["offset", "easing"].includes(name));
    expect(new Set(motions.flatMap(properties))).toEqual(new Set(["transform", "opacity"]));
    const twice = motions.filter((motion) => motions.some((other) => other !== motion && other.element === motion.element && properties(other).some((name) => properties(motion).includes(name))));
    expect(twice.map(({ element }) => element.className)).toEqual([]);
    const flashes = motionsOf(".icyFlash");
    expect([flashes.length, Math.max(...flashes.flatMap(({ frames }) => frames.map(({ opacity }) => Number(opacity))))]).toEqual([1, BRIGHTEST_FLASH]);
  });

  // A browser draws such a thing for the first time a few pixels high, and pulls that to its size: a pale board stands there for a moment.
  it("lets nothing grow from no height or no width", async () => {
    await endOfRoom();
    await wait(800);
    const flat = sceneMotions().filter(({ frames }) => /scale\((?:[^)]*, )?0\)|scale\(0,/u.test(String(frames[0]!.transform)));
    expect(flat.map(({ element, frames }) => [element.parentElement!.className, frames[0]!.transform])).toEqual([]);
  });

  it("breaks all of its ice: every plate comes, and every one of them goes", async () => {
    await endOfRoom();
    await wait(800);
    const plates = all(".icyPlate");
    expect(plates).toHaveLength(111);
    const fades = motionsOf(".icyPlate").filter(({ frames }) => "opacity" in frames[0]!);
    expect(fades).toHaveLength(111);
    expect(fades.every(({ frames }) => frames[0]!.opacity === 0 && frames.at(-1)!.opacity === 0)).toBe(true);
  });
});

describe("the scene of Crystal Victory", () => {
  const PAGE = '<div class="icyScene"><div class="icyStage"><span class="icyFace"></span></div><div class="victoryWords"><p>Winner</p><strong>Marta</strong></div></div>';
  const TABLE = '<div class="fixedStage"><div class="playerProfileWrap"></div><div class="classicLineTile" id="lying"></div><div class="classicLineTile" id="standing"></div><div class="classicBack"></div></div>';
  const build = (motion: BuiltStage["motion"]) => {
    document.body.innerHTML = TABLE + PAGE;
    const scene = one(".icyScene")!;
    return { scene, built: buildVictory({ scene, table: { stage: table(), winner: undefined }, motion }) };
  };

  it.each(["full", "none"] as const)("leaves the page as it was, crest and all: %s", async (motion) => {
    const { built } = build(motion);
    await wait(1_000);
    built.showCrest("/crest.webp");
    expect(document.body.innerHTML).not.toBe(TABLE + PAGE);
    if (motion === "full") await cover();
    built.end();
    expect(table().style.contentVisibility).toBe("");
    document.querySelectorAll("[style]").forEach((part) => part.removeAttribute("style"));
    expect(document.body.innerHTML).toBe(TABLE + PAGE);
  });

  it("covers a tile that lies with a coat that lies, as wide as the tile, and no tile whose face nobody sees", () => {
    const sizes: Readonly<Record<string, readonly [number, number]>> = { lying: [120, 60], standing: [40, 80] };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, 0, ...(sizes[this.id] ?? [0, 0]));
    });
    build("full");
    const coats = all(".icyFerns > .icyRoot").slice(-2).map(({ style }) => [style.left, style.top, Number(style.scale), style.rotate]);
    expect(coats).toEqual([["60px", "30px", 60 / 80, "90deg"], ["20px", "40px", 40 / 80, ""]]);
  });

  it("is laid anew when its picture has another size", () => {
    const size = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1_366);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(768);
    const { scene, built } = build("full");
    const lies = () => ["--icy-pane", "--icy-turn"].map((name) => scene.style.getPropertyValue(name));
    const wide = lies();
    size.mockReturnValue(390);
    built.fit();
    expect([wide[1], lies()[1], lies()[0] !== wide[0]]).toEqual(["0deg", "90deg", true]);
  });

  it.each([[1_366, 768], [1_920, 1_080], [844, 390], [390, 844], [320, 568], [300, 240]])("has ice enough for a picture of %i x %i, and struck where the crown rises", (wide, high) => {
    const { isUpright, pane, struck } = extentOf({ wide, high }, 1);
    const [across, down] = isUpright ? [PANE.high * pane, PANE.wide * pane] : [PANE.wide * pane, PANE.high * pane];
    expect([struck.x - across / 2 <= 0, struck.x + across / 2 >= wide, struck.y - down / 2 <= 0, struck.y + down / 2 >= high]).toEqual([true, true, true, true]);
  });

  it("breaks into plates that lie side by side and are together the whole pane", () => {
    const area = PLATES.reduce((sum, plate) => sum + Math.abs(plate.reduce((twice, { x, y }, nth) => {
      const next = plate[(nth + 1) % plate.length]!;
      return twice + x * next.y - next.x * y;
    }, 0)) / 2, 0);
    expect(area / (PANE.wide * PANE.high)).toBeCloseTo(1, 2);
  });
});

describe("Crystal Victory in the store", () => {
  const props = { item: { id: CRYSTAL_WINNER.victory, kind: "victory_fx", name: "", price: 0 }, player: { name: "Marta", avatarSrc: null }, locale: "en" } as unknown as PreviewProps;
  const board = (switches: Switches) => ({ get: () => switches, subscribe: () => () => undefined });
  const [BOARD, NO_TEAMS] = [board(ALL_ON), board({ ...ALL_ON, isOn: (name) => name !== "teams" })];
  const preview = (again = 0, isTeamsOn = true) => (
    <SwitchesContext.Provider value={isTeamsOn ? BOARD : NO_TEAMS}>
      <LoadoutContext.Provider value={CRYSTAL_WINNER}>
        <VictoryPreview {...props} again={again} />
      </LoadoutContext.Provider>
    </SwitchesContext.Provider>
  );

  it("shows its picture until all of it has come, then plays round the player with the crest of their team, and once more at each click", async () => {
    pictures.late = /crystal-victory/u;
    const view = render(preview());
    expect([one(".shopPreviewArt")?.getAttribute("src"), one(".icyScene")]).toEqual(["/assets/shop/victory/crystal.webp", undefined]);
    pictures.come.forEach((come) => come());
    await wait(0);
    const scene = one(".icyScene");
    expect([one(".shopPreviewArt"), scene !== undefined, frostAndCrest().crest]).toEqual([undefined, true, undefined]);
    expect(one(".icyCrest")!.style.getPropertyValue("--crest")).toContain(OWLS);
    view.rerender(preview(1));
    await wait(0);
    expect([one(".icyScene") !== scene, all(".icyScene").length, all(".icyCrest").length]).toEqual([true, 1, 1]);
  });

  it("gives way to the plain one where its pictures do not come", async () => {
    pictures.lost = /crystal-victory/u;
    render(preview());
    await wait(0);
    expect([one(".icyScene"), one("canvas") !== undefined, one(".victoryName")?.textContent]).toEqual([undefined, true, "Marta"]);
  });

  it("asks for no crest where Teams is switched off", async () => {
    render(preview(0, false));
    await wait(1_000);
    expect([one(".icyScene") !== undefined, one(".icyCrest"), crestsAsked()]).toEqual([true, undefined, []]);
  });
});
