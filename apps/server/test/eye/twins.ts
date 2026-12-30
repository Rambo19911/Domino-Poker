import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { logDirectory } from "./actionLog.js";
import { tileKey, type DominoTile, type EyedTile } from "@domino-poker/core";
import { SEATS, type Seat } from "@domino-poker/core/classic";
import { createSeededRng, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { FOUR } from "../cup/tableWorld.js";
import { seatOf } from "../lightning/wholeGames.js";
import { CupTable, GUEST, planOf, Room, type Frame, type Kind, type Plan, type Side } from "./tables.js";

/**
 * One game played twice, step by step: with Crystal Eye, and without it by the same people, who do the same at the same
 * instants. All that anybody is sent, and all that is logged and stored, has to be the same in both, byte for byte and at
 * the same time; what is more in the first game has to be exactly what this receiver may know, worked out from the game
 * itself. So a leak shows by any sign of it, also by one nobody has thought of: another field, a number that jumps, a
 * frame more or less, a longer one, a later one.
 *
 * That the game without the Eye tells no secret is for the suites of Lightning and of the cup to prove.
 */

// ---- what each may know ----

type Fields = Record<string, unknown>;

const has = (tiles: readonly DominoTile[], one: DominoTile): boolean => tiles.some((tile) => tileKey(tile) === tileKey(one));

/** What lies under the backs of a hand: all but what Lightning has turned up. */
const backsOf = ({ coreState, lightning }: MultiplayerGameState, holder: Seat): readonly DominoTile[] =>
  coreState.players[holder]!.hand.filter((tile) => !has((lightning?.revealed ?? []).map((one) => one.tile), tile));

const usesOfRound = ({ coreState, eye }: MultiplayerGameState): readonly EyedTile[] => (eye?.opened ?? []).filter(({ round }) => round === coreState.currentRound);

/**
 * What the views of a seat, or of who has none, may say of the Eye now. The rule of the game once more, on purpose not
 * with its own functions: a tile is open in its round, until it is played or Lightning turns it up; its value is for who
 * opened it, their mates and its holder; everybody is told how many tiles of each hand are open.
 */
function toldTo(seat: Seat | null, game: MultiplayerGameState): Fields {
  const open = usesOfRound(game).filter(({ target, tile }) => has(backsOf(game, target), tile));
  const eyed = SEATS.map((holder) => backsOf(game, holder).filter((tile) => has(open.map((one) => one.tile), tile)).length);
  return { ...(eyed.some((count) => count > 0) ? { eyed } : {}), ...(seat === null ? {} : toldAlone(seat, game, open)) };
}

function toldAlone(seat: Seat, game: MultiplayerGameState, open: readonly EyedTile[]): Fields {
  const teams = game.eye?.teams ?? [];
  const hasEye = typeof teams[seat] === "number";
  const eyeTiles = open.filter(({ by, target }) => hasEye && teams[by] === teams[seat] && target !== seat).map(({ target, tile }) => ({ seat: target, tile }));
  const ownEyed = backsOf(game, seat).filter((tile) => has(open.map((one) => one.tile), tile));
  return {
    ...(eyeTiles.length > 0 ? { eyeTiles } : {}),
    ...(ownEyed.length > 0 ? { ownEyed } : {}),
    ...(hasEye ? { ownEye: standing(seat, game, eyeTiles.map(({ tile }) => tile)) } : {})
  };
}

/** How the seat's own Eye stands; `known`: the tiles of others that it needs not open any more. */
function standing(seat: Seat, game: MultiplayerGameState, known: readonly DominoTile[]): "waiting" | "ready" | "spent" {
  const { phase, currentPlayerIndex } = game.coreState;
  if (phase !== "bidding" && phase !== "playing") return "waiting";
  if (usesOfRound(game).some(({ by }) => by === seat)) return "spent";
  const isLeft = SEATS.some((holder) => holder !== seat && backsOf(game, holder).some((tile) => !has(known, tile)));
  return game.currentTurn !== undefined && currentPlayerIndex === seat && isLeft ? "ready" : "waiting";
}

const EVERYBODYS = ["eyed"];
const PRIVATE = ["eyeTiles", "ownEyed", "ownEye"];
/** The parts of a frame that may say something of the Eye, and which of its fields; nothing in any other frame. */
function placesOf(frame: Fields): readonly (readonly [Fields, readonly string[]])[] {
  if (frame.type === "STATE_SNAPSHOT") return [[frame.snapshot as Fields, [...EVERYBODYS, ...PRIVATE]]];
  if (frame.type !== "CUP_TABLE" && frame.type !== "CUP_TABLE_PUBLIC") return [];
  const { game, you } = frame.view as { game: Fields; you?: Fields };
  return [[game, EVERYBODYS], ...(you === undefined ? [] : [[you, PRIVATE] as const])];
}

const isView = (payload: string): boolean => /^\{"type":"(STATE_SNAPSHOT|CUP_TABLE|CUP_TABLE_PUBLIC)"/u.test(payload);
const isAnswer = (payload: string): boolean => /^\{"type":"(ERROR|CUP_TABLE_REPLY)"/u.test(payload);

/** Ids that are made up anew for every connection. */
const withoutIds = (text: string): string => text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, "an-id");

// ---- the log ----

/** Whose lines come now. */
let speaking: { lines: string[] } = { lines: [] };
/** Every line of the games without the Eye. */
const loggedWithout = new Set<string>();

/** For a suite to call once: what the server logs is kept for the comparison, and its files are taken away at the end. */
export function listenToTheLog(): void {
  beforeAll(() => {
    for (const method of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...said: unknown[]) => void speaking.lines.push(said.map(String).join(" ")));
    }
  });
  afterAll(() => {
    vi.restoreAllMocks();
    rmSync(logDirectory, { recursive: true, force: true });
  });
}

/** What the files of the log hold that the games without the Eye did not say; the first line of each file names the game. */
export function linesOnlyWithEye(): { readonly read: number; readonly unknown: readonly string[] } {
  const lines = readdirSync(logDirectory).flatMap((file) => readFileSync(join(logDirectory, file), "utf8").trimEnd().split("\n").slice(1));
  return { read: lines.length, unknown: lines.map(withoutIds).filter((line) => !loggedWithout.has(line)) };
}

// ---- side by side ----

/** A leak put in on purpose, to show that the comparison notices it. */
export interface Leak {
  /** What `name` is sent in place of `frames` in one step of the game with the Eye. */
  readonly sent?: (name: string, frames: readonly Frame[], pressed: Pressed | undefined) => readonly Frame[];
  readonly logged?: (lines: readonly string[], pressed: Pressed | undefined) => readonly string[];
  readonly stored?: (text: string) => string;
}

export interface Pressed {
  readonly by: string;
  readonly target: Seat;
  readonly tile: DominoTile;
}

type Happened =
  | "game"
  | "press"
  | "press by a seat that is played for"
  | "press on a tile the other team has open"
  | "press refused"
  | "view of an open tile to who may not know which"
  | "line cut while a tile is open"
  | "page back while a tile is open"
  | "question for what is new before the first press"
  | "server that died"
  | "player who left";

/** What happened in the games, so a suite can show that there was something to find. */
export class Seen {
  private readonly times = new Map<Happened, number>();
  /** Every answer to a press that was refused, by its code. */
  readonly refusals = new Map<string, Set<string>>();

  add(what: Happened): void {
    this.times.set(what, this.often(what) + 1);
  }

  often = (what: Happened): number => this.times.get(what) ?? 0;
}

/** What the game with the Eye may have more in a step than its twin: an answer to one, and the view once more for some. */
interface More {
  /** Who pressed and is answered. */
  readonly answered?: string;
  readonly again?: readonly string[];
  readonly pressed?: Pressed;
}

class Twins {
  /** The last view each was sent in the game without the Eye. */
  private readonly lastViews = new Map<string, string>();
  /** Each press is told by one message of a cup table, and those are numbered. */
  private pressesAtTable = 0;

  constructor(
    readonly withEye: Side,
    readonly without: Side,
    private readonly seen: Seen,
    private readonly leak: Leak
  ) {}

  /** Both do the same. */
  async both(act: (side: Side) => Promise<void> | void, more: () => More = () => ({})): Promise<void> {
    for (const side of [this.without, this.withEye]) {
      speaking = side;
      await act(side);
    }
    this.compare(more());
  }

  /** Both clocks go on to the next instant at which anything waits in either. */
  untilNextTimer(): Promise<void> {
    const next = Math.min(...[this.withEye, this.without].map(({ clock }) => clock.nextFireAt() ?? Number.POSITIVE_INFINITY));
    return this.both(({ clock }) => clock.advance(next - clock.now()));
  }

  /** Only a game with the Eye can do this. */
  alone(act: () => More): void {
    speaking = this.withEye;
    this.compare(act());
  }

  async bothCrash(): Promise<void> {
    await this.both((side) => (side as CupTable).crash());
    // The messages of a table that is opened again are counted anew.
    this.pressesAtTable = 0;
    await this.both((side) => (side as CupTable).openAgain());
  }

  /** Whether anybody at the table may see now that a tile is open. */
  isOneOpen = (): boolean => toldTo(null, this.withEye.game()!).eyed !== undefined;

  private compare({ answered, again = [], pressed }: More): void {
    const { withEye, without, leak } = this;
    if (pressed !== undefined) this.pressesAtTable += 1;
    this.compareAround(pressed);
    const [heard, twin] = [withEye.heard(), without.heard()];
    for (const name of new Set([...heard.keys(), ...twin.keys(), ...again])) {
      const sent = heard.get(name) ?? [];
      const expected = this.sentWithout(name, twin.get(name) ?? []);
      if (again.includes(name)) expected.push(`${without.clock.now()} ${this.viewAgain(name)}`);
      const told = this.toldBeside(name, leak.sent?.(name, sent, pressed) ?? sent, name === answered);
      // Two long lists are compared as two texts; only where they differ is it shown how.
      if (told.join("\n") !== expected.join("\n")) expect(told, `what ${name} is sent`).toEqual(expected);
    }
  }

  /** What is logged, and what those see who are at no table. */
  private compareAround(pressed: Pressed | undefined): void {
    const { withEye, without, leak } = this;
    const lines = without.lines.map(withoutIds);
    expect((leak.logged?.(withEye.lines, pressed) ?? withEye.lines).map(withoutIds), "what is logged").toEqual(lines);
    lines.forEach((line) => loggedWithout.add(line));
    [withEye.lines, without.lines] = [[], []];
    expect(withEye.shownOutside(), "what is shown to those who are not at the table").toBe(without.shownOutside());
  }

  private sentWithout(name: string, frames: readonly Frame[]): string[] {
    const view = frames.filter(({ payload }) => isView(payload)).at(-1);
    if (view !== undefined) this.lastViews.set(name, view.payload);
    return frames.map(({ at, payload }) => `${at} ${withoutIds(payload)}`);
  }

  /** What is left of the frames without the Eye, and without the answer to a press. */
  private toldBeside(name: string, frames: readonly Frame[], isAnswered: boolean): string[] {
    const answers = isAnswered ? frames.filter(({ payload }) => isAnswer(payload)) : [];
    if (isAnswered) this.note(answers);
    return frames.filter((frame) => !answers.includes(frame)).map((frame) => `${frame.at} ${withoutIds(this.withoutEye(name, frame))}`);
  }

  /** The view as it is shown already, with the time it is now. */
  private viewAgain(name: string): string {
    const view = JSON.parse(this.lastViews.get(name)!) as Fields;
    return withoutIds(JSON.stringify({ ...view, serverNow: this.without.clock.now(), ...("events" in view ? { events: [] } : {}) }));
  }

  /** The frame without what its receiver may know of the Eye; that has to be all of it, and nothing else. */
  private withoutEye(name: string, { payload, game }: Frame): string {
    if (!isView(payload)) return this.withoutPresses(payload);
    const frame = JSON.parse(payload) as Fields;
    expect(JSON.stringify(frame), "a frame is written as JSON writes it").toBe(payload);
    const told: Fields = {};
    for (const [place, fields] of placesOf(frame)) {
      for (const field of fields.filter((one) => one in place)) {
        told[field] = place[field];
        delete place[field];
      }
    }
    const expected = toldTo(seatOf(name), game!);
    expect(told, `what ${name} is told of the Eye`).toEqual(expected);
    if (expected.eyed !== undefined && expected.eyeTiles === undefined && expected.ownEyed === undefined) this.seen.add("view of an open tile to who may not know which");
    return this.withoutPresses(JSON.stringify(frame));
  }

  /** The number of a cup table's message as it would be if the presses had not been told. */
  private withoutPresses(payload: string): string {
    return payload.replace(/^(\{"type":"CUP_TABLE[^{[]*?"v":)(\d+)/u, (_all, before: string, v: string) => `${before}${Number(v) - this.pressesAtTable}`);
  }

  private note(answers: readonly Frame[]): void {
    expect(answers, "a press is answered once").toHaveLength(1);
    const { code, requestId: _asked, ...answer } = JSON.parse(answers[0]!.payload) as Fields;
    if (code === undefined) return;
    this.seen.add("press refused");
    const known = this.seen.refusals.get(code as string) ?? new Set();
    this.seen.refusals.set(code as string, known.add(JSON.stringify(answer)));
  }

  expectTheSameStored(): void {
    const stored = this.withEye.stored();
    expect(this.leak.stored?.(stored) ?? stored, "what is stored").toBe(this.without.stored());
  }
}

/** Plays game `n` of a kind to its end, both ways, and compares after every step. */
export async function playTwice(kind: Kind, n: number, seen: Seen, leak: Leak = {}): Promise<void> {
  const plan = planOf(kind, n);
  const [withEye, without] = [true, false].map((hasEye) => (kind === "room" ? new Room(plan, hasEye) : new CupTable(plan, hasEye))) as [Room, Room] | [CupTable, CupTable];
  const twins = new Twins(withEye, without, seen, leak);
  await twins.both((side) => (side as Room | CupTable).open());
  await new Players(kind, plan, twins, seen).play();
  twins.expectTheSameStored();
  seen.add("game");
}

/** What the people of one game do. All chance comes from the game's number. */
class Players {
  private readonly random: () => number;
  private requests = 0;
  /** Whose line is cut now, until which step. */
  private away: { readonly name: string; readonly until: number } | undefined;
  /** What is done once in a game, and has been. */
  private readonly done = new Set<Happened>();

  constructor(
    private readonly kind: Kind,
    private readonly plan: Plan,
    private readonly twins: Twins,
    private readonly seen: Seen
  ) {
    this.random = createSeededRng(`the people of ${kind} ${plan.n}`);
  }

  private pick = (count: number): number => Math.floor(this.random() * count);
  private get game(): MultiplayerGameState {
    return this.twins.withEye.game()!;
  }
  private isThere = (name: string): boolean => this.twins.withEye.atTable().includes(name);

  async play(): Promise<void> {
    const { twins, plan } = this;
    const idle = plan.idle === undefined ? [] : [FOUR[plan.idle]!];
    for (let steps = 0; !twins.withEye.isOver(); steps += 1) {
      if (steps > 2_000) throw new Error("The game did not end.");
      await this.comeAndGo(steps);
      await this.pressForNothing();
      await this.askForNews();
      this.pressInTurn();
      const turn = this.seatInTurn();
      const mover = turn === undefined ? undefined : FOUR[turn];
      if (mover !== undefined && this.isThere(mover) && !idle.includes(mover)) await twins.both((side) => side.move(mover));
      else await twins.untilNextTimer();
    }
  }

  private async comeAndGo(steps: number): Promise<void> {
    const { twins, plan } = this;
    if (this.away !== undefined) {
      if (steps < this.away.until) return;
      await this.comeBack(this.away.name);
      this.away = undefined;
    }
    if (!twins.isOneOpen()) return;
    const cut = FOUR[plan.cut]!;
    if (this.isThere(cut) && this.pick(3) === 0) {
      await this.once("line cut while a tile is open", async () => {
        this.away = { name: cut, until: steps + 1 + this.pick(6) };
        await twins.both((side) => side.cut(cut));
      });
    }
    if (this.away !== undefined || this.game.coreState.currentRound !== 2) return;
    if (plan.crashes) await this.once("server that died", () => twins.bothCrash());
    if (plan.leaves !== undefined) await this.once("player who left", () => twins.both((side) => (side as Room).leave(FOUR[plan.leaves!]!)));
  }

  private async once(what: Happened, act: () => Promise<void>): Promise<void> {
    if (this.done.has(what)) return;
    this.done.add(what);
    this.seen.add(what);
    await act();
  }

  private async comeBack(name: string): Promise<void> {
    const { twins, seen } = this;
    if (twins.isOneOpen()) seen.add("page back while a tile is open");
    const steps = [twins.withEye.comeBack(name), twins.without.comeBack(name)] as const;
    for (const [at] of steps[0].entries()) {
      await twins.both((side) => steps[side === twins.withEye ? 0 : 1][at]!(), () => ({ again: this.kind === "room" && at === 2 && twins.isOneOpen() ? [name] : [] }));
    }
  }

  /** A press by who has no Eye, out of turn or by who only looks on: it is refused with the Eye as it is without. */
  private async pressForNothing(): Promise<void> {
    if (this.pick(4) > 0) return;
    const { twins, plan } = this;
    const turn = this.seatInTurn();
    const mayPress = turn === undefined || plan.teams[turn] === null ? undefined : FOUR[turn];
    const names = [...twins.withEye.atTable(), GUEST].filter((name) => name !== mayPress);
    const [name, target, back, id] = [names[this.pick(names.length)]!, this.pick(4) as Seat, this.pick(7), this.newId()];
    await twins.both((side) => side.press(name, target, back, id));
  }

  /** A page in a room asks what it has missed, and it has missed nothing: only while a tile is open is it shown the view for that. */
  private async askForNews(): Promise<void> {
    if (this.kind === "cup" || this.pick(8) > 0) return;
    const { twins, seen } = this;
    const names = twins.withEye.atTable();
    const name = names[this.pick(names.length)]!;
    if (this.game.eye!.opened.length === 0) seen.add("question for what is new before the first press");
    await twins.both((side) => (side as Room).askAnew(name), () => ({ again: twins.isOneOpen() ? [name] : [] }));
  }

  private seatInTurn(): Seat | undefined {
    const { currentTurn, coreState } = this.game;
    return currentTurn === undefined ? undefined : (coreState.currentPlayerIndex as Seat);
  }

  /** Whoever has the turn and the Eye may press, whether they still can or not, and sometimes the same press comes twice. */
  private pressInTurn(): void {
    const seat = this.seatInTurn();
    if (seat === undefined || this.plan.teams[seat] === null || !this.isThere(FOUR[seat]!) || this.pick(2) === 0) return;
    const by = FOUR[seat]!;
    const [target, back, id] = [((seat + (this.pick(12) === 0 ? 0 : 1 + this.pick(3))) % 4) as Seat, this.pick(this.pick(3) === 0 ? 7 : 2), this.newId()];
    this.press(by, target, back, id);
    if (this.pick(3) === 0) this.press(by, target, back, id);
  }

  private press(by: string, target: Seat, back: number, id: string): void {
    const { twins, kind, seen } = this;
    const { opened } = this.game.eye!;
    twins.alone(() => {
      twins.withEye.press(by, target, back, id);
      const now = this.game.eye!.opened;
      if (now.length === opened.length) {
        // A room answers a press it has taken already with the view, the cup with its "ok" once more.
        return kind === "room" && this.taken.has(id) ? { again: [by] } : { answered: by };
      }
      this.taken.add(id);
      const { tile, round } = now.at(-1)!;
      seen.add("press");
      if (twins.withEye.isPlayedFor(seatOf(by)!)) seen.add("press by a seat that is played for");
      if (opened.some((one) => one.round === round && tileKey(one.tile) === tileKey(tile))) seen.add("press on a tile the other team has open");
      return { ...(kind === "cup" ? { answered: by } : {}), again: twins.withEye.atTable(), pressed: { by, target, tile } };
    });
  }
  private readonly taken = new Set<string>();

  private newId = (): string => `eye-${(this.requests += 1)}`;
}

/** What has to happen in ten games of a kind, or they would prove nothing. */
const IN_TEN: Readonly<Record<Kind, readonly Happened[]>> = {
  room: ["question for what is new before the first press", "player who left"],
  cup: ["server that died"]
};
const IN_ANY_TEN: readonly Happened[] = [
  "press",
  "press by a seat that is played for",
  "press on a tile the other team has open",
  "press refused",
  "page back while a tile is open"
];

/** Fifty games of a kind, ten to a test: one test of them all would come near its time on a slow computer. */
export function itPlaysFiftyGamesTwice(kind: Kind): void {
  it.each([0, 10, 20, 30, 40])("in ten whole games, from number %i on", async (first) => {
    const seen = new Seen();
    for (let n = first; n < first + 10; n += 1) await playTwice(kind, n, seen);

    expect(seen.often("game")).toBe(10);
    for (const what of [...IN_ANY_TEN, ...IN_TEN[kind]]) expect(seen.often(what), what).toBeGreaterThan(0);
    expect(seen.often("view of an open tile to who may not know which")).toBeGreaterThan(1_000);
    // A refusal says the same whatever lies under the backs and whoever else has the Eye.
    expect([...seen.refusals].map(([code, answers]) => [code, answers.size])).toEqual([...seen.refusals.keys()].map((code) => [code, 1]));
    expect([...seen.refusals.keys()].sort()).toEqual(["eye_no_such_back", "eye_used"]);

    const { read, unknown } = linesOnlyWithEye();
    expect(read).toBeGreaterThan(1_000);
    expect(unknown).toEqual([]);
  });
}
