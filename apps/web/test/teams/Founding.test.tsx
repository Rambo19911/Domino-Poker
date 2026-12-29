// @vitest-environment happy-dom
import { TEAM_PRICE } from "@domino-poker/shared";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { SceneEnd } from "../../lib/effects/scenePlayer";
import { getAppStrings } from "../../lib/i18n";
import { screenShake } from "../../lib/tableEffects";
import { teamTexts } from "../../lib/teams/texts";
import { asLeader, asMember } from "./answers";
import { onClose, openLayer, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/**
 * When the scene of a founding is played, and what is there after it. The scene itself is a stand-in here: the test says what
 * moment it is, and when it is over.
 */

const t = teamTexts("en");
const labels = getAppStrings("en");
const RICH = 12_500_000;
/** Longer than the page waits after the last sign that was typed. */
const TYPED = 450;
/** For what comes by itself, also on a busy computer. */
const WAIT = { timeout: 8_000 };
/** The still shows the team for less than that. */
const STILL = 2_000;

type Watched = { readonly onFrame: (time: number, moved: { x: number; y: number; by: number }, shaken: readonly [number, number]) => void; readonly onEnd: (end: SceneEnd) => void };
const strike = vi.hoisted(() => ({
  /** The crests that were made ready. */
  made: [] as string[],
  /** What becomes of the next one: it is ready after so many milliseconds, or never can be. */
  takes: 0 as number | "none" | "error",
  playing: null as unknown,
  plays: 0,
  /** Where the crest is said to have stood until now. */
  from: undefined as unknown,
  closed: 0
}));
const now = (): Watched => strike.playing as Watched;

vi.mock("../../lib/effects/strike", async () => {
  const { crestCode } = await vi.importActual<typeof import("@domino-poker/shared")>("@domino-poker/shared");
  class Strike {
    readonly canvas = Object.assign(document.createElement("canvas"), { className: "stand-in" });
    static async of(design: Parameters<typeof crestCode>[0], _hall: string, _measured: unknown) {
      strike.made.push(crestCode(design));
      const { takes } = strike;
      if (takes === "error") throw new Error("no such picture");
      if (takes === "none") return null;
      await new Promise((ready) => setTimeout(ready, takes));
      return new Strike();
    }
    play({ from }: { readonly from: unknown }, watched: Watched) {
      strike.plays += 1;
      strike.from = from;
      strike.playing = watched;
      return () => {
        if (strike.playing !== watched) return;
        strike.playing = null;
        watched.onEnd("cut");
      };
    }
    close() {
      strike.closed += 1;
    }
  }
  return { Strike, loadAhead: vi.fn() };
});

/** Every sound with a voice of its own, and whether it was cut off. */
const sounds: { readonly name: string; readonly signal: AbortSignal }[] = [];

const page = (): HTMLElement | null => document.querySelector<HTMLElement>(".tmNew[data-founded]");
const canvas = (): Element | null => document.querySelector(".tmNew canvas.stand-in");
const isRoom = (): boolean => screen.queryByRole("region", { name: t("bank") }) !== null;
const button = (name: RegExp, within_: HTMLElement): HTMLElement => within(within_).getByRole("button", { name });
const press = async (element: HTMLElement): Promise<void> => {
  fireEvent.click(element);
  await settle();
};
const over = async (end: SceneEnd): Promise<void> => {
  const { onEnd } = now();
  strike.playing = null;
  onEnd(end);
  await settle();
};
const media = ({ motion = true, phone = false } = {}): void =>
  void vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") ? !motion : phone, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

async function openNew(setup: Partial<Setup> = {}) {
  const layer = await openLayer({ who: "Ben", balance: RICH, ...setup });
  await press(screen.getByRole("button", { name: /^Create a team/u }));
  return layer;
}
async function openWindow(): Promise<void> {
  for (const [name, words] of [[t("name"), "Night Owls"], [t("tag"), "owl"]] as const) fireEvent.change(screen.getByRole("textbox", { name }), { target: { value: words } });
  await settle(TYPED);
  await press(button(/^Create the team/u, document.querySelector<HTMLElement>(".tmNew")!));
}
/** The scene is there before the player has pressed. */
async function isMade(times = 1): Promise<void> {
  await vi.waitFor(() => expect(strike.made).toHaveLength(times), WAIT);
  await settle(20);
}
const confirm = (): Promise<void> => press(button(/^Create the team/u, screen.getByRole("dialog")));
/** The team as the server has it: with the crest that was chosen. */
const theirs = () => asLeader(strike.made.length === 0 ? {} : { crest: strike.made.at(-1)! });
/** The server knows of the team at once. */
async function found(setup: Partial<Setup> = {}) {
  const layer = await openNew(setup);
  await openWindow();
  await isMade();
  server.mine = theirs();
  await confirm();
  await vi.waitFor(() => expect(strike.plays).toBe(1), WAIT);
  return layer;
}

beforeEach(() => {
  startServer();
  server.purse = RICH;
  server.others = new Proxy({}, { get: (_, address) => (String(address).startsWith("free?") ? { name: "free", tag: "free" } : undefined) });
  sessionStorage.clear();
  Object.assign(strike, { made: [], takes: 0, playing: null, plays: 0, closed: 0 });
  sounds.length = 0;
  onClose.mockReset();
  screenShake.set(true);
  media();
  vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "voice").mockImplementation((_pack, signal) => ({ load: async () => undefined, play: (name) => void sounds.push({ name, signal }) }));
  // The page has a hall, and the scene is lit by its picture.
  document.head.innerHTML = '<style>.tmHall { background-image: url("/hall.avif"); }</style>';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
});

it("is played once, after the founding and not before, and then the team is there with its name on the marble", async () => {
  await openNew();
  expect(strike.made, "nobody has decided yet").toEqual([]);
  expect(soundEffects.loadPlace).toHaveBeenCalledWith("team");
  await openWindow();
  await isMade();
  expect([strike.plays, sounds]).toEqual([0, []]);
  expect(document.querySelector(".tmStage")!.querySelector("[role=status]"), "the name is not said with every sign that is typed").toBeNull();

  server.mine = theirs();
  await confirm();
  expect(strike.plays).toBe(1);
  expect(sounds.map(({ name }) => name)).toEqual(["teamFounded"]);
  expect([canvas() !== null, isRoom()]).toEqual([true, false]);
  expect(strike.from, "it glides from where it stood").not.toBeNull();
  expect(document.activeElement).toBe(page());

  await over("whole");
  expect(isRoom()).toBe(true);
  expect([canvas(), page()]).toEqual([null, null]);
  expect(strike.closed).toBe(1);
  expect(sounds[0]!.signal.aborted, "the last tone rings on").toBe(false);
  expect(document.querySelector(".tmRoom .tmNewName")?.textContent).toBe("Owls [OWL]");
  // The keyboard goes on at the way to invite others.
  expect(document.activeElement?.textContent).toBe(t("inviteToTeam"));

  await settle(STILL);
  expect([strike.plays, strike.made.length]).toEqual([1, 1]);
}, 10_000);

it("never comes to who opens the page of their team, nor to who was let into one", async () => {
  server.mine = theirs();
  await openLayer({ who: "Ben", balance: RICH });
  expect([isRoom(), strike.made, strike.plays]).toEqual([true, [], 0]);
  expect(document.querySelector(".tmRoom .tmNewName")?.textContent, "their name is on the marble as well").toBe("Owls [OWL]");
  cleanup();
  startServer();
  const layer = await openNew();
  server.mine = asMember();
  await layer.become({ who: "Cid" });
  await settle(20);
  expect([isRoom(), strike.plays]).toEqual([true, 0]);
});

it.each([
  ["a press anywhere", () => fireEvent.click(page()!)],
  ["Enter", () => fireEvent.keyDown(document.activeElement!, { key: "Enter" })],
  ["the space bar", () => fireEvent.keyDown(document.activeElement!, { key: " " })],
  ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })]
])("ends at once with %s, in the same state", async (_, skip) => {
  await found();
  // As long as the window that asked goes away, a key is still its own.
  await vi.waitFor(() => expect(document.querySelector('[aria-modal="true"]')).toBeNull(), WAIT);
  now().onFrame(0.6, { x: 0, y: 0, by: 1 }, [3, 4]);
  skip();
  await settle();
  expect([isRoom(), canvas(), strike.playing, strike.closed]).toEqual([true, null, null, 1]);
  expect(sounds[0]!.signal.aborted).toBe(true);
  expect(document.querySelector(".tmRoom .tmNewName")?.textContent).toBe("Owls [OWL]");
  expect(document.activeElement?.textContent).toBe(t("inviteToTeam"));
  expect(onClose, "the layer stays").not.toHaveBeenCalled();
});

it("is not ended by the press that founded the team: neither by the second half of a double click, nor by a key that is held", async () => {
  await found();
  fireEvent.click(page()!, { detail: 2 });
  fireEvent.keyDown(page()!, { key: "Enter", repeat: true });
  await settle();
  expect([strike.playing !== null, isRoom()]).toEqual([true, false]);
});

it("ends in the same state when the scene can not go on: a hidden tab, a lost card", async () => {
  await found();
  await over("cut");
  expect([isRoom(), canvas(), strike.closed]).toEqual([true, null, 1]);
  expect(sounds[0]!.signal.aborted).toBe(true);
});

it("comes also when the server's answer was lost: whoever pressed here and leads a team now has founded it", async () => {
  await openNew();
  await openWindow();
  await isMade();
  server.fates = ["lost", "lost", "lost", "lost"];
  server.mine = theirs();
  await confirm();
  await vi.waitFor(() => expect(strike.plays).toBe(1), WAIT);
  await over("whole");
  expect(isRoom()).toBe(true);
}, 12_000);

it("waits for nobody: the team that the server has not told of yet stands there when the scene is over, and its page comes with it", async () => {
  await openNew();
  await openWindow();
  await isMade();
  await confirm();
  await vi.waitFor(() => expect(strike.plays).toBe(1), WAIT);
  now().onFrame(0.2, { x: 10, y: -20, by: 0.9 }, [3, 4]);
  await over("whole");
  expect([isRoom(), page()?.querySelector("[role=status]")?.textContent, canvas()]).toEqual([false, "Night Owls [OWL]", null]);
  const [here, hall] = [page()!, page()!.querySelector<HTMLElement>(".tmStage")!];
  expect([here.dataset.scene, here.style.transform, hall.style.transform], "nothing of it stays on the page").toEqual([undefined, "", ""]);
  expect(strike.closed, "nor on the card").toBe(1);
  server.mine = theirs();
  await settle(3_200);
  expect([isRoom(), strike.plays]).toEqual([true, 1]);
}, 10_000);

it("is made ready anew for another crest, and what was made for the last one is given back", async () => {
  await openNew();
  await openWindow();
  await isMade();
  await press(within(screen.getByRole("dialog")).getByRole("button", { name: labels.close }));
  expect([strike.made.length, strike.closed]).toEqual([1, 1]);
  fireEvent.click(screen.getByRole("radio", { name: t("shieldKite") }));
  await press(button(/^Create the team/u, document.querySelector<HTMLElement>(".tmNew")!));
  await isMade(2);
  expect(strike.made[1]).toMatch(/^3-/u);
  await press(within(screen.getByRole("dialog")).getByRole("button", { name: labels.close }));
  await press(screen.getByRole("button", { name: t("back") }));
  expect([strike.plays, strike.closed]).toEqual([0, 2]);
});

it("does not glide when it is ready a little after the founding: the crest stands in its place by then", async () => {
  strike.takes = 400;
  await openNew();
  await openWindow();
  server.mine = theirs();
  await confirm();
  expect(strike.plays).toBe(0);
  await settle(500);
  expect([strike.plays, strike.from]).toEqual([1, null]);
}, 10_000);

it("is given back also when it is ready only after nobody waits for it any more", async () => {
  strike.takes = 300;
  await openNew();
  await openWindow();
  await vi.waitFor(() => expect(strike.made).toHaveLength(1), WAIT);
  await press(within(screen.getByRole("dialog")).getByRole("button", { name: labels.close }));
  expect(strike.closed).toBe(0);
  await settle(400);
  expect(strike.closed).toBe(1);
}, 10_000);

it.each([
  ["less motion is wished for", () => media({ motion: false }), 0],
  ["the page is on a phone", () => media({ phone: true }), 0],
  ["the hall has no picture to be lit", () => void (document.head.innerHTML = ""), 0],
  ["the browser has no WebGL2", () => void (strike.takes = "none"), 1],
  ["a picture of the scene does not come", () => void (strike.takes = "error"), 1],
  ["it is not ready in time", () => void (strike.takes = 60_000), 1]
])("is a still where %s: the crest is whole, its name stands under it, and then the team is there", async (_, given, made) => {
  given();
  await openNew();
  if (screen.queryByRole("textbox", { name: t("name") }) === null) throw new Error("the page of a new team did not come");
  await openWindow();
  if (made > 0) await isMade();
  server.mine = theirs();
  await confirm();
  expect(page()?.querySelector("[role=status]")?.textContent).toBe("Owls [OWL]");
  expect(page()?.querySelector(".tmArt > :is(img, .tmCrestArt)")).not.toBeNull();
  expect([strike.made.length, isRoom()]).toEqual([made, false]);
  // What a time brings is only taken up at the end of a wait: so one wait is enough only where nothing is waited for but the still.
  await settle(STILL);
  if (strike.takes !== 60_000) expect(page()).toBeNull();
  await settle(STILL);
  expect([page(), strike.plays, sounds]).toEqual([null, 0, []]);
  expect(document.querySelector(".tmHead")?.textContent).toContain("Owls");
}, 10_000);

it("runs the price down with the coins that leave, and says the name once to who hears the page", async () => {
  await found();
  const price = (): number => Number(page()!.querySelector(".tmPaying .tmCoins")!.textContent!.replace(/\D/gu, ""));
  const at = (time: number): void => now().onFrame(time, { x: 0, y: 0, by: 1 }, [0, 0]);
  at(0);
  expect(price()).toBe(TEAM_PRICE);
  at(0.4);
  expect(price()).toBeGreaterThan(0);
  expect(price()).toBeLessThan(TEAM_PRICE);
  at(1);
  expect(price()).toBe(0);
  expect(page()!.querySelector(".tmPaying")!.closest("[inert], [aria-hidden=true]")).not.toBeNull();
  expect(screen.getAllByRole("status").map(({ textContent }) => textContent)).toEqual(["Owls [OWL]"]);
  const letters = page()!.querySelector(".tmLetters")!;
  expect([letters.textContent, letters.closest("[aria-hidden=true]") !== null]).toEqual(["Owls [OWL]", true]);
});

it("moves the page with the scene, and shakes it only for who has that switched on", async () => {
  await found();
  const at = (shaken: readonly [number, number]): string => {
    now().onFrame(0.2, { x: 10, y: -20, by: 0.9 }, shaken);
    return page()!.style.transform;
  };
  expect(at([3, 4])).toContain("3px");
  expect(document.querySelector<HTMLElement>(".tmNew > .tmStage")!.style.transform).toContain("scale(0.9)");
  screenShake.set(false);
  expect(at([3, 4])).toBe("");
});
