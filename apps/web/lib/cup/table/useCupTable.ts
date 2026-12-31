"use client";

import type { cup } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import type { LinkState } from "../../live/sharedConnection";
import type { MoveIntent } from "../../mp/MultiplayerClient";
import type { ReactionLine } from "../../reactions/news";
import type { EyePress } from "../../sp/spTable";
import type { UseCup } from "../useCup";

import { cupReactions } from "./cupReactions";
import { arenaNotice, canGoToTable, cancelledCup, chatTable, ownMatch, tableScreen, type OwnMatch, type TableFacts, type TableScreen } from "./tableScreen";
import { EMPTY_TABLES, reduceTables, type TableNotice, type TableState } from "./tableState";

/**
 * The cup's tables in the app: the reducer fed with the socket's table frames
 * and the player's actions, the requests sent, and the clock that takes the
 * screen back by itself. Everything it decides is `reduceTables` and
 * `tableScreen`; this only wires them to React and the socket.
 */
export interface CupTableApi {
  readonly state: TableState;
  readonly screen: TableScreen;
  readonly ownMatch: OwnMatch;
  /** "Go to my table" is offered. */
  readonly canGo: boolean;
  /** What the arena tells as the screen comes back to it. */
  readonly notice: TableNotice | null;
  readonly link: LinkState;
  /** The reactions and gifts at the table shown, the same for as long as it is; null on the arena. */
  readonly reactions: ReactionLine | null;
  open(): void;
  leave(): void;
  watch(stage: number, tableNo: number): void;
  bid(bid: number): void;
  move(move: MoveIntent): void;
  /** Opens a back with Crystal Eye, and the turn goes on; false: that could not be told to the server. */
  openEye(press: EyePress): boolean;
  resume(): void;
  chat(text: string): void;
  draft(text: string): void;
  /** Takes the session back from another tab or device. */
  playHere(): void;
}

/** How often the screen looks at the clock while a table or a notice is shown. */
const TICK_MS = 500;

export function useCupTable(cupApi: UseCup, identity: string | null, playHere: () => void): CupTableApi {
  const live = cupApi.live;
  const model = cupApi.data.status === "ready" ? cupApi.data.cup : null;
  const [state, dispatch] = useReducer(reduceTables, EMPTY_TABLES);
  const [now, setNow] = useState(() => Date.now());
  const ids = useRef({ prefix: Math.random().toString(36).slice(2, 10), next: 0 });
  const latest = useRef(state);
  latest.current = state;
  const link: LinkState = live?.link ?? "idle";

  const requestId = useCallback((): string => `${ids.current.prefix}-${(ids.current.next += 1)}`, []);
  const send = useCallback((message: cup.TableClientMessage): boolean => live?.table.send(message) ?? false, [live]);

  // Another account, or none: nothing held is theirs.
  useEffect(() => {
    dispatch({ type: "reset" });
  }, [identity]);

  // Every table frame of the socket, as it comes.
  useEffect(() => {
    if (live === null) return;
    return live.table.subscribe((message) => dispatch({ type: "frame", message, now: Date.now() }));
  }, [live]);

  // The socket's state; a table watched is asked for again once it is back, as the server forgets it.
  const lastLink = useRef(link);
  useEffect(() => {
    if (lastLink.current === link) return;
    lastLink.current = link;
    dispatch({ type: "link", link, now: Date.now() });
    const watched = latest.current.watch;
    if (link === "open" && watched !== null) {
      const id = requestId();
      if (send({ type: "CUP_TABLE_WATCH", requestId: id, table: watched.key })) {
        dispatch({ type: "watch", key: watched.key, requestId: id });
      }
    }
  }, [link, requestId, send]);

  const tableCupId = (state.shown === "watch" ? state.watch?.key.cupId : state.seat?.message.view.cupId) ?? null;
  const facts = useMemo((): TableFacts => {
    const seat = live?.state.me?.data.seat ?? null;
    const played = live?.state.summary?.data.played ?? null;
    return {
      cancelled: tableCupId === null ? null : cancelledCup(tableCupId, model),
      seatedAt: seat === null || played === null ? null : { cupId: played.cupId, stage: seat.stage, tableNo: seat.tableNo }
    };
  }, [live?.state.me, live?.state.summary, model, tableCupId]);

  const screen = tableScreen(state, facts, now);
  const notice = arenaNotice(state, now);

  // The clock: ticks while there is something on a clock to show.
  const ticking = state.shown !== null || notice !== null || state.turnProblem !== null || state.chatProblem !== null;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const leave = useCallback((): void => {
    if (latest.current.shown === "watch") send({ type: "CUP_TABLE_UNWATCH", requestId: requestId() });
    dispatch({ type: "leave" });
  }, [requestId, send]);

  // Back to the arena by itself when the screen says so.
  const backAt = screen.kind === "table" ? screen.backAt : null;
  useEffect(() => {
    if (backAt === null) return;
    const timer = window.setTimeout(leave, Math.max(0, backAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [backAt, leave]);

  const seatKey = state.seat?.message.view;
  const turnId = state.seat?.message.view.game.turnId;
  const seatTable = seatKey === undefined ? null : { cupId: seatKey.cupId, stage: seatKey.stage, tableNo: seatKey.tableNo };
  const shownTable = chatTable(state);
  const channel = live?.table ?? null;
  const { cupId = null, stage = 0, tableNo = 0 } = shownTable ?? {};
  const reactions = useMemo(
    () => (channel === null || cupId === null ? null : cupReactions(channel, { cupId, stage, tableNo }, requestId)),
    [channel, cupId, stage, tableNo, requestId]
  );

  const turn = (make: (base: { requestId: string; table: cup.TableKey; turnId: string }) => cup.TableClientMessage): void => {
    if (seatTable === null || turnId === undefined) return;
    const id = requestId();
    if (send(make({ requestId: id, table: seatTable, turnId }))) dispatch({ type: "sent", requestId: id, kind: "turn", turnId });
    else dispatch({ type: "unsent", kind: "turn", now: Date.now() });
  };

  return {
    state,
    screen,
    // The server sends the table as the line opens, before it answers what the page asks of the account. A line that is stopped tells nothing more.
    ownMatch: ownMatch(state, (live?.state.me ?? null) !== null || link === "stopped"),
    canGo: canGoToTable(state),
    notice,
    link,
    reactions,
    open: () => dispatch({ type: "open" }),
    leave,
    watch: (stage, tableNo) => {
      const cupId = live?.state.summary?.data.played?.cupId;
      if (cupId === undefined) return;
      const key = { cupId, stage, tableNo };
      const id = requestId();
      if (send({ type: "CUP_TABLE_WATCH", requestId: id, table: key })) dispatch({ type: "watch", key, requestId: id });
    },
    bid: (bid) => turn((base) => ({ type: "CUP_TABLE_BID", ...base, bid })),
    move: (move) =>
      turn((base) => ({
        type: "CUP_TABLE_MOVE",
        ...base,
        tile: move.tile,
        ...(move.declaredNumber === undefined ? {} : { declaredNumber: move.declaredNumber })
      })),
    openEye: (press) => {
      if (seatTable === null || turnId === undefined) return false;
      const id = requestId();
      const isGone = send({ type: "CUP_TABLE_OPEN_EYE", requestId: id, table: seatTable, turnId, ...press });
      if (isGone) dispatch({ type: "sent", requestId: id, kind: "eye" });
      return isGone;
    },
    resume: () => {
      if (seatTable === null) return;
      const id = requestId();
      if (send({ type: "CUP_TABLE_RESUME", requestId: id, table: seatTable })) dispatch({ type: "sent", requestId: id, kind: "resume" });
    },
    chat: (text) => {
      if (shownTable === null || text.trim() === "" || state.sending !== null) return;
      const id = requestId();
      if (send({ type: "CUP_TABLE_CHAT_SEND", requestId: id, table: shownTable, text })) dispatch({ type: "chatSent", requestId: id, text });
      else dispatch({ type: "unsent", kind: "chat", now: Date.now() });
    },
    draft: (text) => dispatch({ type: "draft", text }),
    playHere
  };
}
