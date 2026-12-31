import { league } from "@domino-poker/shared";

import { LeagueService, type LeagueAction, type LeagueOpening, type LeagueServiceDeps } from "../../src/league/LeagueService.js";
import type { Joining, LeagueDay, LeagueGroup, LeagueRun, RunSave, RunStart } from "../../src/league/LeagueStore.js";
import type { LeagueTableOutcome, LeagueTableView } from "../../src/league/LeagueTable.js";
import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import { lightningOwners } from "../../src/store/lightning.js";
import { FakeClock } from "../cup/fakeClock.js";
import { on } from "./leagueWorld.js";
import { actFor, DAY, isPersonsTurn, isTaken, PACE, RunInMemory, type PersonsHelp } from "./tableWorld.js";

export type ServiceStore = LeagueServiceDeps["store"];
export type StoreCall = keyof ServiceStore;

/** One group for everybody, by the rules of the real store. */
export class StoreInMemory implements ServiceStore {
  readonly runs = new Map<string, RunInMemory>();
  readonly deleted = new Set<string>();

  run(userId: string, day: string): LeagueRun | undefined {
    return this.runs.get(`${userId}/${day}`)?.run;
  }

  async join(userId: string): Promise<Joining> {
    return this.deleted.has(userId) ? { status: "gone" } : { status: "in", groupId: DAY.groupId, level: 1 };
  }

  async openDay(_groupId: string, day: string): Promise<LeagueDay> {
    return { ...DAY, day };
  }

  async openRun(start: RunStart): Promise<LeagueRun> {
    if (this.deleted.has(start.userId)) throw new Error("there is no such account");
    const key = `${start.userId}/${start.day}`;
    if (!this.runs.has(key)) this.runs.set(key, new RunInMemory({ ...start, actions: [], hints: [], rev: 0, state: "playing" }));
    return this.runs.get(key)!.run;
  }

  async runOn(userId: string, day: string): Promise<LeagueRun | undefined> {
    return this.run(userId, day);
  }

  async saveRun(save: RunSave): Promise<boolean> {
    return this.runs.get(`${save.userId}/${save.day}`)!.saveRun(save);
  }

  async expireRuns(now: number): Promise<void> {
    for (const kept of this.runs.values()) {
      if (kept.run.state === "playing" && kept.run.day < league.dayOf(now)) kept.run = { ...kept.run, state: "expired" };
    }
  }

  async groupOf(userId: string): Promise<LeagueGroup | undefined> {
    if (this.deleted.has(userId)) return undefined;
    const ids = new Set([...this.runs.values()].map(({ run }) => run.userId));
    const daysOf = (id: string): [string, number][] => [...this.runs.values()].flatMap(({ run }) => (run.userId === id && run.state === "finished" ? [[run.day, run.points]] : []));
    return {
      members: [...ids].map((id) => ({ userId: id, publicKey: id as never, name: id, avatar: "avatar-01", level: 1, days: new Map(daysOf(id)), hasPlayedToday: false })),
      bots: new Map()
    };
  }
}

/** The devices of some accounts at one server. All that runs is over when a method here has ended. */
export class ServiceWorld {
  readonly told: { readonly userId: string; readonly standing: LeagueStanding }[] = [];
  readonly logs: string[] = [];
  readonly calls: StoreCall[] = [];
  /** What each account has bought, by account; and who is in a team that has Crystal Eye. */
  readonly bought = new Map<string, readonly string[]>();
  readonly withEye = new Set<string>();
  /** What the person does before the bid or the move of a turn. */
  help: (view: LeagueTableView) => PersonsHelp | undefined = () => undefined;
  /** Runs before each call of the store: what it throws or waits for, the call throws or waits for. */
  before: (call: StoreCall) => Promise<void> | void = () => undefined;
  /** The switch of the league. */
  isOn = true;
  /** How late the timers are. */
  lateMs = 0;
  readonly service: LeagueService;
  private underWay = 0;
  private requests = 0;
  /** A game or a wait that never ends must fail a test, not hang it. */
  private stepsLeft = 20_000;

  constructor(
    store: ServiceStore = new StoreInMemory(),
    readonly clock = new FakeClock(on(0)),
    /** Is told what the devices are told, after `told`. */
    tell: (userId: string, standing: LeagueStanding) => void = () => undefined,
    dayOpened: () => void = () => undefined,
    dayBegan: () => void = () => undefined
  ) {
    this.service = new LeagueService({
      store: this.watched(store),
      clock: this.now,
      createScheduler: this.clock.createScheduler,
      pace: PACE,
      isOn: () => this.isOn,
      lightningOwners: lightningOwners(async (userId) => this.boughtBy(userId)),
      eyeOwners: async (userIds) => new Map(userIds.filter((userId) => this.withEye.has(userId)).map((userId) => [userId, "a-team"])),
      listOwnedItems: async (userId) => this.boughtBy(userId),
      tell: (userId, standing) => {
        this.told.push({ userId, standing });
        tell(userId, standing);
      },
      dayOpened,
      dayBegan,
      log: (line) => this.logs.push(line)
    });
  }

  readonly now = (): number => this.clock.now() + this.lateMs;

  toldTo(userId: string): readonly LeagueStanding[] {
    return this.told.filter((news) => news.userId === userId).map(({ standing }) => standing);
  }

  async open(userId: string): Promise<LeagueOpening> {
    const opening = await this.service.open(userId);
    await this.quiet();
    return opening;
  }

  async view(userId: string): Promise<LeagueTableView> {
    const opening = await this.open(userId);
    if (opening.status !== "playing") throw new Error(`${userId} has no table: ${opening.status}`);
    return opening.view;
  }

  /** The time goes on, and with every timer what comes of it is over before the next. */
  async pass(ms: number): Promise<void> {
    const until = this.clock.now() + ms;
    for (let next = this.clock.nextFireAt(); next !== undefined && next <= until; next = this.clock.nextFireAt()) {
      this.clock.advance(Math.max(0, next - this.clock.now()));
      await this.quiet();
    }
    this.clock.advance(until - this.clock.now());
  }

  /** The next timer goes off. */
  async tick(): Promise<void> {
    await this.pass(this.clock.nextFireAt()! - this.clock.now());
  }

  /** The person's bid or move, or what comes before it. */
  async act(userId: string, view: LeagueTableView): Promise<LeagueTableOutcome> {
    const say = (action: LeagueAction): Promise<LeagueTableOutcome> => this.service.command(userId, { requestId: `r${(this.requests += 1)}`, turnId: view.turnId!, ...action });
    const help = this.help(view);
    return help === undefined ? actFor(view, say) : isTaken(await say(help));
  }

  private boughtBy(userId: string): readonly string[] {
    return this.bought.get(userId) ?? [];
  }

  /** The account plays until `done`, or until it has no table any more. */
  async play(userId: string, done: (view: LeagueTableView) => boolean = () => false): Promise<void> {
    for (let opening = await this.open(userId); opening.status === "playing" && !done(opening.view); opening = await this.open(userId)) {
      if (isPersonsTurn(opening.view)) await this.act(userId, opening.view);
      else await this.tick();
      await this.quiet();
    }
  }

  /** Waits until the store is asked nothing more. */
  async quiet(): Promise<void> {
    if ((this.stepsLeft -= 1) < 0) throw new Error("this goes on without an end");
    for (let idle = 0; idle < 3; idle = this.underWay === 0 ? idle + 1 : 0) await new Promise((resolve) => setImmediate(resolve));
  }

  private watched(store: ServiceStore): ServiceStore {
    const watch =
      <A extends unknown[], T>(call: StoreCall, ask: (...args: A) => Promise<T>) =>
      async (...args: A): Promise<T> => {
        this.calls.push(call);
        this.underWay += 1;
        try {
          await this.before(call);
          return await ask(...args);
        } finally {
          this.underWay -= 1;
        }
      };
    return {
      join: watch("join", (...args) => store.join(...args)),
      openDay: watch("openDay", (...args) => store.openDay(...args)),
      openRun: watch("openRun", (...args) => store.openRun(...args)),
      runOn: watch("runOn", (...args) => store.runOn(...args)),
      saveRun: watch("saveRun", (...args) => store.saveRun(...args)),
      expireRuns: watch("expireRuns", (...args) => store.expireRuns(...args)),
      groupOf: watch("groupOf", (...args) => store.groupOf(...args))
    };
  }
}
