// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpGameTable } from "../../components/mp/MpGameTable";
import { VictoryPreview } from "../../components/shop/VictoryPreview";
import { soundEffects, type Playing } from "../../lib/audio/soundEffects";
import { cupTableView } from "../../lib/cup/table/tableView";
import { getAppStrings } from "../../lib/i18n";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { SlamSound } from "../../lib/slam/sound";
import type { PreviewProps } from "../../components/shop/ItemPreview";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { championLaurel } from "../../lib/victory/effects/laurel";
import type { VictoryFx } from "../../lib/victory/effects/victoryFx";
import { seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";
import { stubPen, wantMotion } from "../slam/table";

/** What is heard of the winner of a match: a victory with sounds of its own has them with its picture, and all others the sound of the table. */

const CRYSTAL = "reward.victory.crystal";

/** A victory that sounds as that of the crystal does. */
vi.mock("../../lib/victory/effects", async (original) => {
  const { victoryFx } = await original<typeof import("../../lib/victory/effects")>();
  const loud: VictoryFx = { ...victoryFx(undefined), id: "victory.crystal", sounds: [{ name: "crystalVictoryFrost", at: 0 }, { name: "crystalVictory", at: 1_180 }] };
  const fxs: Readonly<Record<string, VictoryFx>> = { "reward.victory.crystal": loud, "victory.coin-rain": { ...loud, begin: () => undefined } };
  return { victoryFx: (item: string | null | undefined) => fxs[item ?? ""] ?? victoryFx(item) };
});

let heard: { readonly name: string; readonly how: Playing }[] = [];
const names = () => heard.map(({ name }) => name);
/** What sounds and is not cut off. */
const goesOn = () => heard.filter(({ how }) => how.signal?.aborted !== true).map(({ name }) => name);
const OWN = ["crystalVictoryFrost", "crystalVictory"];

const t = getAppStrings("en");
const noop = (): void => undefined;
const audio = { play: (name: string) => void heard.push({ name, how: {} }) } as unknown as AudioSettings;
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

type Looks = Partial<Record<0 | 1 | 2 | 3, PublicLoadout>>;

/** A multiplayer room as its last tile is played, until its winner, who sits in seat 2, is due. */
async function endOfRoom(looks: Looks, more: Partial<MpGameTableView> = {}) {
  const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: 6 } }));
  const seats = seatsOf(Object.fromEntries(Object.entries(looks).map(([seat, loadout]) => [seat, { loadout }])));
  const frame = (whole: boolean, over = false): SeatFrameInput => ({
    seats,
    game: { phase: over ? "gameEnd" : whole ? "roundEnd" : "playing", currentRound: 2, totalRounds: 2, completedTricks: Array.from({ length: whole ? 7 : 6 }, () => trick), currentTrick: whole ? [] : trick.slice(0, 3) }
  });
  const room = (input: SeatFrameInput, extra: Partial<MpGameTableView> = {}) => (
    <MpGameTable
      audio={audio}
      labels={t}
      table={{ ...cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }), ...extra }}
      view={{ ...initialClientView, connection: "connected" }}
      hint={hint}
      ownsBot={false}
      onSubmitBid={noop}
      onSubmitMove={noop}
      onExitToLobby={noop}
      onLeaveFinishedGame={noop}
    />
  );
  const view = render(room(frame(false)));
  view.rerender(room(frame(true)));
  await wait(800);
  heard = [];
  view.rerender(room(frame(true, true), { winnerSeatIndex: 2, standingsSeatOrder: [2, 0, 1, 3], ...more }));
  await wait(300);
  return view;
}
const winner = () => document.querySelector<HTMLElement>(".victory")?.dataset.effect;

beforeEach(() => {
  heard = [];
  localStorage.clear();
  vi.useFakeTimers();
  wantMotion(true);
  stubPen();
  vi.spyOn(soundEffects, "play").mockImplementation((name, how = {}) => void heard.push({ name, how }));
  vi.spyOn(soundEffects, "loadSound").mockReturnValue(undefined);
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a victory with sounds of its own", () => {
  it("is heard with its picture in place of the table's sound, each part at its own time", async () => {
    await endOfRoom({ 2: { victory: CRYSTAL } });
    expect([winner(), names()]).toEqual(["victory.crystal", OWN]);
    expect(heard.map(({ how }) => how.after)).toEqual([0, 1_180]);
    await wait(5_000);
    expect([names(), goesOn()], "to its end, and nothing after it").toEqual([OWN, OWN]);
  });

  it("is heard to its end where its picture is over before", async () => {
    const drawn = vi.spyOn(window, "requestAnimationFrame");
    await endOfRoom({ 2: { victory: "victory.coin-rain" } });
    await wait(1_000);
    drawn.mockClear();
    await wait(500);
    expect([winner(), drawn.mock.calls.length, goesOn()]).toEqual(["victory.crystal", 0, OWN]);
  });

  it.each<[string, Looks, Partial<MpGameTableView>]>([
    ["where the winner wears one of the store", { 2: { victory: "victory.fireworks" } }, {}],
    ["where only another player wears it", { 0: { victory: CRYSTAL }, 3: { victory: CRYSTAL } }, {}],
    ["where the winner is shown in an honour instead", { 2: { victory: CRYSTAL } }, { victor: { name: "Aleks77", avatarSrc: null, loadout: { victory: CRYSTAL }, honour: { fx: championLaurel, title: "Champion" } } }]
  ])("is not heard, and the table's sound is, %s", async (_, looks, more) => {
    await endOfRoom(looks, more);
    await wait(1_000);
    expect([winner() !== undefined, names()]).toEqual([true, ["matchWin"]]);
  });

  it("leaves the winner the table's sound with less motion, and where the effects are off", async () => {
    wantMotion(false);
    await endOfRoom({ 2: { victory: CRYSTAL } });
    await wait(1_000);
    expect([winner(), names()]).toEqual(["victory.crystal", ["matchWin"]]);
    cleanup();
    wantMotion(true);
    tableEffects.set(false);
    await endOfRoom({ 2: { victory: CRYSTAL } });
    await wait(1_000);
    expect([winner(), names()]).toEqual([undefined, ["matchWin"]]);
  });

  it("does not go on once the winner is passed over: at the press, not when the picture is gone", async () => {
    await endOfRoom({ 2: { victory: CRYSTAL } });
    await wait(1_000);
    act(() => document.querySelector<HTMLButtonElement>(".victorySkip")!.click());
    expect([winner(), goesOn()]).toEqual(["victory.crystal", []]);
  });

  it("does not go on in a page that is hidden, nor on a table that is closed", async () => {
    await endOfRoom({ 2: { victory: CRYSTAL } });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(goesOn()).toEqual(OWN);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(goesOn()).toEqual([]);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    cleanup();
    const view = await endOfRoom({ 2: { victory: CRYSTAL } });
    expect(goesOn()).toEqual(OWN);
    view.unmount();
    expect(goesOn()).toEqual([]);
  });

  it("begins in silence: the slam of the last tile goes out, and with any other victory it does not", async () => {
    const slam = () => new SlamSound({ strike: "slamStrike", shortMs: 1_330 });
    slam().strike(false);
    const strike = heard[0]!;
    await endOfRoom({ 2: { victory: CRYSTAL } });
    expect(strike.how.signal?.aborted).toBe(true);
    cleanup();
    heard = [];
    slam().strike(false);
    const other = heard[0]!;
    await endOfRoom({});
    expect(other.how.signal?.aborted).toBe(false);
  });
});

describe("the store", () => {
  const preview = (id: string, again: number) => <VictoryPreview {...({ item: { id, kind: "victory_fx", name: "", price: 0 }, player: { name: "Marta", avatarSrc: null }, again, locale: "en" } as unknown as PreviewProps)} />;

  it("lets a victory with sounds of its own be heard, anew at each showing, and the others as silent as they are", () => {
    const view = render(preview(CRYSTAL, 0));
    expect(names()).toEqual(OWN);
    view.rerender(preview(CRYSTAL, 1));
    expect([names(), goesOn()]).toEqual([[...OWN, ...OWN], OWN]);
    heard = [];
    view.rerender(preview("victory.fireworks", 0));
    expect(names()).toEqual([]);
  });
});
