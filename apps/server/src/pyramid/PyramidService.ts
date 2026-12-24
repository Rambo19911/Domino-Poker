import { randomUUID } from "node:crypto";

import { dayDeal, replay } from "@domino-poker/core/pyramid";
import {
  publicAvatarKey,
  pyramidDealText,
  readPyramidDeal,
  type PyramidDay,
  type PyramidFinish,
  type PyramidFinished,
  type PyramidRefusal
} from "@domino-poker/shared";

import type { AuthStore } from "../auth/AuthStore.js";
import type { PyramidDayRecord, PyramidListEntry, PyramidResult, PyramidRun, PyramidStore } from "../storage/PyramidStore.js";
import type { ListLooks } from "../store/LoadoutService.js";
import { DAY_MS, dayStartOf, utcDayKey } from "../time/utcDay.js";

/** How long after midnight a result of the day before is still taken. */
export const PYRAMID_LATE_MS = 3_600_000;
const POCKETS = 2;
const LIST_SIZE = 10;

export type PyramidFinishResult =
  | { readonly ok: true; readonly answer: PyramidFinished }
  | { readonly ok: false; readonly refusal: PyramidRefusal };

const refused = (refusal: PyramidRefusal): PyramidFinishResult => ({ ok: false, refusal });

const endOf = (day: string): number => dayStartOf(day) + DAY_MS;

export interface PyramidServiceOptions {
  readonly store: PyramidStore & Pick<AuthStore, "getUserById">;
  readonly clock: () => number;
  /** Without it the list shows nobody's look. */
  readonly listLooks?: ListLooks | undefined;
}

/** The Daily Pyramid: one deal a day for everyone, a clock for each account that opens it, and one result, played over here. */
export class PyramidService {
  constructor(private readonly options: PyramidServiceOptions) {}

  /** Today's pyramid. `userId`: nobody for a guest. */
  async day(userId?: string): Promise<PyramidDay> {
    const { store, clock } = this.options;
    const now = clock();
    const record = await this.record(now);
    return this.view(record, now, userId === undefined ? undefined : await store.findPyramidRun(userId, record.day));
  }

  /** Today's pyramid with its deal. An account's clock runs from the first time; a guest has none. */
  async open(userId?: string): Promise<PyramidDay> {
    const { store, clock } = this.options;
    const now = clock();
    const record = await this.record(now);
    const run = userId === undefined ? undefined : await store.openPyramidRun(userId, record.day, now);
    return { ...(await this.view(record, now, run)), deal: record.deal };
  }

  async finish(userId: string, { day, moves, undos }: PyramidFinish): Promise<PyramidFinishResult> {
    const { store, clock } = this.options;
    const now = clock();
    const [record, run] = await Promise.all([store.findPyramidDay(day), store.findPyramidRun(userId, day)]);
    if (record === undefined || run === undefined) {
      return refused("not_opened");
    }
    if (run.cleared !== undefined) {
      return this.settle(record, userId, run.cleared, now);
    }
    if (now > endOf(day) + PYRAMID_LATE_MS) {
      return refused("day_over");
    }
    const { position, error } = replay(readPyramidDeal(record.deal), POCKETS, moves);
    if (error !== null) {
      return refused("wrong_move");
    }
    if (position.status !== "cleared") {
      return refused("not_cleared");
    }
    return this.settle(record, userId, { parks: position.parks, undos, moves: moves.join(" ") }, now);
  }

  /** The store keeps and pays the first result alone, so the answer is made of what it kept, not of what was sent. */
  private async settle(record: PyramidDayRecord, userId: string, result: PyramidResult, now: number): Promise<PyramidFinishResult> {
    const { parks, undos, moves } = result;
    const settled = await this.options.store.settlePyramidRun({ userId, day: record.day, ledgerId: randomUUID(), now, parks, undos, moves });
    if (settled === undefined) {
      return refused("not_opened");
    }
    const { run, coins, balance } = settled;
    return { ok: true, answer: { day: await this.view(record, now, run), coins, balance } };
  }

  /** The day's row, made when the day is first asked for: nobody can learn a deal that does not exist yet. */
  private async record(now: number): Promise<PyramidDayRecord> {
    const { store } = this.options;
    const day = utcDayKey(now);
    const kept = await store.findPyramidDay(day);
    if (kept !== undefined) {
      return kept;
    }
    const seed = randomUUID();
    const { deal, par } = dayDeal(seed);
    return store.ensurePyramidDay({ day, seed, deal: pyramidDealText(deal), par, createdAt: now });
  }

  /** What one player may see of a day. The deal is in it only with a run. */
  private async view({ day, par, deal }: PyramidDayRecord, now: number, run: PyramidRun | undefined): Promise<PyramidDay> {
    const { store, listLooks } = this.options;
    const top = await store.listPyramidTop(day, LIST_SIZE);
    const listed = top.find(({ userId }) => userId === run?.userId);
    const own = listed ?? (await this.ownEntry(run));
    const below = listed === undefined && own !== undefined ? [own] : [];
    const looks = await listLooks?.([...top, ...below].map(({ userId }) => userId));
    // The account's id stays here.
    const row = ({ userId, ...entry }: PyramidListEntry) => ({ ...entry, loadout: looks?.get(userId) });
    return {
      day,
      par,
      pockets: POCKETS,
      serverNow: now,
      endsAt: endOf(day),
      ...(run === undefined ? {} : { deal }),
      run: runView(run, own),
      top: top.map(row),
      me: below.map(row)[0] ?? null
    };
  }

  /** The row of an account that has cleared the day, wherever it stands. An account that was just deleted has none. */
  private async ownEntry(run: PyramidRun | undefined): Promise<PyramidListEntry | undefined> {
    if (run?.cleared === undefined) {
      return undefined;
    }
    const { store } = this.options;
    const [place, user] = await Promise.all([store.pyramidPlace(run.userId, run.day), store.getUserById(run.userId)]);
    if (place === undefined || user === undefined) {
      return undefined;
    }
    const { id: userId, publicKey, username, avatar, updatedAt } = user;
    return { userId, place, publicKey, username, avatar: publicAvatarKey(publicKey, avatar, updatedAt), parks: run.cleared.parks, timeMs: run.cleared.at - run.startedAt };
  }
}

function runView(run: PyramidRun | undefined, own: PyramidListEntry | undefined): PyramidDay["run"] {
  if (run?.cleared !== undefined && own !== undefined) {
    return { status: "cleared", parks: own.parks, undos: run.cleared.undos, timeMs: own.timeMs, place: own.place };
  }
  return run === undefined ? null : { status: "open", startedAt: run.startedAt };
}
