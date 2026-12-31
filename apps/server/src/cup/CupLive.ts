import { cup, maxIdentifierLength } from "@domino-poker/shared";

import type { ExtensionLink } from "../net/GatewayExtension.js";
import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import type { ListLooks } from "../store/LoadoutService.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { CupStore } from "./CupStore.js";
import { failureKind } from "./failureKind.js";
import type { PlayersPage, PlayersQuery } from "./PostgresCupLiveStore.js";

/**
 * The cup's live topics over the socket (`@domino-poker/shared` `cup/live`).
 * A thin publisher: once a second it reads the rows and the live tables,
 * builds every topic with the shared pure functions, and sends each change
 * once, as one frame made once for every connection subscribed to it.
 *
 * - One version `v` counts the changes of the shared topics. It starts at the
 *   boot instant times 1000, so a version from before a restart is never taken
 *   for one of now, and the client is sent the topic whole.
 * - The last `RING_SIZE` deltas are kept: a connection that comes back with
 *   `have` is sent the deltas it missed, or the topic whole.
 * - A topic whole is sent from a queue, `SNAPSHOTS_PER_STEP` connections at a
 *   step, so a thousand connections that move to the next stage together do not
 *   fill the socket in one burst. Meanwhile they are sent no delta of it: the
 *   topic they are sent is the one of that moment.
 * - What is kept of a topic whole has no clock in it: it may be sent much later,
 *   and `now` is the clock of the sending.
 * - A connection too slow to take what is sent is closed by the gateway, to
 *   come back with `have`.
 *
 * Guests are sent `summary`, the stages and the race, and may page the lists:
 * what owner decision 22 lets them see. `me` is the account's own.
 */

export const RING_SIZE = 256;
export const SNAPSHOTS_PER_STEP = 50;
/** How often `tick` is called: changes of a topic within a second go out as one delta. */
export const TICK_MS = 1_000;
/** Requests a connection may make in a burst, and then one per this many ms: five a second. */
const REQUEST_BURST = 5;
const REQUEST_REFILL_MS = 200;

/** A row of the champions list and the account it is of, which goes to nobody. */
export type ChampionFact = { readonly userId: string; readonly row: cup.ChampionRow } | { readonly userId: null; readonly row: cup.GoneChampionRow };

/** The rows the topics are made of. */
export interface CupLiveRows {
  played(): Promise<cup.PlayedFacts | undefined>;
  balances(userIds: readonly string[]): Promise<ReadonlyMap<string, number>>;
  players(query: PlayersQuery): Promise<PlayersPage>;
  champions(limit: number): Promise<readonly ChampionFact[]>;
  /** How many champions still have their account: fewer once one is deleted. */
  championsLeft(): Promise<number>;
}

export interface CupLiveDeps {
  readonly store: Pick<CupStore, "currentCup" | "donatedBy" | "field" | "lastSettled" | "patrons"> & {
    accounts(cupId: string, userIds: readonly string[]): Promise<ReadonlyMap<string, cup.AccountInCup>>;
  };
  readonly rows: CupLiveRows;
  /** The balance of an account with no balance row yet: the wallet's own read, which gives the first coins. */
  readonly balance: (userId: string) => Promise<number>;
  /** The live tables of a cup on this server. */
  readonly tables: { publicViews(cupId: string): readonly { readonly view: cup.PublicTableView; readonly watchers: number }[] };
  /** What the champions wear; without it no row says. */
  readonly listLooks?: ListLooks | undefined;
  /** Who plays best in the cup that is played; without it nobody is told. */
  readonly best?: ((played: cup.PlayedFacts) => readonly cup.BestPlayer[] | undefined) | undefined;
  readonly clock: Clock;
  readonly log?: (line: string) => void;
  /** Runs the next step of the snapshot queue; `setImmediate` unless a test steps it. */
  readonly defer?: (step: () => void) => void;
}

type SharedData = Exclude<cup.TopicData, { readonly topic: "me" }>;

interface Published {
  readonly v: number;
  readonly body: SharedData;
}

interface Delta {
  readonly topic: cup.SharedTopic;
  readonly from: number;
  readonly frame: string;
}

interface Subscriber {
  topics: ReadonlySet<cup.LiveTopic>;
  /** Topics to be sent whole: none of their deltas go out before. */
  readonly waiting: Set<cup.LiveTopic>;
  readonly bucket: TokenBucket;
}

/** A topic to be sent whole, at version `v`: its data made into JSON once, for every connection that is sent it. */
interface Whole {
  readonly topic: cup.LiveTopic;
  readonly v: number;
  readonly json: string;
}

const stageTopic = (index: number): `stage:${number}` => `stage:${index}`;
const indexOf = (topic: cup.LiveTopic): number | undefined => (topic.startsWith("stage:") ? Number(topic.slice(6)) : undefined);
const frameOf = (message: cup.LiveServerMessage): string => JSON.stringify(message);
/** `now`: the clock as the frame is sent, not as `json` was made. */
const wholeFrame = ({ topic, v, json }: Whole, now: number): string => {
  const head: Omit<cup.LiveSnapshotMessage, "data"> = { type: "CUP_SNAPSHOT", topic, v, now };
  return `${JSON.stringify(head).slice(0, -1)},"data":${json}}`;
};
const requestIdOf = (frame: unknown): string | undefined => {
  const id = typeof frame === "object" && frame !== null && "requestId" in frame ? frame.requestId : undefined;
  return typeof id === "string" && id.length > 0 && id.length <= maxIdentifierLength ? id : undefined;
};

export class CupLive {
  private readonly deps: CupLiveDeps;
  private readonly log: (line: string) => void;
  private readonly defer: (step: () => void) => void;
  private v: number;
  private readonly published = new Map<cup.SharedTopic, Published>();
  private readonly ring: Delta[] = [];
  private readonly subscribers = new Map<ExtensionLink, Subscriber>();
  /** Connections with a topic waiting to be sent whole, in the order they asked. */
  private readonly queue = new Set<ExtensionLink>();
  /** `me` of every account that follows it, as it was sent last. */
  private readonly mine = new Map<string, Whole>();
  /** The shared topics that were sent whole since the last tick. */
  private readonly snapshots = new Map<cup.SharedTopic, Whole>();
  private champions: { readonly key: string; readonly rows: readonly ChampionFact[] } | undefined;
  private lastId: string | undefined;
  private ticking = false;
  private scheduled = false;

  constructor(deps: CupLiveDeps) {
    this.deps = deps;
    this.log = deps.log ?? ((line) => console.log(line));
    this.defer = deps.defer ?? ((step) => setImmediate(step));
    this.v = deps.clock() * 1000;
  }

  // ---- for the gateway ----

  connected(link: ExtensionLink): void {
    this.subscribers.set(link, { topics: new Set(), waiting: new Set(), bucket: createTokenBucket(REQUEST_BURST, this.deps.clock()) });
  }

  disconnected(link: ExtensionLink): void {
    // Its place in the queue goes at the next step.
    this.subscribers.delete(link);
  }

  message(link: ExtensionLink, frame: unknown): void {
    const subscriber = this.subscribers.get(link);
    if (subscriber === undefined) {
      return;
    }
    const requestId = requestIdOf(frame);
    const refuse = (code: cup.LiveErrorCode): void => link.send(frameOf({ type: "CUP_LIVE_ERROR", ...(requestId !== undefined ? { requestId } : {}), code }));
    if (!takeToken(subscriber.bucket, this.deps.clock(), REQUEST_BURST, REQUEST_REFILL_MS)) {
      return refuse("CUP_LIVE_RATE_LIMITED");
    }
    const parsed = cup.liveClientMessageSchema.safeParse(frame);
    if (!parsed.success) {
      return refuse("CUP_LIVE_BAD_REQUEST");
    }
    const request = parsed.data;
    switch (request.type) {
      case "CUP_SUBSCRIBE":
        return this.subscribe(link, subscriber, request.topics, request.have ?? {});
      case "CUP_PLAYERS":
        return void this.answer(link, request.requestId, async () => {
          const page = await this.deps.rows.players({ q: request.q ?? "", filter: request.filter ?? "all", cursor: request.cursor, limit: cup.PLAYERS_PAGE_SIZE });
          return { type: "CUP_PLAYERS_PAGE", requestId: request.requestId, ...page };
        });
      case "CUP_CHAMPIONS":
        return void this.answer(link, request.requestId, async () => ({ type: "CUP_CHAMPIONS_LIST", requestId: request.requestId, rows: await this.championRows() }));
    }
  }

  // ---- the topics ----

  /** Reads the rows and the live tables, and sends what changed. Does nothing while nobody is subscribed, or while the last tick still runs. */
  async tick(): Promise<void> {
    if (this.ticking || ![...this.subscribers.values()].some((subscriber) => subscriber.topics.size > 0)) {
      return;
    }
    this.ticking = true;
    try {
      await this.publish();
    } catch (error) {
      this.log(`[cup] live topics not refreshed: ${failureKind(error)}`);
    } finally {
      this.ticking = false;
    }
  }

  private async publish(): Promise<void> {
    const { store, rows, tables, clock } = this.deps;
    const current = await store.currentCup();
    if (current === undefined) {
      return;
    }
    const [field, last, played] = await Promise.all([store.field(current.id), store.lastSettled(), rows.played()]);
    const patrons = field.donated === undefined ? undefined : await store.patrons(current.id, cup.TOP_PATRONS);
    const live = played === undefined ? [] : tables.publicViews(played.cupId).map(({ view, watchers }) => cup.tableNow(view, watchers));
    const facts: cup.LiveFacts = { now: clock(), current, field, patrons, last, played, live, best: played && this.deps.best?.(played) };
    const topics = cup.liveTopics(facts);
    this.lastId = last?.id;
    this.snapshots.clear();
    this.update({ topic: "summary", data: topics.summary });
    this.update({ topic: "race", data: topics.race });
    const stages = Math.max(topics.stages.length, ...this.stageIndexes());
    for (let index = 0; index < stages; index += 1) {
      this.update({ topic: stageTopic(index), data: topics.stages[index] ?? null });
    }
    await this.publishMine(facts, topics);
    this.schedule();
  }

  /** Every stage index a connection asked for or one was sent, plus one: how many stage topics to build. */
  private stageIndexes(): number[] {
    const asked = [...this.subscribers.values()].flatMap((subscriber) => [...subscriber.topics].map(indexOf));
    const sent = [...this.published.keys()].map(indexOf);
    return [...asked, ...sent].filter((index): index is number => index !== undefined).map((index) => index + 1);
  }

  private update(body: SharedData): void {
    const { topic } = body;
    const before = this.published.get(topic);
    if (before === undefined) {
      this.published.set(topic, { v: (this.v += 1), body });
      return;
    }
    const ops = cup.diff(before.body.data, body.data);
    if (ops.length === 0) {
      return;
    }
    const v = (this.v += 1);
    const frame = frameOf({ type: "CUP_DELTA", topic, v, from: before.v, ops });
    this.published.set(topic, { v, body });
    this.ring.push({ topic, from: before.v, frame });
    if (this.ring.length > RING_SIZE) {
      this.ring.shift();
    }
    for (const [link, subscriber] of [...this.subscribers]) {
      if (subscriber.topics.has(topic) && !subscriber.waiting.has(topic)) {
        link.send(frame);
      }
    }
  }

  private async publishMine(facts: cup.LiveFacts, topics: cup.LiveTopics): Promise<void> {
    const asking = new Set([...this.subscribers].flatMap(([link, subscriber]) => (subscriber.topics.has("me") && link.userId !== undefined ? [link.userId] : [])));
    for (const userId of this.mine.keys()) {
      if (!asking.has(userId)) this.mine.delete(userId);
    }
    const userIds = [...asking];
    if (userIds.length === 0) {
      return;
    }
    const { store, rows, balance } = this.deps;
    const [accounts, donated, lastAccounts, balances] = await Promise.all([
      store.accounts(facts.current.id, userIds),
      facts.field.donated === undefined ? undefined : store.donatedBy(facts.current.id, userIds),
      facts.last === undefined ? new Map<string, cup.AccountInCup>() : store.accounts(facts.last.id, userIds),
      rows.balances(userIds)
    ]);
    for (const userId of userIds) {
      const account = accounts.get(userId);
      const me = cup.meTopic(facts, topics, userId, {
        entry: account?.entry,
        standing: account?.standing,
        balance: balances.get(userId) ?? (await balance(userId)),
        donated: donated?.get(userId),
        last: lastAccounts.get(userId)
      });
      const json = JSON.stringify(me);
      if (this.mine.get(userId)?.json === json) {
        continue;
      }
      const whole: Whole = { topic: "me", v: this.v, json };
      this.mine.set(userId, whole);
      const frame = wholeFrame(whole, this.deps.clock());
      for (const [link, subscriber] of [...this.subscribers]) {
        if (link.userId === userId && subscriber.topics.has("me") && !subscriber.waiting.has("me")) {
          link.send(frame);
        }
      }
    }
  }

  // ---- what a connection asked for ----

  private subscribe(link: ExtensionLink, subscriber: Subscriber, topics: readonly cup.LiveTopic[], have: Readonly<Record<string, number>>): void {
    const wanted = new Set(topics);
    if (wanted.has("me") && link.userId === undefined) {
      wanted.delete("me");
      link.send(frameOf({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_SIGN_IN_REQUIRED" }));
    }
    const before = subscriber.topics;
    subscriber.topics = wanted;
    for (const topic of subscriber.waiting) {
      if (!wanted.has(topic)) subscriber.waiting.delete(topic);
    }
    for (const topic of wanted) {
      if (!before.has(topic) && !this.catchUp(link, topic, have[topic])) {
        subscriber.waiting.add(topic);
      }
    }
    if (subscriber.waiting.size > 0) {
      this.queue.add(link);
      this.schedule();
    }
  }

  /** Sends what a connection that has `topic` at `version` missed. False when only the topic whole will do. */
  private catchUp(link: ExtensionLink, topic: cup.LiveTopic, version: number | undefined): boolean {
    const now = topic === "me" ? undefined : this.published.get(topic);
    if (now === undefined || version === undefined) {
      return false;
    }
    if (version === now.v) {
      return true;
    }
    const start = this.ring.findIndex((delta) => delta.topic === topic && delta.from === version);
    if (start < 0) {
      return false;
    }
    for (const delta of this.ring.slice(start)) {
      if (delta.topic === topic) link.send(delta.frame);
    }
    return true;
  }

  /** Asks for a step of the queue, unless one is asked for already: requests that come together are answered together. */
  private schedule(): void {
    if (this.scheduled || this.queue.size === 0) {
      return;
    }
    this.scheduled = true;
    this.defer(() => {
      this.scheduled = false;
      this.step();
    });
  }

  /** Sends the topics waiting to be sent whole to `SNAPSHOTS_PER_STEP` connections, and asks for the next step if more can be sent. */
  private step(): void {
    let sent = 0;
    for (const link of [...this.queue]) {
      if (sent >= SNAPSHOTS_PER_STEP) {
        return this.schedule();
      }
      const subscriber = this.subscribers.get(link);
      if (subscriber !== undefined && this.sendWhole(link, subscriber)) {
        sent += 1;
      }
      if (subscriber === undefined || subscriber.waiting.size === 0) {
        this.queue.delete(link);
      }
    }
  }

  /** Sends every waiting topic that has been built. Whether anything was sent. */
  private sendWhole(link: ExtensionLink, subscriber: Subscriber): boolean {
    let sent = false;
    for (const topic of [...subscriber.waiting]) {
      const whole = topic === "me" ? this.mine.get(link.userId ?? "") : this.snapshot(topic);
      if (whole !== undefined) {
        subscriber.waiting.delete(topic);
        link.send(wholeFrame(whole, this.deps.clock()));
        sent = true;
      }
    }
    return sent;
  }

  private snapshot(topic: cup.SharedTopic): Whole | undefined {
    const known = this.snapshots.get(topic);
    const now = this.published.get(topic);
    if (known !== undefined || now === undefined) {
      return known;
    }
    const whole: Whole = { topic, v: now.v, json: JSON.stringify(now.body.data) };
    this.snapshots.set(topic, whole);
    return whole;
  }

  // ---- the lists ----

  private async answer(link: ExtensionLink, requestId: string, read: () => Promise<cup.LiveServerMessage>): Promise<void> {
    try {
      link.send(frameOf(await read()));
    } catch (error) {
      this.log(`[cup] live list not read: ${failureKind(error)}`);
      link.send(frameOf({ type: "CUP_LIVE_ERROR", requestId, code: "CUP_LIVE_UNAVAILABLE" }));
    }
  }

  /**
   * The champions change only when a cup is paid or a champion's account is deleted: they are read again when
   * the last cup that is over changes, or how many of them are left. So a deleted name is not told from memory.
   * What they wear changes any day, so it is asked for each time.
   */
  private async championRows(): Promise<cup.LiveChampionsList["rows"]> {
    const key = `${this.lastId ?? ""}/${await this.deps.rows.championsLeft()}`;
    if (this.champions?.key !== key) {
      this.champions = { key, rows: await this.deps.rows.champions(cup.CHAMPIONS_LIMIT) };
    }
    const { rows } = this.champions;
    const looks = await this.deps.listLooks?.(rows.flatMap(({ userId }) => (userId === null ? [] : [userId])));
    return rows.map((champion) => (champion.userId === null ? champion.row : { ...champion.row, loadout: looks?.get(champion.userId) }));
  }
}
