"use client";

import { PROTOCOL_VERSION } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import type { SharedConnection } from "../live/sharedConnection";
import { versionReload } from "../pwa/versionReload";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import type { UpdateState } from "./UpdateContext";
import { fetchUpdateStatus } from "./updateApi";
import { IDLE_WATCH, msToChange, nextAskDelay, reduceWatch, stageAt, WATCH, type Stage, type Watch, type WatchEvent } from "./watch";

/** The version this tab has already been told it runs now. */
const TOLD_KEY = "domino-poker-update-told";

/**
 * Follows the server's update for every screen: asks `GET /update/status` at
 * the pace `nextAskDelay` sets while the page is seen, hears the socket close
 * for a restart, and asks for the page's reload when the server runs another
 * version.
 */
export function useUpdate(connection: SharedConnection | null): UpdateState {
  const [watch, dispatch] = useReducer(reduceWatch, IDLE_WATCH);
  const visible = usePageVisible();
  const { ask, asked } = useAsk(dispatch);
  const stage = useStage(watch);

  useEffect(() => {
    if (visible) ask();
  }, [visible, ask]);
  useEffect(() => {
    const delay = nextAskDelay({ visible, stage, now: Date.now() });
    if (delay === null) return;
    const timer = setTimeout(ask, delay);
    return () => clearTimeout(timer);
  }, [visible, stage, asked, ask]);
  useEffect(
    () =>
      connection?.onServerRestart(() => {
        dispatch({ type: "restart", at: Date.now() });
        ask();
      }),
    [connection, ask]
  );
  useToldOnce(stage, dispatch);

  return useMemo(() => ({ stage, startsHeld: stage.kind === "countdown" || stage.kind === "updating", checkNow: ask }), [stage, ask]);
}

/** One request at a time. `asked` counts them, so the next one is timed even when the answer changed nothing. */
function useAsk(dispatch: (event: WatchEvent) => void): { readonly ask: () => void; readonly asked: number } {
  const [asked, setAsked] = useState(0);
  const under = useRef(false);
  const ask = useCallback(() => {
    if (under.current) return;
    under.current = true;
    const askedAt = Date.now();
    void fetchUpdateStatus().then((answer) => {
      under.current = false;
      setAsked((count) => count + 1);
      if (answer.kind === "absent") dispatch({ type: "absent" });
      if (answer.kind !== "status") return;
      dispatch({ type: "answer", status: answer.status, askedAt, at: Date.now() });
      versionReload.serverIs(answer.status.version);
    });
  }, [dispatch]);
  return { ask, asked };
}

/** The stage now, drawn again at the instant the clock alone changes it. The same stage keeps its object. */
function useStage(watch: Watch): Stage {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const held = useRef<Stage>({ kind: "none" });
  const next = stageAt(watch, Date.now());
  if (JSON.stringify(next) !== JSON.stringify(held.current)) held.current = next;
  const stage = held.current;
  useEffect(() => {
    const left = msToChange(watch, Date.now());
    if (left === null) return;
    const timer = setTimeout(redraw, left);
    return () => clearTimeout(timer);
  }, [watch, stage]);
  return stage;
}

/** A page reloaded for the update says so, and a tab says it of a version once: here, or after its reload. */
function useToldOnce(stage: Stage, dispatch: (event: WatchEvent) => void): void {
  useEffect(() => {
    const version = versionReload.cameFor();
    if (version !== null && readSessionStorage(TOLD_KEY) !== version) dispatch({ type: "told", version, at: Date.now() });
  }, [dispatch]);
  const shown = stage.kind === "updated" ? stage.version : null;
  useEffect(() => {
    if (shown === null) return;
    // Told once it could be read: a page reloaded before that says it again.
    const timer = setTimeout(() => writeSessionStorage(TOLD_KEY, shown), WATCH.updatedMs / 2);
    return () => clearTimeout(timer);
  }, [shown]);
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState !== "hidden");
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

/**
 * The server speaks another protocol than this page: its screens on the socket
 * are dead, and only a page of the server's version helps. Reloaded once, for
 * the version the server tells or, where it tells none, for the protocol.
 */
export function useProtocolMismatch(connection: SharedConnection | null, checkNow: () => void): boolean {
  const [mismatch, setMismatch] = useState(false);
  useEffect(
    () =>
      connection?.onLink((link) => {
        const refused = link === "stopped" && connection.gameView().lastError?.code === "PROTOCOL_VERSION_MISMATCH";
        setMismatch(refused);
        if (!refused) return;
        versionReload.want(`protocol-${PROTOCOL_VERSION}`);
        checkNow();
      }),
    [connection, checkNow]
  );
  return mismatch;
}
