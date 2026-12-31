import { cup, type CupTableChatErrorCode, type CupTableErrorCode } from "@domino-poker/shared";

import { weekOf, type CupModel } from "../model";

import { sameTable, type HeldTable, type TableMessage, type TableNotice, type TableState } from "./tableState";

/**
 * What the table screen draws, from what the client holds of the tables and
 * what the cup's live data says about the account. Pure: the screen and its
 * timers read it, and every rule of when the screen goes back by itself is a
 * test here.
 *
 * Every instant here is on this device's clock: the table's own instants are
 * on the server's, and are moved by the offset held with the table.
 */
export interface TableFacts {
  /** The table's cup was cancelled, and why (null: a reason this client has no words for); null while it was not, or is not known to be. */
  readonly cancelled: { readonly reason: cup.CupCancelReason | null } | null;
  /** The table the account sits at, as `me` tells it; null when it sits at none. */
  readonly seatedAt: cup.TableKey | null;
}

export type MomentView =
  | { readonly kind: "countdown"; readonly until: number }
  | { readonly kind: "dealing"; readonly until: number }
  | { readonly kind: "play" }
  | { readonly kind: "roundResult"; readonly round: number; readonly until: number | null }
  | { readonly kind: "over" };

export type TableEnding =
  | { readonly kind: "result"; readonly result: cup.TableResultView }
  /** The table closed because the cup was; null for a reason this client has no words for. */
  | { readonly kind: "cancelled"; readonly reason: cup.CupCancelReason | null };

export type TableScreen =
  | { readonly kind: "none" }
  /** A table asked to watch whose first message has not come yet. */
  | { readonly kind: "opening"; readonly key: cup.TableKey }
  | {
      readonly kind: "table";
      readonly role: "seat" | "watch";
      readonly held: HeldTable<TableMessage>;
      readonly moment: MomentView;
      readonly ending: TableEnding | null;
      /** When the screen goes back to the arena by itself; null: it stays. At or before now: at once. */
      readonly backAt: number | null;
      /** The table is not played here now and is expected back: the server restarted. */
      readonly restoring: boolean;
      /** The round the table goes on from after a restart, while that round is on. */
      readonly recovered: number | null;
      readonly paused: boolean;
      /** The autopilot plays the account's own seat. */
      readonly autopilot: boolean;
      readonly turnProblem: CupTableErrorCode | "offline" | null;
      readonly chatProblem: CupTableChatErrorCode | "offline" | null;
      readonly notice: TableNotice | null;
    };

/** How long the server has to send a table again after the socket came back before it counts as gone. */
export const RESEND_GRACE_MS = 2_000;
/**
 * How long a table that is gone, and that the account no longer sits at, stays
 * before the screen goes back: the cup's own data may say a moment later that
 * the cup was cancelled, and then the screen says so first.
 */
export const GONE_GRACE_MS = 3_000;
/** How long a refused move or chat line is told. */
export const PROBLEM_MS = 4_000;
/** How long a notice is told. */
export const NOTICE_MS = 6_000;

export function tableScreen(state: TableState, facts: TableFacts, now: number): TableScreen {
  if (state.shown === "watch" && state.watch !== null) {
    const table = state.watch.table;
    return table === null ? { kind: "opening", key: state.watch.key } : onTable("watch", table, state, facts, now);
  }
  const own = state.ended ?? state.seat;
  if (state.shown === "seat" && own !== null) {
    return onTable("seat", own, state, facts, now);
  }
  return { kind: "none" };
}

function onTable(role: "seat" | "watch", held: HeldTable<TableMessage>, state: TableState, facts: TableFacts, now: number): TableScreen {
  const { view, result } = held.message;
  const goneAt = held.closedAt ?? (held.relinkedAt !== null && now - held.relinkedAt >= RESEND_GRACE_MS ? held.relinkedAt + RESEND_GRACE_MS : null);
  const ending: TableEnding | null =
    result !== undefined ? { kind: "result", result } : goneAt !== null && facts.cancelled !== null ? { kind: "cancelled", reason: facts.cancelled.reason } : null;
  const stillSeated = facts.seatedAt !== null && sameTable(facts.seatedAt, view);
  const backAt =
    ending?.kind === "result" && held.resultAt !== null
      ? held.resultAt + cup.CUP_CONFIG.matchResultMs
      : ending?.kind === "cancelled" && goneAt !== null
        ? goneAt + cup.CUP_CONFIG.matchResultMs
        : goneAt !== null && !stillSeated
          ? goneAt + GONE_GRACE_MS
          : null;
  const recovered = view.recovered !== undefined && view.moment.kind !== "over" && view.game.currentRound <= view.recovered.round ? view.recovered.round : null;
  const own = "you" in view && view.you !== undefined ? view.seats[view.you.seat] : undefined;
  return {
    kind: "table",
    role,
    held,
    moment: momentOf(view.moment, held.offset),
    ending,
    backAt,
    restoring: ending === null && goneAt !== null && stillSeated,
    recovered,
    paused: view.paused === true,
    // A watcher's view has no seat of its own.
    autopilot: own?.kind === "user" && own.control === "autopilot",
    turnProblem: recent(state.turnProblem, now, PROBLEM_MS),
    chatProblem: recent(state.chatProblem, now, PROBLEM_MS),
    notice: recent(state.notice === null ? null : { code: state.notice.notice, at: state.notice.at }, now, NOTICE_MS)
  };
}

function momentOf(moment: TableMessage["view"]["moment"], offset: number): MomentView {
  switch (moment.kind) {
    case "countdown":
      return { kind: "countdown", until: moment.startsAt - offset };
    case "dealing":
      return { kind: "dealing", until: moment.until - offset };
    case "round_result":
      return { kind: "roundResult", round: moment.round, until: moment.until === undefined ? null : moment.until - offset };
    case "play":
    case "over":
      return { kind: moment.kind };
  }
}

function recent<C>(problem: { readonly code: C; readonly at: number } | null, now: number, ms: number): C | null {
  return problem !== null && now - problem.at < ms ? problem.code : null;
}

/** What the arena tells as the screen comes back to it: why watching ended, for a few seconds. */
export function arenaNotice(state: TableState, now: number): TableNotice | null {
  if (state.shown !== null || state.notice === null) return null;
  return now - state.notice.at < NOTICE_MS ? state.notice.notice : null;
}

/**
 * Whether the cup a table belongs to was cancelled: the cup's own word while
 * it is the one shown, and the last cup's once the next one is (the server
 * opens the next cup at once after a cancel).
 */
export function cancelledCup(cupId: string, model: CupModel | null): TableFacts["cancelled"] {
  if (model === null) return null;
  if (model.id === cupId) return model.phase === "cancelled" ? { reason: model.cancelReason } : null;
  const last = model.lastCup;
  return last !== null && last.outcome === "cancelled" && last.week !== null && last.week === weekOf(cupId) ? { reason: last.reason } : null;
}

/**
 * The cup a table belongs to: the cup shown while it is the table's, else the
 * last one seen of the table's own (the server shows next week's cup as soon
 * as this one is paid), else none. Never another cup: its stages and prizes
 * are not the table's.
 */
export function tableCup(cupId: string, shown: CupModel | null, seen: CupModel | null): CupModel | null {
  if (shown?.id === cupId) return shown;
  return seen?.id === cupId ? seen : null;
}

/** The table whose chat the screen shows, where a line written goes; null on the arena. */
export function chatTable(state: TableState): cup.TableKey | null {
  if (state.shown === "watch") return state.watch?.key ?? null;
  const own = state.shown === "seat" ? (state.ended ?? state.seat) : null;
  return own === null ? null : { cupId: own.message.view.cupId, stage: own.message.view.stage, tableNo: own.message.view.tableNo };
}

/** Whether the account plays a match of the cup now, itself or its autopilot; `unknown` until the server has told. */
export type OwnMatch = "playing" | "none" | "unknown";

/**
 * The server's own rule (`CupTables.isPlaying`): a seat at a table without a result. A table stays live after its match,
 * until its stage is over. One that closed without a result comes again: the server restarts.
 * `isTold`: whoever has a table has been sent it by now.
 */
export function ownMatch({ seat }: TableState, isTold: boolean): OwnMatch {
  if (seat === null) return isTold ? "none" : "unknown";
  return seat.message.result === undefined ? "playing" : "none";
}

/** "Go to my table": the account's table is live here, not over, and not on the screen already. */
export function canGoToTable(state: TableState): boolean {
  const seat = state.seat;
  return seat !== null && state.shown !== "seat" && seat.closedAt === null && seat.message.result === undefined;
}

/**
 * About how many minutes until the next stage's play starts: the rounds the
 * slowest table of this stage has left, the one it plays counted whole, at the
 * cup's estimate per round, and the pause between the draw and play. Zero when
 * every table is done: the next stage is drawn at once. Only an estimate.
 */
export function minutesToNextStage(stage: cup.StageTopic, rounds: number): number {
  const left = Math.max(0, ...stage.tables.map((table) => (table.st === "done" ? 0 : table.st === "wait" ? rounds : rounds - table.r + 1)));
  if (left === 0) return 0;
  return Math.ceil(left * cup.CUP_CONFIG.estimatedRoundMinutes + cup.CUP_CONFIG.gapMs / 60_000);
}
