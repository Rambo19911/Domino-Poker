"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { apiUpdate, apiUpdateAction } from "@/lib/api";
import { pollWhileVisible } from "@/lib/poll";
import { UpdateSession } from "@/lib/updateSession";

import { UpdateView } from "./UpdatePanels";

const REFRESH_MS = 3_000;
/** Twice a second, so that no second of a countdown is skipped. */
const TICK_MS = 500;

/**
 * The update service (slice U6): what waits, what players see of it, and the
 * three buttons. It keeps asking while the server is restarted under it, also
 * with a dialog open: what the dialog says is made from the last answer.
 */
export default function UpdatePage() {
  const router = useRouter();
  const [session] = useState(
    () => new UpdateSession({ ask: apiUpdate, act: apiUpdateAction, stopwatch: () => performance.now(), signedOut: () => router.replace("/") })
  );
  const state = useSyncExternalStore(session.subscribe, session.read, session.read);
  const [stopwatch, setStopwatch] = useState(0);
  useEffect(() => pollWhileVisible(session.refresh, REFRESH_MS), [session]);
  useEffect(() => {
    const timer = setInterval(() => setStopwatch(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <UpdateView
      state={state}
      stopwatch={stopwatch}
      onOpen={(action) => session.open(action)}
      onClose={() => session.close()}
      onConfirm={() => void session.confirm()}
    />
  );
}
