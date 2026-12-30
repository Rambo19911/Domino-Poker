// @vitest-environment happy-dom
import { classic, crestFiles, CREST_SIZES, parseCrest, type PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_ROOMS, reduceRooms } from "../../lib/classic/rooms/roomsState";
import { roomScene } from "../../lib/classic/rooms/roomScene";
import { parseCupFrame } from "../../lib/cup/live/frames";
import type { TableMessage } from "../../lib/cup/table/tableState";
import { cupTableView } from "../../lib/cup/table/tableView";
import { seatLoadout } from "../../lib/mp/gameTableView";
import { pokerBotLooks } from "../../lib/seatLooks";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { crestAddress, RIM_CREST_WIDTH } from "../../lib/teams/crest";
import { partAddress, wornCrestLayers } from "../../lib/teams/crestDrawing";
import { wornCrestAddress } from "../../lib/teams/crestUrl";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { fivesFrame, human, playingTable, roomFrame, stateFrame } from "../classic/rooms/frames";
import { publicFrame, seatFrame, seatsOf } from "../cup/table/messages";
import { keyOf } from "../publicKey";

const asked = vi.hoisted(() => [] as string[]);
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async (src: string) => (asked.push(src), new Image()) }));

const OWLS = "3-7-12-4-11-2-v1";
/** In a laurel. */
const LARKS = "1-2-3-4-5-6-v1";
type Four<T> = readonly [T, T, T, T];
/** The last is in a team whose crest only a later release can draw. */
const LOOKS = [
  { back: "back.obsidian-hex", crest: { code: OWLS, setting: 20 } },
  { crest: { code: LARKS, setting: 0 } },
  { slam: "slam.frost" },
  { frame: "frame.clockwork", crest: { code: "3-7-12-4-11-2-v2", setting: 25 } }
] as unknown as Four<PublicLoadout>;

/** As it comes from the server. */
const sent = (message: unknown): unknown => JSON.parse(JSON.stringify(message));

const JANIS = { kind: "user", publicKey: keyOf("u-janis"), displayName: "Janis", avatar: "avatar-03", control: "player", presence: "online" } as const;
const inCup = (looks: Four<PublicLoadout>) => seatsOf({ 0: { loadout: looks[0] }, 1: { ...JANIS, loadout: looks[1] }, 2: { loadout: looks[2] }, 3: { loadout: looks[3] } });
const cup = (frame: typeof seatFrame | typeof publicFrame) => (looks: Four<PublicLoadout>) => {
  const heard = parseCupFrame(sent(frame({ seats: inCup(looks) }))) as { readonly message: TableMessage };
  const { seats } = cupTableView(heard.message, { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
  return [0, 1, 2, 3].map((at) => seats.find(({ gameSeatIndex }) => gameSeatIndex === at)!.loadout);
};

const line = (you: 0 | null) => (looks: Four<PublicLoadout>) => room(looks, you, stateFrame(playingTable(), you));
const fives = (you: 0 | null) => (looks: Four<PublicLoadout>) => room(looks, you, fivesFrame(undefined, you));
function room(looks: Four<PublicLoadout>, you: 0 | null, table: ReturnType<typeof stateFrame>) {
  const seats = looks.map((loadout, seat) => human(`Player ${seat}`, { loadout })) as never;
  const frames = [roomFrame({ state: "PLAYING", seats }, you), table].map((frame) => ({ type: "frame", message: classic.classicServerMessageSchema.parse(sent(frame)), now: 10_000 }) as const);
  const held = [...(you === null ? [{ type: "view", roomId: "room-1" } as const] : []), ...frames].reduce(reduceRooms, EMPTY_ROOMS).room!;
  return roomScene(held, held.table!, 10_000, { bot: "AI" }).seats.map(({ person }) => person.loadout);
}

/** What the page has of each seat's look, once it has read what the server says. */
const TABLES: Readonly<Record<string, (looks: Four<PublicLoadout>) => readonly (PublicLoadout | undefined)[]>> = {
  "a room": (looks) => looks.map((loadout, index) => seatLoadout(sent({ index, kind: "human", isHost: index === 0, isAI: false, loadout }) as never)),
  "the cup": cup(seatFrame),
  "the cup, watched": cup(publicFrame),
  "Classic Domino": line(0),
  "Classic Domino, watched": line(null),
  "All Fives": fives(0),
  "All Fives, watched": fives(null)
};

const TEAMS_OFF: Switches = { isSettled: true, isOn: (key) => key !== "teams" };
/** A thing that shows the crest of its player's team. */
function Thing({ look }: { readonly look: PublicLoadout | undefined }) {
  const crest = useWornCrest(look);
  return <i>{crest === null ? "none" : wornCrestAddress(crest.code)}</i>;
}
const things = (looks: readonly (PublicLoadout | undefined)[], switches = ALL_ON) => (
  <SwitchesContext.Provider value={{ get: () => switches, subscribe: () => () => undefined }}>
    {looks.map((look, seat) => (
      <Thing key={seat} look={look} />
    ))}
  </SwitchesContext.Provider>
);
const shown = (): readonly (string | null)[] => [...document.querySelectorAll("i")].map((thing) => thing.textContent);

afterEach(cleanup);

describe.each(Object.entries(TABLES))("the crest on what a player wears, at a table of %s", (_name, looksAt) => {
  it("is that of their own team, and none for who is in no team or in one whose crest the page cannot read", () => {
    render(things(looksAt(LOOKS)));
    expect(shown()).toEqual([wornCrestAddress(OWLS), wornCrestAddress(LARKS), "none", "none"]);
    // Nothing else of the look is lost with it.
    expect(looksAt(LOOKS)[3]).toEqual({ frame: "frame.clockwork" });
  });

  it("is gone at once for who leaves the team in the middle of the game, and stays for the others", () => {
    const { rerender } = render(things(looksAt(LOOKS)));
    const { crest: _gone, ...left } = LOOKS[0];
    rerender(things(looksAt([left, LOOKS[1], LOOKS[2], LOOKS[3]])));
    expect(shown()).toEqual(["none", wornCrestAddress(LARKS), "none", "none"]);
  });

  it("is on nothing while Teams is switched off, though the page has read the look before", () => {
    const { rerender } = render(things(looksAt(LOOKS)));
    rerender(things(looksAt(LOOKS), TEAMS_OFF));
    expect(shown()).toEqual(["none", "none", "none", "none"]);
  });
});

it("against bots only the player has one", () => {
  render(things([LOOKS[0], ...pokerBotLooks("a game", "epic")]));
  expect(shown()).toEqual([wornCrestAddress(OWLS), "none", "none", "none"]);
});

describe("its picture", () => {
  it("is one for all that is worn at a table: the smallest that is sharp there, and the one the lobby has loaded", () => {
    // On the back of a tile it is 64 px wide; over the gates of an entrance 70, and 90 as it swings out.
    expect([64, 70, 90, RIM_CREST_WIDTH].map((width) => crestAddress(OWLS, width))).toEqual(Array(4).fill(wornCrestAddress(OWLS)));
    expect(new URL(wornCrestAddress(OWLS)).searchParams.get("s")).toBe(String(CREST_SIZES[1]));
  });

  it("is the whole crest, with its laurel", () => {
    expect(new URL(wornCrestAddress(LARKS)).pathname).toBe(`/teams/crest/${LARKS}`);
  });
});

describe("its parts, for what draws each by itself", () => {
  const drawnAt: number[] = [];
  const pen = { drawImage: (_image: unknown, _x: number, _y: number, width: number) => void drawnAt.push(width), getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(4) }) };

  it.each([["with", LARKS], ["without", OWLS]])("are those of the player's crest, %s a laurel, as large as the page has them", async (_with, code) => {
    asked.length = drawnAt.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
    const { shield, pattern, figure, frame, laurel } = await wornCrestLayers(code);
    const files = crestFiles(parseCrest(code)!, true);
    const names = [files.shield.light, files.shield.gloss, files.pattern?.light, files.pattern?.gloss, files.figure, files.frame, files.laurel].filter((file) => typeof file === "string");
    expect([...asked].sort()).toEqual(names.map(partAddress).sort());
    expect([shield.light, pattern?.light, figure, frame].map((part) => part?.width)).toEqual([512, 512, 512, 512]);
    expect(laurel === null).toBe(code === OWLS);
  });
});
