"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { tileKey } from "@domino-poker/core";
import type { HintDeniedEvent, HintGrantedEvent } from "@domino-poker/shared";

import { useFreeHint } from "../eye/useFreeHint";
import { computeMpHint } from "./botView";
import type { GameSnapshot } from "./clientView";

/** How many tiles the viewer has seen opened with Crystal Eye. */
const openedOn = (snapshot: GameSnapshot | undefined): number => snapshot?.eyeTiles?.length ?? 0;

/** What the Sage was asked in a turn and has not said yet. It is of that turn alone: in another one it is nothing. */
interface Asked {
  readonly turnId: string | undefined;
  /** The name it went to the server under, and the line it went on; null: the hint is the player's, and it is worked out here. */
  readonly sent: { readonly requestId: string; readonly line: string | undefined } | null;
}

/** An answer comes on the line it was asked on or not at all. */
const isUnderWay = (asked: Asked | null, turnId: string | undefined, line: string | undefined): boolean =>
  asked !== null && asked.turnId === turnId && (asked.sent === null || asked.sent.line === line);

/** The name of what was asked in this turn on a line that is gone. The server may have counted it. */
const unansweredIn = (asked: Asked | null, turnId: string | undefined, line: string | undefined): string | undefined =>
  asked?.turnId === turnId && !isUnderWay(asked, turnId, line) ? asked?.sent?.requestId : undefined;

/** MP padoma UI stāvoklis (dala poga + izgaismošana). */
export interface MpHint {
  readonly hintsRemaining: number;
  readonly hintComputing: boolean;
  readonly recommendedTileKey: string | null;
  readonly recommendedDeclaredNumber: number | undefined;
  readonly hintEnabled: boolean;
  readonly useHint: () => void;
}

export interface UseMpHintParams {
  readonly snapshot: GameSnapshot | undefined;
  readonly turnId: string | undefined;
  /** The name of the connection: each time the page is welcomed by the server it is another. */
  readonly line: string | undefined;
  readonly currentRound: number | undefined;
  readonly isViewerMoveTurn: boolean;
  /** How many hints a round the viewer's level gives; it may become known after the round began. */
  readonly hintsPerRound: number;
  /** How many of them the server has counted in this round, as the room says it; missing for none. */
  readonly hintsUsed: number | undefined;
  /** Sends `REQUEST_HINT` and gives its name; undefined: it could not go. `again`: the name to send it under, if it has one. */
  readonly requestHint: (again: string | undefined) => string | undefined;
  /** Reģistrē servera padoma atbildes apstrādātāju `MultiplayerClient`-am. */
  readonly registerHintResponse: (
    handler: ((event: HintGrantedEvent | HintDeniedEvent) => void) | undefined
  ) => void;
}

/**
 * MP "supportHuman" padoma slānis (B daļa). Serveris ir kvotas autoritāte; klients rēķina
 * pašu padomu (D8). Plūsma: `useHint()` → `REQUEST_HINT` → serveris atbild `HINT_GRANTED`
 * (kvota atskaitīta) → lokāli palaiž epic worker (`computeMpHint`) → izgaismo ieteikto kauliņu.
 *
 * Korektuma sargi:
 *  - **D9 idempotence:** atbildi pieņem tikai, ja tās `requestId` sakrīt ar pēdējo pieprasījumu.
 *  - **D11 atcelšana:** izgaismojumu pielieto tikai, ja `turnId` kopš granta NAV mainījies;
 *    ieteikumu notīra pie turna/raunda maiņas (worker var atgriezties par vecu pozīciju).
 *  - A line that is lost answers nothing: in the same turn the hint can be asked for again, under the same name, so that the
 *    server counts it once.
 *  - Kvotu atiestata katrā jaunā raundā (atspoguļo servera efemēro reset).
 */
export function useMpHint(params: UseMpHintParams): MpHint {
  const { snapshot, turnId, line, currentRound, isViewerMoveTurn, hintsPerRound, hintsUsed = 0, requestHint, registerHintResponse } =
    params;

  /** As the server last answered in this round; until it does, the whole of the level is left. */
  const [countedByServer, setCountedByServer] = useState<number | null>(null);
  // An answer may be lost, and the room comes after it: in a round there are only ever fewer.
  const hintsRemaining = Math.max(0, Math.min(countedByServer ?? hintsPerRound, hintsPerRound - hintsUsed));
  const [recommended, setRecommended] = useState<{
    readonly tileKey: string;
    readonly declaredNumber: number | undefined;
  } | null>(null);

  // Jaunākās vērtības async atbildes/klikšķa apstrādei (bez stale closures).
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const turnIdRef = useRef(turnId);
  turnIdRef.current = turnId;
  const lineRef = useRef(line);
  lineRef.current = line;
  const requestHintRef = useRef(requestHint);
  requestHintRef.current = requestHint;
  const gateRef = useRef({ isViewerMoveTurn, hintsRemaining });
  gateRef.current = { isViewerMoveTurn, hintsRemaining };
  /**
   * The one place that knows of a request under way, from the press to the advice. A ref, and drawn anew with each change:
   * state would be known only in the next picture, and two presses in one tick would burn two hints.
   */
  const askedRef = useRef<Asked | null>(null);
  const [, redraw] = useReducer((times: number) => times + 1, 0);
  const setAsked = useCallback((asked: Asked | null) => {
    askedRef.current = asked;
    redraw();
  }, []);
  const hintComputing = isUnderWay(askedRef.current, turnId, line);
  const isUnanswered = unansweredIn(askedRef.current, turnId, line) !== undefined;

  const { isFree, paidIn, spend } = useFreeHint(openedOn(snapshot), turnId, () => setRecommended(null));
  const isFreeRef = useRef(isFree);
  isFreeRef.current = isFree;

  // Kvota atjaunojas katrā raundā (serveris to atiestata efemēri); notīra ieteikumu un to, kas ir ceļā.
  useEffect(() => {
    setCountedByServer(null);
    setRecommended(null);
    setAsked(null);
  }, [currentRound, setAsked]);

  // D11: turna maiņa → ieteikums novecojis, notīram.
  useEffect(() => setRecommended(null), [turnId]);

  const compute = useCallback((snap: GameSnapshot, askedAt: string | undefined) => {
    const asked: Asked = { turnId: askedAt, sent: null };
    setAsked(asked);
    void computeMpHint(snap)
      .then((move) => {
        // D11: turns nomainījies, kamēr rēķināja → izmetam. The same for a tile that was opened meanwhile.
        if (askedRef.current !== asked || turnIdRef.current !== askedAt || openedOn(snapshotRef.current) > openedOn(snap)) return;
        setRecommended({ tileKey: tileKey(move.tile), declaredNumber: move.declaredNumber });
      })
      .catch(() => undefined)
      .then(() => {
        if (askedRef.current === asked) setAsked(null);
      });
  }, [setAsked]);

  const handleResponse = useCallback((event: HintGrantedEvent | HintDeniedEvent) => {
    const asked = askedRef.current;
    if (asked?.sent?.requestId !== event.requestId) return; // D9: tikai jaunākā pieprasījuma atbilde
    if (asked.turnId !== turnIdRef.current) return; // What was counted for it, the room says.

    if (event.type === "HINT_DENIED") {
      // Tikai kvotas izsmelšana atspoguļojas skaitītājā; citi iemesli (svešs turns / nepieder)
      // ir pārejoši — skaitītāju nemainām, tikai apturam ielādi.
      if (event.reason === "no_quota") setCountedByServer(0);
      setAsked(null);
      return;
    }

    // HINT_GRANTED: serveris atskaitīja kvotu → sinhronizējam skaitītāju un rēķinam lokāli.
    setCountedByServer(event.hintsRemaining);
    paidIn(asked.turnId);
    const snap = snapshotRef.current;
    if (snap) compute(snap, asked.turnId);
    else setAsked(null);
  }, [compute, paidIn, setAsked]);

  useEffect(() => {
    registerHintResponse(handleResponse);
    return () => registerHintResponse(undefined);
  }, [registerHintResponse, handleResponse]);

  const useHint = useCallback(() => {
    const gate = gateRef.current;
    const turn = turnIdRef.current;
    if (isUnderWay(askedRef.current, turn, lineRef.current) || !gate.isViewerMoveTurn) return;
    const unanswered = unansweredIn(askedRef.current, turn, lineRef.current);
    // The server only counts the hints: it need not hear of one that is free.
    if (unanswered === undefined && isFreeRef.current && snapshotRef.current) {
      spend();
      compute(snapshotRef.current, turn);
      return;
    }
    if (unanswered === undefined && gate.hintsRemaining <= 0) return;
    const requestId = requestHintRef.current(unanswered);
    if (requestId === undefined) return;
    setRecommended(null);
    setAsked({ turnId: turn, sent: { requestId, line: lineRef.current } });
  }, [compute, spend, setAsked]);

  return {
    hintsRemaining,
    hintComputing,
    recommendedTileKey: recommended?.tileKey ?? null,
    recommendedDeclaredNumber: recommended?.declaredNumber,
    hintEnabled: isViewerMoveTurn && (hintsRemaining > 0 || isFree || isUnanswered) && !hintComputing,
    useHint
  };
}
