import type { league } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import type { LeagueDay } from "../../src/league/LeagueStore.js";
import type { LeagueTableView } from "../../src/league/LeagueTable.js";
import { nameOf, namesIn } from "../cup/secrecy.js";
import { dayName } from "./leagueWorld.js";
import { NetWorld } from "./netWorld.js";
import { StoreInMemory } from "./serviceWorld.js";
import { DAY, helpIn, isPersonsTurn } from "./tableWorld.js";

/**
 * One game of the league played twice at the same instants, with Crystal Eye and without it, by a person who does the same.
 * Every frame has to be the same in both, byte for byte; what is more in the first game has to be the tile that was opened,
 * and nothing else, worked out from what was played later. So a leak shows by any sign, also one nobody has thought of.
 */

vi.setConfig({ testTimeout: 120_000 });

const ANN = "account-of-ann";
const BOB = "account-of-bob";
const EVERYTHING_BOUGHT = ["slam.lightning", "bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"];
const EYES = ["eyed", "eyeTiles", "ownEye"];
type Page = Awaited<ReturnType<NetWorld["seated"]>>;
type Seat = 0 | 1 | 2 | 3;

/** Another deal and other dealers for each game. */
class StoreOfDay extends StoreInMemory {
  constructor(private readonly nr: number) {
    super();
  }

  get secrets(): readonly string[] {
    return [this.seed, JSON.stringify(this.dealers), DAY.groupId, ANN];
  }

  override async openDay(_groupId: string, day: string): Promise<LeagueDay> {
    return { ...DAY, day, seed: this.seed, dealers: this.dealers };
  }

  private get seed(): string {
    return this.nr.toString(16).padStart(64, "5eed");
  }

  private get dealers(): readonly number[] {
    return Array.from({ length: 7 }, (_, round) => (this.nr + round) % 4);
  }
}

/** A frame as it was sent, or as a fault put in by hand changes it. */
type Leak = (text: string) => string;

/** One of the two games, on two devices of the account. */
class Side {
  private constructor(
    readonly store: StoreOfDay,
    readonly world: NetWorld,
    readonly pages: readonly [Page, Page],
    private readonly other: Page
  ) {}

  static async sitDown(nr: number, hasEye: boolean): Promise<Side> {
    const store = new StoreOfDay(nr);
    const world = new NetWorld(store);
    world.server.bought.set(ANN, EVERYTHING_BOUGHT);
    if (hasEye) world.server.withEye.add(ANN);
    return new Side(store, world, [await world.seated(ANN), await world.seated(ANN)], await world.seated(BOB));
  }

  get view(): LeagueTableView {
    return this.pages[0].view();
  }

  /** How many frames were sent to the account's devices and to the page of somebody else in the group. */
  heard(): readonly number[] {
    return [...this.pages, this.other].map(({ heard }) => heard.length);
  }

  /** A hint, or the bid or the move. */
  async turn(): Promise<void> {
    const help = helpIn({ ...this.view, ownEye: undefined });
    if (help === undefined) return void (await this.pages[0].takeTurn(() => this.world.server.quiet()));
    this.pages[0].act(help);
    await this.world.server.quiet();
  }

  async press(seat: Seat, back: number): Promise<void> {
    this.pages[0].say({ type: "LEAGUE_OPEN_EYE", requestId: `press-${this.view.currentRound}`, turnId: this.view.turnId, seat, back });
    await this.world.server.quiet();
  }
}

interface Press {
  readonly round: number;
  readonly target: Seat;
  /** What the answer to it said. */
  readonly tile: LeagueTableView["hand"][number];
}

/** What a view may say of the Eye, given who holds what. */
function toldOfTheEye(view: LeagueTableView, press: Press | undefined, heldBy: (seat: number) => readonly string[]): Partial<LeagueTableView> {
  const isRunning = view.phase === "bidding" || view.phase === "playing";
  if (press === undefined) return { ownEye: isPersonsTurn(view) ? "ready" : "waiting" };
  const isUnderItsBack = heldBy(press.target).includes(nameOf(press.tile)) && !namesIn(view.revealed).includes(nameOf(press.tile));
  const ownEye = isRunning ? "spent" : "waiting";
  if (!isUnderItsBack) return { ownEye };
  const seats = [0, 1, 2, 3].map((seat) => (seat === press.target ? 1 : 0)) as unknown as [number, number, number, number];
  return { eyed: seats, eyeTiles: [{ seat: press.target, tile: press.tile }], ownEye };
}

const without = (frame: { view?: object }): string =>
  JSON.stringify(frame.view === undefined ? frame : { ...frame, view: Object.fromEntries(Object.entries(frame.view).filter(([field]) => !EYES.includes(field))) });

interface Seen {
  hiddenTiles: number;
  presses: number;
  revealed: number;
  viewsWithAnOpenTile: number;
}

async function playTwice(nr: number, seen: Seen, leak: Leak = (text) => text): Promise<void> {
  const [withEye, plain] = [await Side.sitDown(nr, true), await Side.sitDown(nr, false)];
  const both = [withEye, plain];
  const presses: Press[] = [];
  /** By device: which frames of the game with the Eye are answers to a press. */
  const answers = [new Set<number>(), new Set<number>()] as const;

  while (withEye.pages[0].last()!.type === "LEAGUE_TABLE") {
    const { view } = withEye;
    expect(view.turnId).toBe(plain.view.turnId);
    const at = view.phase === "bidding" ? 0 : view.completedTricks.length + 1;
    const mayPress = isPersonsTurn(view) && view.ownEye === "ready" && at === (nr + view.currentRound * 3) % 7;
    if (mayPress) {
      const before = withEye.heard();
      const target = (1 + ((nr + view.currentRound) % 3)) as Seat;
      await withEye.press(target, 0);
      // Both devices are told once, and nobody else hears anything.
      expect(withEye.heard()).toEqual([before[0]! + 1, before[1]! + 1, before[2]]);
      answers.forEach((frames, device) => frames.add(before[device]!));
      presses.push({ round: view.currentRound, target, tile: withEye.view.eyeTiles![0]!.tile });
    }
    for (const side of both) {
      if (isPersonsTurn(side.view)) await side.turn();
      else await side.world.server.tick();
    }
  }
  seen.presses += presses.length;

  const holders = new Map<string, number>();
  for (const { view } of plain.pages[0].tables()) {
    if (view.phase !== "roundEnd") continue;
    for (const { tile, playerIndex } of view.completedTricks.flat()) holders.set(`${view.currentRound}/${nameOf(tile)}`, playerIndex);
  }
  expect(holders.size).toBe(7 * 28);

  for (const device of [0, 1] as const) {
    const texts = withEye.pages[device].heard.map(leak);
    // WELCOME is of the connection, not of the game.
    const ofGame = (text: string): boolean => text.startsWith('{"type":"LEAGUE_');
    const stripped = texts.filter((text, n) => ofGame(text) && !answers[device].has(n)).map((text) => without(JSON.parse(text)));
    expect(stripped, "a frame tells more than the views may").toEqual(plain.pages[device].heard.filter(ofGame));

    let round = 0;
    let isOpen = false;
    texts.forEach((text, n) => {
      if (!ofGame(text)) return;
      expect(JSON.stringify(JSON.parse(text)), "a frame is as JSON writes it").toBe(text);
      for (const secret of withEye.store.secrets) expect(text).not.toContain(secret);
      const frame = JSON.parse(text) as league.ServerMessage;
      if (frame.type !== "LEAGUE_TABLE") return;
      const { view } = frame;
      if (view.currentRound !== round) [round, isOpen] = [view.currentRound, false];
      isOpen ||= answers[device].has(n);

      const played = namesIn([view.completedTricks, view.currentTrick]);
      const heldBy = (seat: number): readonly string[] =>
        [...holders].filter(([key, holder]) => holder === seat && key.startsWith(`${round}/`)).map(([key]) => key.slice(2)).filter((name) => !played.includes(name));
      const press = isOpen ? presses.find((one) => one.round === round) : undefined;
      const told = toldOfTheEye(view, press, heldBy);
      expect(Object.fromEntries(Object.entries(view).filter(([field]) => EYES.includes(field))), "what is told of the Eye").toEqual(told);

      // Lightning: the charged tile is the person's own, and one that lies face up is in the hand it names.
      expect(namesIn(view.hand).sort()).toEqual([...heldBy(0)].sort());
      expect(namesIn(view.hand)).toEqual(expect.arrayContaining(namesIn(view.chargedTile)));
      for (const { seat, tile } of view.revealed ?? []) expect(heldBy(seat)).toContain(nameOf(tile));
      const open = [...namesIn(view.revealed), ...namesIn(told.eyeTiles)];
      const hidden = [1, 2, 3].flatMap(heldBy).filter((name) => !open.includes(name));
      expect(namesIn(view).filter((name) => hidden.includes(name)), "a tile that another seat still hides").toEqual([]);

      seen.hiddenTiles += hidden.length;
      seen.revealed += view.revealed?.length ?? 0;
      seen.viewsWithAnOpenTile += told.eyeTiles === undefined ? 0 : 1;
    });
  }

  expect(both.map(({ store }) => store.run(ANN, dayName(0)))).toMatchObject([
    { state: "finished", lightning: true, eye: true },
    { state: "finished", lightning: true, eye: false }
  ]);
  for (const { world } of both) expect([world.logs, world.server.logs]).toEqual([[], []]);
}

const nothing = (): Seen => ({ hiddenTiles: 0, presses: 0, revealed: 0, viewsWithAnOpenTile: 0 });

describe("a game of the league with Crystal Eye is, but for the tile that was opened, the same game without it", () => {
  it.each([0, 20, 40, 60, 80])("in twenty whole games, from number %i on", async (first) => {
    const seen = nothing();
    for (let nr = first; nr < first + 20; nr += 1) await playTwice(nr, seen);

    expect(seen.presses).toBeGreaterThan(100);
    expect(seen.revealed).toBeGreaterThan(100);
    expect(seen.viewsWithAnOpenTile).toBeGreaterThan(1_000);
    expect(seen.hiddenTiles).toBeGreaterThan(100_000);
  });
});

describe("the comparison notices", () => {
  it.each<[string, RegExp, Leak]>([
    ["a tile in a field nobody has named", /more than the views may/u, (text) => text.replace('"ownEye":"spent"', '"ownEye":"spent","lies":{"side1":6,"side2":6}')],
    ["a second tile among those that are open", /what is told of the Eye/u, (text) => text.replace('"eyeTiles":[', '"eyeTiles":[{"seat":1,"tile":{"side1":6,"side2":6}},')],
    ["an Eye that is said to be ready when it is spent", /what is told of the Eye/u, (text) => text.replace('"ownEye":"spent"', '"ownEye":"ready"')],
    ["a frame that is longer by a blank", /as JSON writes it/u, (text) => (text.includes('"ownEye"') ? `${text} ` : text)]
  ])("%s", async (_what, found, leak) => {
    await expect(playTwice(1, nothing(), leak)).rejects.toThrow(found);
  });
});
