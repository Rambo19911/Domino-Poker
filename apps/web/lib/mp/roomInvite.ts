"use client";

import type { RoomSeatView, RoomView } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { InviteLink, InviteWord, Table } from "../shell/useInviteLink";
import { SITE_URL } from "../site";
import { isSeated, type ClientError, type ClientView } from "./clientView";

/**
 * The way of a player to a seat at a table of Domino Poker: they have its code, from a friend's link or typed by hand, or
 * a friend waits at it. The server finds the seat (`JOIN_ROOM` without one) and never takes coins for it: a table with
 * an entry fee is only shown, and the player pays by pressing a seat. What is left for the page to decide is `inviteStep`.
 */

/** Whether the room is the table the player is on the way to. */
export const isTable = (table: Table | null, room: Pick<RoomView, "id" | "code">): boolean =>
  table !== null && ("code" in table ? table.code === room.code : table.roomId === room.id);

export type InviteStep =
  /** For the connection, for an answer, or for the table the server says the player sits at. */
  | { readonly kind: "wait" }
  | { readonly kind: "ask" }
  /** The server hears no more codes for now. */
  | { readonly kind: "askLater" }
  /** The table is shown with its fee, and the player presses a seat. */
  | { readonly kind: "choose" }
  | { readonly kind: "seated" }
  | { readonly kind: "say"; readonly what: InviteWord };

export interface InviteSight {
  /** Null: the player is on the way to none. */
  readonly table: Table | null;
  readonly view: Pick<ClientView, "connection" | "identity" | "room" | "wallet">;
  /** The server was asked over the connection that is open now. */
  readonly asked: boolean;
  /** The code of the error that came since. */
  readonly refusal: string | undefined;
}

const say = (what: InviteWord): InviteStep => ({ kind: "say", what });
const WAIT: InviteStep = { kind: "wait" };
const ASK: InviteStep = { kind: "ask" };

/** What a refusal means here; the server's own words, which are English, are not shown. Any other error is of something else. */
const REFUSALS: ReadonlyMap<string, InviteStep> = new Map([
  ["ROOM_FULL", say("full")],
  ["GAME_ALREADY_STARTED", say("begun")],
  ["ROOM_NOT_FOUND", say("gone")],
  ["INSUFFICIENT_FUNDS", say("tooDear")],
  ["RATE_LIMITED", { kind: "askLater" }],
  ["ALREADY_IN_ROOM", WAIT]
]);

/** Undefined: no answer to the invitation. A table that is over is still known by its id for a while, and the server only says "forbidden" of it. */
const refusalOf = (table: Table, code: string): InviteStep | undefined => (code === "FORBIDDEN" && "roomId" in table ? say("gone") : REFUSALS.get(code));

export function inviteStep({ table, view, asked, refusal = "" }: InviteSight): InviteStep {
  if (table?.game !== "poker" || view.connection !== "connected") return WAIT;
  const room = roomOnTheWay(table, view.room);
  if (isSeated(view)) return room === undefined ? say("other") : { kind: "seated" };
  return asked ? afterAsking(table, room, refusal, view.wallet?.balance) : ASK;
}

/** Undefined: what the page shows is another one, or none. */
const roomOnTheWay = (table: Table, room: RoomView | undefined): RoomView | undefined => (room !== undefined && isTable(table, room) ? room : undefined);

function afterAsking(table: Table, room: RoomView | undefined, refusal: string, balance: number | undefined): InviteStep {
  // Only a table with a fee is seen before the player sits: it was one seat that somebody else took, not the last.
  if (room !== undefined && refusal === "ROOM_FULL") return ASK;
  return refusalOf(table, refusal) ?? (room === undefined ? WAIT : beforePaying(room, balance));
}

/** At a table with an entry fee. `balance`: a guest has none. */
function beforePaying(room: RoomView, balance: number | undefined): InviteStep {
  if (room.status === "FINISHED" || room.status === "DESTROYED") return say("gone");
  if (room.status !== "WAITING") return say("begun");
  if (room.seats.every(({ kind }) => kind === "human")) return say("full");
  if (balance === undefined) return say("fee");
  return balance < room.entryFee ? say("tooDear") : { kind: "choose" };
}

/** The seats a person may press: the empty ones, or, for who came to this very table and finds none, the bots'. */
export function seatsOffered(seats: readonly RoomSeatView[], isInvited: boolean): readonly number[] {
  const of = (wanted: RoomSeatView["kind"]): readonly number[] => seats.filter(({ kind }) => kind === wanted).map(({ index }) => index);
  const empty = of("empty");
  return empty.length === 0 && isInvited ? of("bot") : empty;
}

/**
 * The seats a friend can be invited to by the player `me`: only who sits at a table invites to it, and only while it
 * waits. A friend who comes by the link gets an empty seat, or a bot's when none is left.
 */
export function seatsToInvite({ status, seats }: Pick<RoomView, "status" | "seats">, me: string | undefined): readonly number[] {
  const isMine = status === "WAITING" && seats.some(({ kind, displayId }) => kind === "human" && displayId === me);
  return isMine ? seats.filter(({ kind }) => kind !== "human").map(({ index }) => index) : [];
}

/** The link that leads a friend to a seat at a table. `ownCode`: that of who invites, so that a friend who registers later counts as theirs. */
export function tableLink(room: string, ownCode: string | null): string {
  return new URL(["/j", room, ...(ownCode === null ? [] : [ownCode])].join("/"), SITE_URL).href;
}

/** The server lets one more code through in this time. */
const ASK_AGAIN_MS = 6_000;

/** The server was asked for a table. `before`: the latest error at that moment; one after it is the answer. */
interface Question {
  readonly table: Table;
  readonly before: ClientError | undefined;
}

const answerTo = (question: Question | null, error: ClientError | undefined): ClientError | undefined =>
  question !== null && error !== undefined && error !== question.before && refusalOf(question.table, error.code) !== undefined ? error : undefined;

/** The latest error, unless it is or was an answer to the invitation: that one is told by the invitation's own words. */
function useOtherError(lastError: ClientError | undefined, answer: ClientError | undefined): ClientError | undefined {
  const [answered, setAnswered] = useState<ClientError>();
  useEffect(() => {
    if (answer !== undefined) setAnswered(answer);
  }, [answer]);
  return lastError === answer || lastError === answered ? undefined : lastError;
}

export interface RoomInvite {
  /** The player has a seat at the table they came for. True for a moment: with it the invitation is over. */
  readonly isAtTable: boolean;
  /** What they are told instead; null: nothing. */
  readonly what: InviteWord | null;
  readonly lastError: ClientError | undefined;
}

/** Takes the steps to the table of the invitation, and ends it there. */
export function useRoomInvite({ table, end }: Pick<InviteLink, "table" | "end">, view: ClientView, ask: (table: Table) => void): RoomInvite {
  const { step, lastError } = useStep(table, view, ask);
  const isAtTable = step.kind === "seated";
  useEffect(() => {
    if (isAtTable) end();
  }, [isAtTable, end]);
  return { isAtTable, what: step.kind === "say" ? step.what : null, lastError };
}

/** The step to take now. The server is asked here, once for each connection and again where the step is to ask again. */
function useStep(table: Table | null, view: ClientView, ask: (table: Table) => void): Pick<RoomInvite, "lastError"> & { readonly step: InviteStep } {
  const [question, setQuestion] = useState<Question | null>(null);
  const { lastError } = view;
  const asked = question?.table === table ? question : null;
  const answer = answerTo(asked, lastError);
  const step = inviteStep({ table, view, asked: asked !== null, refusal: answer?.code });
  const otherError = useOtherError(lastError, answer);
  const isOver = table === null || view.connection !== "connected";

  // An answer is lost with its connection: over the next one the server is asked again.
  useEffect(() => {
    if (isOver) setQuestion(null);
  }, [isOver]);
  useEffect(() => {
    if (step.kind !== "ask" || table === null) return;
    ask(table);
    setQuestion({ table, before: lastError });
  }, [step.kind, table, ask, lastError]);
  useEffect(() => {
    if (step.kind !== "askLater") return undefined;
    const timer = setTimeout(() => setQuestion(null), ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [step.kind]);

  return { step, lastError: otherError };
}
