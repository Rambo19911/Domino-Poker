import { update } from "@domino-poker/shared";

/**
 * What the client knows of the server's update, as one pure state: the last
 * answer of `GET /update/status`, and a socket closed for a restart. A server
 * that does not answer tells nothing: the stage then moves by the clock. The banner, the start buttons and the pace of asking all read the
 * stage it is in; every instant here is this device's clock, the server's
 * deadline having been moved onto it as the answer came.
 */
export const WATCH = {
  /** A countdown is heard of within this: an emergency gives two minutes in all. */
  askMs: 30_000,
  /** While the update runs: its end is seen within seconds. */
  updatingAskMs: 3_000,
  /** Asked this long after the deadline, so the server's clock has passed it too. */
  afterDeadlineMs: 300,
  updatedMs: 8_000,
  /** A server silent for this long is down, not updating: nothing more is said of an update. */
  giveUpMs: 5 * 60_000
} as const;

export interface Watch {
  /** The version the server last said it runs. */
  readonly version: string | null;
  readonly countdown: { readonly version: string; readonly deadline: number } | null;
  /** Since when the update runs, as the server or its closed socket told. */
  readonly updatingSince: number | null;
  readonly updated: { readonly version: string; readonly at: number } | null;
}

export type WatchEvent =
  | { readonly type: "answer"; readonly status: update.UpdateStatus; readonly askedAt: number; readonly at: number }
  /** The server is one that knows nothing of updates. */
  | { readonly type: "absent" }
  /** The socket was closed with "Service Restart". */
  | { readonly type: "restart"; readonly at: number }
  /** The page was loaded again for this version. */
  | { readonly type: "told"; readonly version: string; readonly at: number };

export type Stage =
  | { readonly kind: "none" }
  | { readonly kind: "countdown"; readonly version: string; readonly deadline: number }
  | { readonly kind: "updating" }
  | { readonly kind: "updated"; readonly version: string };

export const IDLE_WATCH: Watch = { version: null, countdown: null, updatingSince: null, updated: null };
const NONE: Stage = { kind: "none" };

export function reduceWatch(watch: Watch, event: WatchEvent): Watch {
  switch (event.type) {
    case "answer":
      return onAnswer(watch, event);
    case "absent":
      return IDLE_WATCH;
    case "restart":
      return { ...watch, updatingSince: watch.updatingSince ?? event.at };
    case "told":
      return { ...watch, updated: { version: event.version, at: event.at } };
  }
}

function onAnswer(watch: Watch, { status, askedAt, at }: Extract<WatchEvent, { type: "answer" }>): Watch {
  const { version, notice, serverNow } = status;
  const newer = watch.version !== null && update.compareVersions(version, watch.version) > 0;
  // An answer still on its way as the socket closed is of the server before the restart: it does not end the update.
  const restartedSince = watch.updatingSince !== null && askedAt < watch.updatingSince;
  return {
    version,
    countdown: notice?.phase === "countdown" ? { version: notice.version, deadline: notice.deadline - serverNow + at } : null,
    updatingSince: notice?.phase === "ready" || restartedSince ? (watch.updatingSince ?? at) : null,
    updated: newer ? { version, at } : watch.updated
  };
}

export function stageAt(watch: Watch, now: number): Stage {
  const since = updatingFrom(watch);
  if (since !== null && now >= since) return now < since + WATCH.giveUpMs ? { kind: "updating" } : NONE;
  if (watch.countdown !== null) return { kind: "countdown", ...watch.countdown };
  if (watch.updated !== null && now < watch.updated.at + WATCH.updatedMs) return { kind: "updated", version: watch.updated.version };
  return NONE;
}

/** The instant the update began, or will: told outright, else the countdown's end. */
function updatingFrom(watch: Watch): number | null {
  return watch.updatingSince ?? watch.countdown?.deadline ?? null;
}

/** Milliseconds until the stage changes by the clock alone; `null` when it does not. */
export function msToChange(watch: Watch, now: number): number | null {
  const since = updatingFrom(watch);
  const changes = [since, since === null ? null : since + WATCH.giveUpMs, watch.updated === null ? null : watch.updated.at + WATCH.updatedMs];
  const ahead = changes.filter((at) => at !== null).filter((at) => at > now);
  return ahead.length === 0 ? null : Math.min(...ahead) - now;
}

/** Milliseconds until the server is asked again, or null for "do not ask". */
export function nextAskDelay(input: { readonly visible: boolean; readonly stage: Stage; readonly now: number }): number | null {
  if (!input.visible) return null;
  if (input.stage.kind === "updating") return WATCH.updatingAskMs;
  if (input.stage.kind !== "countdown") return WATCH.askMs;
  return Math.min(WATCH.askMs, Math.max(0, input.stage.deadline - input.now) + WATCH.afterDeadlineMs);
}

/** The minutes a screen reader is told again when they are reached. */
const MARKS = [1, 5, 10] as const;

/** The minutes last told of a countdown that appeared with `firstMs` left, now that `leftMs` are. */
export function announcedMinutes(firstMs: number, leftMs: number): number {
  return Math.min(Math.ceil(firstMs / 60_000), ...MARKS.filter((mark) => leftMs <= mark * 60_000));
}
