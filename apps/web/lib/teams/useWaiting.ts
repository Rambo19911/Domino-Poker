"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useSocialNews } from "../social/useSocial";
import type { InTeam } from "./parts";
import { endIn, steadyRows, waitingRows, type CoinRequest, type RequestEnd, type WaitingRow } from "./requests";

type Ends = ReadonlyMap<string, RequestEnd>;

export interface Waiting {
  readonly rows: readonly WaitingRow[];
  /** What became of a request, as far as this page has heard. */
  readonly endOf: (requestId: string) => RequestEnd | undefined;
  /** The page itself has ended it. */
  readonly tell: (requestId: string, end: RequestEnd) => void;
  /** For the row of the own request that was answered: it stays until whoever asked puts it away, or asks again. `null`: it is another row. */
  readonly putAway: (row: WaitingRow) => (() => void) | null;
}

/** What waits in the team, as it is shown. `isBusy`: the hand is at work on it. */
export function useWaiting(state: InTeam, isBusy: boolean): Waiting {
  const [ends, setEnds] = useState<Ends>(new Map());
  const tell = (requestId: string, end: RequestEnd): void => setEnds((before) => new Map(before).set(requestId, end));
  useSocialNews((message) => {
    const told = endIn(message);
    if (told !== null) tell(told.requestId, told.end);
  });
  const { answered, forget } = useAnswered(state, ends);

  const open = waitingRows(state);
  const wanted = answered === null ? open : [{ id: answered.requestId, isOver: true, asks: answered }, ...open];
  const before = useRef<readonly WaitingRow[]>([]);
  const rows = steadyRows(before.current, wanted, isBusy);
  useEffect(() => {
    before.current = rows;
  });
  return {
    rows,
    endOf: (requestId) => ends.get(requestId),
    tell,
    putAway: ({ id }) =>
      id !== answered?.requestId
        ? null
        : () => {
            // At once, whatever the hand does.
            before.current = before.current.filter((row) => row.id !== id);
            forget();
          }
  };
}

/** A member who asked reads the answer. What they took back themselves needs none, and a leader has none to wait for. */
function useAnswered(state: InTeam, ends: Ends): { readonly answered: CoinRequest | null; readonly forget: () => void } {
  const [own, setOwn] = useState<CoinRequest | null>(null);
  const asked = state.role === "member" ? state.requests.find(({ isMine }) => isMine) : undefined;
  if (asked !== undefined && asked.requestId !== own?.requestId) setOwn(asked);
  const end = own === null ? undefined : ends.get(own.requestId);
  const isOver = state.role === "member" && asked === undefined;
  return { answered: isOver && isAnswer(end) ? own : null, forget: () => setOwn(null) };
}

const isAnswer = (end: RequestEnd | undefined): boolean => end !== undefined && end.state !== "cancelled";

/** After the rows have moved a press so soon was meant for what stood there. */
const REST_MS = 600;

/** Makes presses that do nothing as long as what is pressed has only just come to stand where it is. `places`: what stands where. */
export function useCalm(places: string): <Of>(press: (of: Of) => void) => (of: Of) => void {
  const known = useRef(places);
  const movedAt = useRef(-Infinity);
  useLayoutEffect(() => {
    if (known.current === places) return;
    known.current = places;
    movedAt.current = performance.now();
  }, [places]);
  return (press) => (of) => {
    if (performance.now() - movedAt.current >= REST_MS) press(of);
  };
}
