import { cup } from "@domino-poker/shared";

import { listedLook } from "../../store/listedLook";
import { isAccountPart, isListOf, isNumber, isRecord, isSettledCup, isSummary } from "../cupApi";

/**
 * The one place a frame of the cup's live data is read: what comes off the
 * socket is checked here, once, and everything past this file trusts it.
 *
 * A topic's data is checked whole, also after a delta is applied to it
 * (`topicData`): a delta that would leave data this client cannot draw is
 * treated as one it missed, and the topic is asked for again.
 */
export type CupFrame =
  | ({ readonly kind: "snapshot"; readonly v: number; readonly now: number } & cup.TopicData)
  | { readonly kind: "delta"; readonly topic: cup.SharedTopic; readonly v: number; readonly from: number; readonly ops: readonly cup.LiveOp[] }
  | { readonly kind: "players"; readonly requestId: string; readonly rows: readonly cup.PlayerRow[]; readonly next: string | null }
  | { readonly kind: "champions"; readonly requestId: string; readonly rows: cup.LiveChampionsList["rows"] }
  | { readonly kind: "error"; readonly requestId: string | null; readonly code: cup.LiveErrorCode }
  /** A frame of a cup table: slice 5d reads these. */
  | { readonly kind: "table"; readonly message: cup.TableServerMessage };


export function parseCupFrame(json: unknown): CupFrame | null {
  if (!isRecord(json) || typeof json.type !== "string") return null;
  switch (json.type) {
    case "CUP_SNAPSHOT":
      return snapshot(json);
    case "CUP_DELTA":
      return delta(json);
    case "CUP_PLAYERS_PAGE":
      return typeof json.requestId === "string" && isListOf(json.rows, isPlayerRow) && isNullOr(json.next, isString)
        ? { kind: "players", requestId: json.requestId, rows: json.rows as cup.PlayerRow[], next: json.next as string | null }
        : null;
    case "CUP_CHAMPIONS_LIST":
      return typeof json.requestId === "string" && isListOf(json.rows, isChampionRow)
        ? { kind: "champions", requestId: json.requestId, rows: (json.rows as cup.LiveChampionsList["rows"]).map((row) => ("gone" in row ? row : { ...row, loadout: listedLook(row) })) }
        : null;
    case "CUP_LIVE_ERROR":
      return isErrorCode(json.code)
        ? { kind: "error", requestId: typeof json.requestId === "string" ? json.requestId : null, code: json.code }
        : null;
    default: {
      const table = cup.tableServerMessageSchema.safeParse(json);
      return table.success ? { kind: "table", message: table.data } : null;
    }
  }
}

/** The topic with its data, if the data has the shape this client draws; else `undefined`. */
export function topicData(topic: cup.LiveTopic, data: unknown): cup.TopicData | undefined {
  if (topic === "summary") return isSummaryTopic(data) ? { topic, data } : undefined;
  if (topic === "me") return isMeTopic(data) ? { topic, data } : undefined;
  if (topic === "race") return data === null || isRaceTopic(data) ? { topic, data } : undefined;
  return data === null || isStageTopic(data) ? { topic, data } : undefined;
}

function snapshot(json: Record<string, unknown>): CupFrame | null {
  if (!isTopic(json.topic) || !isNumber(json.v) || !isNumber(json.now)) return null;
  const data = topicData(json.topic, json.data);
  return data === undefined ? null : { kind: "snapshot", v: json.v, now: json.now, ...data };
}

function delta(json: Record<string, unknown>): CupFrame | null {
  if (!isTopic(json.topic) || json.topic === "me" || !isNumber(json.v) || !isNumber(json.from) || !isListOf(json.ops, isOp)) {
    return null;
  }
  return { kind: "delta", topic: json.topic, v: json.v, from: json.from, ops: json.ops as cup.LiveOp[] };
}

const STAGE_TOPIC = /^stage:(\d{1,2})$/u;

export function isTopic(value: unknown): value is cup.LiveTopic {
  if (value === "summary" || value === "race" || value === "me") return true;
  const index = typeof value === "string" ? STAGE_TOPIC.exec(value)?.[1] : undefined;
  return index !== undefined && Number(index) < cup.MAX_STAGE_TOPICS;
}

function isOp(op: unknown): boolean {
  return isRecord(op) && "v" in op && isListOf(op.p, (key) => typeof key === "string" || typeof key === "number");
}

function isErrorCode(code: unknown): code is cup.LiveErrorCode {
  return (cup.liveErrorCodes as readonly unknown[]).includes(code);
}

// ---- the topics ----

const STAGE_STATES: readonly unknown[] = ["pending", "running", "complete"];
const TABLE_STATES: readonly unknown[] = ["wait", "play", "done"];
const FATES: readonly unknown[] = ["through", "race", "out"];
const ROW_STATES: readonly unknown[] = ["playing", "eliminated", "finalist"];

function isSummaryTopic(data: unknown): data is cup.SummaryTopic {
  return (
    isRecord(data) &&
    isSummary(data.cup) &&
    (data.last === null || isSettledCup(data.last)) &&
    (data.played === null || isPlayed(data.played))
  );
}

function isPlayed(played: unknown): boolean {
  return (
    isRecord(played) &&
    typeof played.cupId === "string" &&
    typeof played.state === "string" &&
    isListOf(played.stages, isSummaryStage) &&
    isNullOr(played.current, isNumber) &&
    isNumber(played.stillIn) &&
    (played.best === undefined || isListOf(played.best, (player) => isPlayer(player) && isNumber(player.lost)))
  );
}

function isSummaryStage(stage: unknown): boolean {
  return (
    isRecord(stage) &&
    ["index", "players", "tables", "rounds", "tablesDone"].every((name) => isNumber(stage[name])) &&
    typeof stage.rule === "string" &&
    typeof stage.name === "string" &&
    STAGE_STATES.includes(stage.state) &&
    isNullOr(stage.startsAt, isNumber)
  );
}

/** A person as the lists show them: the fields every row of a list starts with. */
function isPlayer(player: unknown): player is Record<string, unknown> {
  return isRecord(player) && isString(player.u) && isString(player.n) && isString(player.a) && isGoneMark(player);
}

function isRaceTopic(data: unknown): data is cup.RaceTopic {
  return (
    isRecord(data) &&
    isString(data.cupId) &&
    isNumber(data.lucky) &&
    isNumber(data.tables) &&
    isNumber(data.tablesDone) &&
    typeof data.final === "boolean" &&
    isListOf(data.rows, (row) => isPlayer(row) && isNumber(row.t) && isNumber(row.pts) && typeof row.live === "boolean")
  );
}

function isStageTopic(data: unknown): data is cup.StageTopic {
  if (!isRecord(data) || !isString(data.cupId) || !isNumber(data.stage) || !isListOf(data.players, isPlayer)) {
    return false;
  }
  const players = data.players.length;
  return isListOf(data.tables, (table) => isTable(table, players));
}

function isTable(table: unknown, players: number): boolean {
  return (
    isRecord(table) &&
    isNumber(table.no) &&
    TABLE_STATES.includes(table.st) &&
    isNumber(table.r) &&
    isNumber(table.w) &&
    (table.paused === undefined || table.paused === true) &&
    isListOf(table.s, (seat) => isSeat(seat, players)) &&
    table.s.length === 4
  );
}

/** `gone`, where the account is deleted: it is there and true, or not there. */
const isGoneMark = (row: Record<string, unknown>): boolean => !("gone" in row) || row.gone === true;

/** A person's seat points at one of the stage's players. */
function isSeat(seat: unknown, players: number): boolean {
  if (!isRecord(seat) || !isNumber(seat.pts) || !isGoneMark(seat)) return false;
  if ("gone" in seat) return seat.p === null && isNumber(seat.pl);
  if (seat.p === null) return true;
  return (
    isNumber(seat.p) &&
    Number.isInteger(seat.p) &&
    seat.p >= 0 &&
    seat.p < players &&
    (seat.pl === undefined || isNumber(seat.pl)) &&
    (seat.f === undefined || FATES.includes(seat.f)) &&
    (seat.ap === undefined || seat.ap === true) &&
    (seat.off === undefined || seat.off === true)
  );
}

function isMeTopic(data: unknown): data is cup.MeTopic {
  return isRecord(data) && isRecord(data.status) && isAccountPart(data.account) && isNullOr(data.seat, isMySeat);
}

function isMySeat(seat: unknown): boolean {
  return (
    isRecord(seat) &&
    isNumber(seat.stage) &&
    isNumber(seat.tableNo) &&
    isNumber(seat.seat) &&
    isNullOr(seat.control, isString) &&
    isNullOr(seat.race, isNumber)
  );
}

function isPlayerRow(row: unknown): boolean {
  return (
    isPlayer(row) && ROW_STATES.includes(row.state) && isNumber(row.stage) && isNumber(row.tableNo) && isNullOr(row.place, isNumber)
  );
}

function isChampionRow(row: unknown): boolean {
  return (
    isPlayer(row) &&
    isString(row.cupId) &&
    isString(row.localStart) &&
    isString(row.timeZone) &&
    isNumber(row.fieldSize) &&
    isNumber(row.prize)
  );
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNullOr(value: unknown, is: (value: unknown) => boolean): boolean {
  return value === null || is(value);
}
