/**
 * The update service on the admin page: what `GET /admin/update` answers, and the
 * texts the owner reads before and after pressing a button. The server parses its
 * answer with a schema before it sends it (apps/server/src/update/updateAdminView.ts);
 * these types are that schema's shape, and the server's contract test parses this
 * app's fixtures with it, so the two cannot drift apart unseen.
 *
 * Every time here is the server's. `now` is never this computer's clock: it is the
 * server's `serverNow` plus what has passed since the answer came (`serverTime`).
 */

export type UpdatePhase = "idle" | "blocked" | "quiet" | "countdown" | "ready" | "stalled";
export type UpdateAction = "force" | "cancel" | "rollback";

export interface Pending {
  readonly id: string;
  readonly version: string;
  readonly emergency: boolean;
  readonly builtAt: number;
  readonly firstPendingAt: number;
}

export interface UpdateResult {
  readonly version: string;
  readonly outcome: "applied" | "failed" | "cancelled";
  readonly at: number;
  readonly reason: string | null;
  readonly commandId: string | null;
  readonly previousVersion: string | null;
}

export interface NoteSections {
  readonly new: readonly string[];
  readonly fixes: readonly string[];
  readonly changes: readonly string[];
}

export interface Release {
  readonly version: string;
  readonly appliedAt: number;
  /** The version it came with, when it never ran by itself. */
  readonly appliedWith: string | null;
  readonly players: NoteSections;
  readonly internal: NoteSections;
}

export interface AdminUpdate {
  /** `false`: the server has no `UPDATE_DIR`, and nothing here ever changes. */
  readonly enabled: boolean;
  readonly version: string;
  readonly serverNow: number;
  readonly phase: UpdatePhase;
  readonly since: number | null;
  readonly deadline: number | null;
  readonly forced: boolean;
  readonly pending: Pending | null;
  readonly activeHumans: number;
  readonly previousVersion: string | null;
  readonly lastResult: UpdateResult | null;
  /** A pressed "cancel" or "rollback" the updater has not carried out yet. */
  readonly command: { readonly id: string; readonly kind: "cancel" | "rollback"; readonly at: number } | null;
  /** When the waiting release is counted down although people still play. */
  readonly nightAt: number | null;
  readonly countdownMs: number;
  readonly forceCountdownMs: number;
  readonly timeZone: string;
  readonly history: readonly Release[];
}

// ---- asking the server ----

export type UpdateAnswer =
  | { readonly kind: "view"; readonly view: AdminUpdate }
  /** Nobody there, or not able to answer: what a restart looks like from here. */
  | { readonly kind: "away" }
  | { readonly kind: "signed_out" }
  | { readonly kind: "refused"; readonly error: string };

/** What an HTTP status means for this page. Only a 401 signs the admin out: a server that restarts says nothing about the session. */
export function answerKind(status: number): UpdateAnswer["kind"] {
  if (status === 401) {
    return "signed_out";
  }
  if (status >= 500) {
    return "away";
  }
  return status === 200 ? "view" : "refused";
}

/** What the page knows. `at` and `awaySince` are on this page's own stopwatch (`performance.now()`), not a clock. */
export interface Known {
  readonly view: AdminUpdate | null;
  readonly at: number;
  readonly awaySince: number | null;
  readonly refused: string | null;
}

export const NOTHING_KNOWN: Known = { view: null, at: 0, awaySince: null, refused: null };

/** What the page knows after an answer. While the server is away, what it said last stays. */
export function learn(known: Known, answer: UpdateAnswer, at: number): Known {
  switch (answer.kind) {
    case "view":
      return { view: answer.view, at, awaySince: null, refused: null };
    case "away":
      return { ...known, awaySince: known.awaySince ?? at };
    case "refused":
      return { ...known, awaySince: null, refused: answer.error };
    case "signed_out":
      return known;
  }
}

/** The server's clock now, from its last answer and this page's stopwatch, which may have been read just before that. */
export function serverTime(view: AdminUpdate, at: number, stopwatch: number): number {
  return view.serverNow + Math.max(0, stopwatch - at);
}

// ---- words ----

export function peopleText(count: number): string {
  if (count === 0) {
    return "Nobody is in a game";
  }
  return count === 1 ? "1 person is in a game" : `${count} people are in a game`;
}

/** `10 min`, or `90 s` when it is no whole number of minutes. */
export function lengthText(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.round(ms / 1_000)} s`;
}

/** `6:59`. A second that has begun counts, so `0:00` is the end and not before it. */
export function countdownText(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** `2026-12-22 04:00` as a clock in `timeZone` shows it. */
export function timeIn(timeZone: string, ms: number): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(ms);
}

const RESTART_AT_ONCE = "Nobody is in a game now, so the server restarts at once, without a countdown.";
const WHAT_A_RESTART_ENDS = "Games still running when the server restarts, and rooms still waiting for players, are cancelled and their entry fees go back.";

export interface PhaseText {
  readonly title: string;
  readonly meaning: string;
  readonly next: string;
  readonly tone: "calm" | "busy" | "alarm";
}

const OFF_TEXT: PhaseText = {
  title: "The update service is off",
  meaning: "UPDATE_DIR is not set on this server, so no release can wait here.",
  next: "Nothing on this page changes until it is set and the server is started again.",
  tone: "calm"
};
const IDLE_TEXT: PhaseText = { title: "Nothing is waiting", meaning: "No release waits to be installed.", next: "The next deploy puts one here.", tone: "calm" };

/** When a release that waits is installed, once no cup is in its way. */
function whenInstalled({ version, emergency }: Pending, view: AdminUpdate, now: number): string {
  const asSoon = `${version} is installed as soon as nobody plays.`;
  if (emergency) {
    return `${asSoon} If somebody plays, everyone gets a ${lengthText(view.forceCountdownMs)} countdown.`;
  }
  const countdown = `everyone gets a ${lengthText(view.countdownMs)} countdown`;
  return view.nightAt !== null && now < view.nightAt
    ? `${asSoon} If somebody still plays at ${timeIn(view.timeZone, view.nightAt)}, ${countdown}.`
    : `${asSoon} If somebody plays, ${countdown}.`;
}

type Teller = (pending: Pending, view: AdminUpdate, now: number) => PhaseText;

const PHASES: Readonly<Record<UpdatePhase, Teller>> = {
  // It waits, and the server has not looked yet: its rounds are 5 s apart.
  idle: ({ version }) => ({ title: `${version} has just arrived`, meaning: "The server has not looked at it yet.", next: "It does so within 5 seconds.", tone: "calm" }),
  quiet: (pending, view, now) => ({
    title: `${pending.version} waits for a quiet moment`,
    meaning: `${peopleText(view.activeHumans)}. Players are told nothing, and new games start as always.`,
    next: whenInstalled(pending, view, now),
    tone: "calm"
  }),
  blocked: (pending, view, now) => ({
    title: `${pending.version} waits for the Weekly Challenge to end`,
    meaning: "A Weekly Challenge is in check-in or running. Players are told nothing, and new games start as always.",
    next: `Once it is over: ${whenInstalled(pending, view, now)}`,
    tone: "busy"
  }),
  countdown: ({ version }, view) => ({
    title: `Everyone sees a countdown to ${version}`,
    meaning: `${view.forced ? "An admin pressed Install now. " : ""}No new game starts; the games that run can be finished.`,
    next: `At zero the server restarts, or sooner if everybody has finished. ${WHAT_A_RESTART_ENDS}`,
    tone: "busy"
  }),
  ready: ({ version }) => ({
    title: `${version} is being installed`,
    meaning: "The updater may restart the server at any moment. No new game starts.",
    next: "This page loses the server for up to a minute and goes on by itself.",
    tone: "busy"
  }),
  stalled: ({ version }) => ({
    title: `The updater did not come for ${version}`,
    meaning: "The server was ready, but nothing restarted it. Games are allowed again.",
    next: "Check the domino-updater service on the server, then press Install now or deploy again.",
    tone: "alarm"
  })
};

export function phaseText(view: AdminUpdate, now: number): PhaseText {
  if (!view.enabled) {
    return OFF_TEXT;
  }
  return view.pending === null ? IDLE_TEXT : PHASES[view.phase](view.pending, view, now);
}

/** What is left of the countdown players see; `null` when they see none. */
export function timeLeft(view: AdminUpdate, now: number): number | null {
  return view.phase === "countdown" && view.pending !== null && view.deadline !== null ? Math.max(0, view.deadline - now) : null;
}

/** A restart takes up to a minute, and taking a release back that does not start another. */
const LONG_AWAY_MS = 150_000;

/** The same, while the server does not answer. */
export function awayText(view: AdminUpdate | null, awayMs: number): PhaseText {
  const next = "This page keeps asking and goes on by itself. You stay signed in.";
  if (awayMs > LONG_AWAY_MS) {
    return {
      title: "The server has been away for too long",
      meaning: "A restart takes about a minute, and going back from a release that does not start about another.",
      next: "Look at the domino-poker and domino-updater services on the server. This page keeps asking.",
      tone: "alarm"
    };
  }
  const { pending = null, command = null } = view ?? {};
  if (pending === null && command?.kind !== "rollback") {
    return { title: "The server does not answer", meaning: "It may be restarting, or this computer may be offline.", next, tone: "busy" };
  }
  const why = pending === null ? "to go back to the release before" : `to install ${pending.version}`;
  return { title: "Restarting", meaning: `The server is away, most likely ${why}. That takes about a minute.`, next, tone: "busy" };
}

export interface Said {
  readonly text: string;
  readonly reason: string | null;
  readonly alarm: boolean;
}

/** How the updater's last work ended. */
export function resultText(result: UpdateResult, view: AdminUpdate): Said {
  const { version, outcome, reason } = result;
  const at = timeIn(view.timeZone, result.at);
  if (outcome === "applied") {
    return { text: `${version} was installed at ${at}.`, reason, alarm: false };
  }
  if (outcome === "cancelled") {
    // With a reason there was nothing to cancel, and the version is only the one that ran.
    return { text: reason === null ? `${version} was cancelled at ${at} and not installed.` : `Cancel was pressed, but it changed nothing (${at}).`, reason, alarm: false };
  }
  // A command that could not be carried out names the release that runs.
  if (version === view.version) {
    return { text: `The updater could not do what was asked of it (${at}).`, reason, alarm: true };
  }
  const now = view.pending?.version === version ? "It waits for another try." : "It no longer waits: deploy again to try once more.";
  return { text: `${version} could not be installed (${at}). ${now}`, reason, alarm: true };
}

/** The updater looks for a command every 5 s. */
const COMMAND_LATE_MS = 20_000;

/** A pressed button the updater has not carried out yet; `null` when there is none. */
export function commandText(view: AdminUpdate, now: number): Said | null {
  if (view.command === null) {
    return null;
  }
  const { kind, at } = view.command;
  const pressed = kind === "cancel" ? "Cancel was pressed" : "Roll back was pressed";
  return now - at > COMMAND_LATE_MS
    ? { text: `${pressed} at ${timeIn(view.timeZone, at)}, and the updater has not reacted. Check the domino-updater service on the server.`, reason: null, alarm: true }
    : { text: `${pressed}. The updater carries it out within a few seconds.`, reason: null, alarm: false };
}

const REFUSALS: Readonly<Record<string, string>> = {
  nothing_waiting: "Nothing is waiting any more: there is nothing to act on.",
  no_previous_release: "There is no earlier release to go back to.",
  update_off: "The update service is off on this server (UPDATE_DIR is not set).",
  csrf_failed: "The server did not accept this page's session. Sign out, sign in and try again.",
  not_found: "The release that runs now does not have this page: it is older than the update page."
};

/** A refusal code of the update routes, in a sentence. */
export function refusalText(code: string): string {
  return REFUSALS[code] ?? `Refused by the server: ${code}.`;
}

// ---- the buttons ----

export interface Button {
  readonly label: string;
  /** Why it cannot act now; `null` when it can. */
  readonly blocked: string | null;
}

const NOTHING_WAITS = "Nothing is waiting.";
const COMMAND_WAITS = "The updater has not carried out the last command yet.";

/** What keeps every button from acting, whatever it does. */
function blockedForAll({ enabled, pending, phase }: AdminUpdate): string | null {
  if (!enabled) {
    return "The update service is off.";
  }
  return phase === "ready" && pending !== null ? `${pending.version} is being installed now.` : null;
}

function forceBlocked(view: AdminUpdate, now: number): string | null {
  if (view.pending === null) {
    return NOTHING_WAITS;
  }
  const left = timeLeft(view, now);
  return left !== null && left <= view.forceCountdownMs ? "The countdown is already that short." : null;
}

function cancelBlocked({ pending, command }: AdminUpdate): string | null {
  if (pending === null) {
    return NOTHING_WAITS;
  }
  return command === null ? null : COMMAND_WAITS;
}

function rollbackBlocked({ previousVersion, pending, command }: AdminUpdate): string | null {
  if (previousVersion === null) {
    return "There is no earlier release to go back to.";
  }
  if (pending?.version === previousVersion) {
    return `${previousVersion} already waits to be installed.`;
  }
  return command === null ? null : COMMAND_WAITS;
}

export function buttonsOf(view: AdminUpdate, now: number): Readonly<Record<UpdateAction, Button>> {
  const all = blockedForAll(view);
  return {
    force: { label: `Install now (${lengthText(view.forceCountdownMs)} countdown)`, blocked: all ?? forceBlocked(view, now) },
    cancel: { label: "Cancel the waiting release", blocked: all ?? cancelBlocked(view) },
    rollback: { label: view.previousVersion === null ? "Roll back" : `Roll back to ${view.previousVersion}`, blocked: all ?? rollbackBlocked(view) }
  };
}

// ---- what a dialog says before a button acts ----

export interface UpdatePlan {
  readonly title: string;
  /** What must not be overlooked. */
  readonly warning: string | null;
  readonly body: readonly string[];
  readonly confirm: string;
  readonly danger: boolean;
}

/** What players see of a short countdown that is asked for now. */
function shortCountdown(view: AdminUpdate): string {
  return view.activeHumans === 0
    ? RESTART_AT_ONCE
    : `${peopleText(view.activeHumans)}. Everyone sees a ${lengthText(view.forceCountdownMs)} countdown, and no new game starts from then on.`;
}

function forcePlan(view: AdminUpdate): UpdatePlan {
  const version = view.pending?.version ?? "the release";
  return {
    title: `Install ${version} now?`,
    warning:
      view.phase === "blocked"
        ? "A Weekly Challenge is in check-in or running, and this does not wait for it: its tables stop in the middle of a round and go on after the restart from their last finished round."
        : null,
    body: [
      view.phase === "countdown" ? `The countdown everyone sees is cut to ${lengthText(view.forceCountdownMs)}.` : shortCountdown(view),
      WHAT_A_RESTART_ENDS,
      ...(view.phase === "blocked" ? [] : ["It does not wait for a Weekly Challenge: one that is in check-in or running is interrupted."]),
      `The game is away for about a minute. If ${version} does not start, ${view.version} is put back.`
    ],
    confirm: "Install now",
    danger: true
  };
}

function cancelPlan(view: AdminUpdate): UpdatePlan {
  const version = view.pending?.version ?? "the release";
  return {
    title: `Cancel ${version}?`,
    warning: null,
    body: [
      `${version} is not installed, and ${view.version} goes on running.`,
      view.phase === "countdown" ? "The countdown players see goes away, and new games start again." : "Players notice nothing, and no game is touched.",
      `To install ${version} after all, deploy again.`
    ],
    confirm: "Cancel the release",
    danger: false
  };
}

/** What comes between pressing "roll back" and the restart. */
function beforeRollback(view: AdminUpdate, previous: string): readonly string[] {
  if (view.phase === "blocked") {
    return [`A Weekly Challenge is in check-in or running, so ${previous} waits until it is over, unless you then press Install now.`];
  }
  return [
    view.phase === "countdown" ? `The countdown everyone sees goes on, and ends with ${previous}.` : shortCountdown(view),
    `If a Weekly Challenge is in check-in or running, ${previous} waits until it is over, unless you then press Install now.`
  ];
}

function rollbackPlan(view: AdminUpdate): UpdatePlan {
  const { version, pending } = view;
  const previous = view.previousVersion ?? "the release before";
  return {
    title: `Roll back to ${previous}?`,
    warning: null,
    body: [
      `${previous} is installed again in place of ${version}, as an emergency.${pending === null ? "" : ` ${pending.version}, which waits now, is not installed.`}`,
      ...beforeRollback(view, previous),
      WHAT_A_RESTART_ENDS,
      `Accounts, coins and results stay as they are. To get ${version} back, deploy it again.`
    ],
    confirm: "Roll back",
    danger: true
  };
}

const PLANS: Readonly<Record<UpdateAction, (view: AdminUpdate) => UpdatePlan>> = { force: forcePlan, cancel: cancelPlan, rollback: rollbackPlan };

export function planOf(action: UpdateAction, view: AdminUpdate): UpdatePlan {
  return PLANS[action](view);
}

// ---- release notes ----

const SECTIONS = [
  { key: "new", title: "New" },
  { key: "fixes", title: "Fixes" },
  { key: "changes", title: "Changes" }
] as const;

/** The sections that have something in them, in the order they are written. */
export function filledSections(sections: NoteSections): readonly { readonly title: string; readonly entries: readonly string[] }[] {
  return SECTIONS.map(({ key, title }) => ({ title, entries: sections[key] })).filter(({ entries }) => entries.length > 0);
}

/** The pieces of a note around its `**bold**`; the server lets only whole pairs through. */
export function boldParts(text: string): readonly { readonly text: string; readonly bold: boolean }[] {
  return text
    .split("**")
    .map((part, index) => ({ text: part, bold: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
