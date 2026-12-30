"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { tileKey } from "@domino-poker/core";
import type { HintDeniedEvent, HintGrantedEvent } from "@domino-poker/shared";

import { useFreeHint } from "../eye/useFreeHint";
import { computeMpHint } from "./botView";
import type { GameSnapshot } from "./clientView";

/** How many tiles the viewer has seen opened with Crystal Eye. */
const openedOn = (snapshot: GameSnapshot | undefined): number => snapshot?.eyeTiles?.length ?? 0;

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
  readonly currentRound: number | undefined;
  readonly isViewerMoveTurn: boolean;
  /** How many hints a round the viewer's level gives; it may become known after the round began. */
  readonly hintsPerRound: number;
  /** Sūta `REQUEST_HINT`; atgriež `requestId` (vai `undefined`, ja nav aktīva turna). */
  readonly requestHint: () => string | undefined;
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
 *  - Kvotu atiestata katrā jaunā raundā (atspoguļo servera efemēro reset).
 */
export function useMpHint(params: UseMpHintParams): MpHint {
  const { snapshot, turnId, currentRound, isViewerMoveTurn, hintsPerRound, requestHint, registerHintResponse } =
    params;

  /** As the server last said in this round; until it does, the whole of the level is left. */
  const [countedByServer, setCountedByServer] = useState<number | null>(null);
  const hintsRemaining = countedByServer ?? hintsPerRound;
  const [hintComputing, setHintComputing] = useState(false);
  const [recommended, setRecommended] = useState<{
    readonly tileKey: string;
    readonly declaredNumber: number | undefined;
  } | null>(null);

  // Jaunākās vērtības async atbildes/klikšķa apstrādei (bez stale closures).
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const turnIdRef = useRef(turnId);
  turnIdRef.current = turnId;
  const requestHintRef = useRef(requestHint);
  requestHintRef.current = requestHint;
  const gateRef = useRef({ isViewerMoveTurn, hintsRemaining });
  gateRef.current = { isViewerMoveTurn, hintsRemaining };
  /** Pēdējais gaidošais pieprasījums (korelācijai; tikai jaunākais tiek pieņemts). */
  const pendingRef = useRef<{ readonly requestId: string; readonly turnId: string | undefined } | null>(
    null
  );
  /**
   * Sinhrons "pieprasījums ceļā" sargs (klikšķis → atbilde → aprēķins). Vajadzīgs, jo
   * `hintComputing` state parādās refā tikai NĀKAMAJĀ renderī — bez šī divi ātri klikšķi
   * tajā pašā tickā abi izietu cauri un sadedzinātu DIVAS kvotas (serveris atskaita abas).
   */
  const inFlightRef = useRef(false);

  const { isFree, paidIn, spend } = useFreeHint(openedOn(snapshot), turnId, () => setRecommended(null));
  const isFreeRef = useRef(isFree);
  isFreeRef.current = isFree;

  // Kvota atjaunojas katrā raundā (serveris to atiestata efemēri); notīra ieteikumu + ceļā-sargu.
  useEffect(() => {
    setCountedByServer(null);
    setRecommended(null);
    setHintComputing(false);
    pendingRef.current = null;
    inFlightRef.current = false;
  }, [currentRound]);

  // D11: turna maiņa → ieteikums novecojis, notīram; atbrīvojam ceļā-sargu jaunam turnam
  // (pendingRef paliek, lai novēlots grants joprojām sinhronizē skaitītāju; D9 sargā korelāciju).
  useEffect(() => {
    setRecommended(null);
    inFlightRef.current = false;
  }, [turnId]);

  const compute = useCallback((snap: GameSnapshot, askedAt: string | undefined) => {
    void computeMpHint(snap)
      .then((move) => {
        // D11: turns nomainījies, kamēr rēķināja → izmetam. The same for a tile that was opened meanwhile.
        if (turnIdRef.current !== askedAt || openedOn(snapshotRef.current) > openedOn(snap)) return;
        setRecommended({ tileKey: tileKey(move.tile), declaredNumber: move.declaredNumber });
      })
      .catch(() => undefined)
      .then(() => {
        inFlightRef.current = false;
        setHintComputing(false);
      });
  }, []);

  const handleResponse = useCallback((event: HintGrantedEvent | HintDeniedEvent) => {
    const pending = pendingRef.current;
    if (!pending || pending.requestId !== event.requestId) return; // D9: tikai jaunākā pieprasījuma atbilde

    if (event.type === "HINT_DENIED") {
      // Tikai kvotas izsmelšana atspoguļojas skaitītājā; citi iemesli (svešs turns / nepieder)
      // ir pārejoši — skaitītāju nemainām, tikai apturam ielādi.
      if (event.reason === "no_quota") setCountedByServer(0);
      setHintComputing(false);
      pendingRef.current = null;
      inFlightRef.current = false;
      return;
    }

    // HINT_GRANTED: serveris atskaitīja kvotu → sinhronizējam skaitītāju un rēķinam lokāli.
    setCountedByServer(event.hintsRemaining);
    paidIn(pending.turnId);
    pendingRef.current = null;
    const snap = snapshotRef.current;
    if (!snap) {
      setHintComputing(false);
      inFlightRef.current = false;
      return;
    }
    compute(snap, pending.turnId);
  }, [compute, paidIn]);

  useEffect(() => {
    registerHintResponse(handleResponse);
    return () => registerHintResponse(undefined);
  }, [registerHintResponse, handleResponse]);

  const useHint = useCallback(() => {
    const gate = gateRef.current;
    // `inFlightRef` ir SINHRONS sargs (state atjaunojas tikai nākamajā renderī) — novērš
    // dubultu kvotas tēriņu no diviem klikšķiem vienā tickā.
    if (inFlightRef.current || !gate.isViewerMoveTurn) return;
    // The server only counts the hints: it need not hear of one that is free.
    if (isFreeRef.current && snapshotRef.current) {
      inFlightRef.current = true;
      spend();
      setHintComputing(true);
      compute(snapshotRef.current, turnIdRef.current);
      return;
    }
    if (gate.hintsRemaining <= 0) return;
    const requestId = requestHintRef.current();
    if (requestId === undefined) return;
    inFlightRef.current = true;
    pendingRef.current = { requestId, turnId: turnIdRef.current };
    setRecommended(null);
    setHintComputing(true);
  }, [compute, spend]);

  return {
    hintsRemaining,
    hintComputing,
    recommendedTileKey: recommended?.tileKey ?? null,
    recommendedDeclaredNumber: recommended?.declaredNumber,
    hintEnabled: isViewerMoveTurn && (hintsRemaining > 0 || isFree) && !hintComputing,
    useHint
  };
}
