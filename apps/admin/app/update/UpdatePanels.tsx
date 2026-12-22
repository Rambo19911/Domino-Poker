import Link from "next/link";

import {
  awayText,
  boldParts,
  buttonsOf,
  commandText,
  countdownText,
  filledSections,
  peopleText,
  phaseText,
  planOf,
  refusalText,
  resultText,
  serverTime,
  timeIn,
  timeLeft,
  type AdminUpdate,
  type Known,
  type NoteSections,
  type PhaseText,
  type Said,
  type UpdateAction
} from "@/lib/update";
import type { SessionState } from "@/lib/updateSession";

import { ConfirmDialog } from "../ConfirmDialog";

/**
 * The update page: what it knows, drawn. Nothing here holds state or fetches. `stopwatch` is the page's `performance.now()`; from it and the
 * server's last answer comes every time that runs here.
 */

const ACTIONS: readonly { readonly action: UpdateAction; readonly className: string }[] = [
  { action: "force", className: "" },
  { action: "cancel", className: "secondary" },
  { action: "rollback", className: "secondary" }
];

const AWAY = "The server does not answer now.";

interface UpdateViewProps {
  readonly state: SessionState;
  readonly stopwatch: number;
  readonly onOpen: (action: UpdateAction) => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}

export function UpdateView(props: UpdateViewProps) {
  const { view } = props.state.known;
  return (
    <div className="shell">
      <div className="row">
        <div>
          <h1>Updates</h1>
          <p className="muted">The release that waits, and what players see of it.{view === null ? "" : ` Times are ${view.timeZone}.`}</p>
        </div>
        <nav className="navlinks">
          <Link href="/players">Players</Link>
          <Link href="/bans">Bans</Link>
          <Link href="/moderation">Moderation</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/cup">Challenge</Link>
          <Link href="/dashboard">Audit</Link>
        </nav>
      </div>
      <KnownPanels known={props.state.known} stopwatch={props.stopwatch} onAction={props.onOpen} />
      <ActionDialog {...props} />
    </div>
  );
}

/** The dialog of the button that was pressed. Its text follows the server's answers while it is open. */
function ActionDialog({ state: { known, asked, busy, error }, stopwatch, onClose, onConfirm }: UpdateViewProps) {
  const { view, at } = known;
  if (asked === null || view === null) {
    return null;
  }
  const { blocked } = buttonsOf(view, serverTime(view, at, stopwatch))[asked];
  return <ConfirmDialog plan={planOf(asked, view)} busy={busy} blocked={blocked !== null} error={error ?? blocked} onConfirm={onConfirm} onClose={onClose} />;
}

function KnownPanels({ known, stopwatch, onAction }: { readonly known: Known; readonly stopwatch: number; readonly onAction: (action: UpdateAction) => void }) {
  const { view, awaySince, refused } = known;
  if (refused !== null) {
    return <p className="alert danger">{refusalText(refused)}</p>;
  }
  const away = awaySince === null ? null : awayText(view, stopwatch - awaySince);
  if (view === null) {
    return away === null ? <p className="muted">Loading…</p> : <PhaseBox text={away} />;
  }
  return (
    <>
      <StatePanel view={view} now={serverTime(view, known.at, stopwatch)} away={away} onAction={onAction} />
      <HistoryPanel view={view} />
    </>
  );
}

function StatePanel({
  view,
  now,
  away,
  onAction
}: {
  readonly view: AdminUpdate;
  readonly now: number;
  /** Set while the server does not answer: then what it said last is not told as if it were so now. */
  readonly away: PhaseText | null;
  readonly onAction: (action: UpdateAction) => void;
}) {
  const left = away === null ? timeLeft(view, now) : null;
  const result = view.lastResult === null ? null : resultText(view.lastResult, view);
  const failed = result?.alarm === true;
  return (
    <div className="panel">
      <PhaseBox text={away ?? phaseText(view, now)} left={left} />
      <SaidBox said={away === null ? commandText(view, now) : null} />
      <SaidBox said={failed ? result : null} />
      <Actions view={view} now={now} away={away !== null} onAction={onAction} />
      <Facts view={view} result={failed ? null : result} />
    </div>
  );
}

function Actions({
  view,
  now,
  away,
  onAction
}: {
  readonly view: AdminUpdate;
  readonly now: number;
  readonly away: boolean;
  readonly onAction: (action: UpdateAction) => void;
}) {
  const buttons = buttonsOf(view, now);
  return (
    <div className="updateActions">
      {ACTIONS.map(({ action, className }) => {
        const { label, blocked } = buttons[action];
        const reason = away ? AWAY : blocked;
        return (
          <div key={action}>
            <button type="button" className={className} disabled={reason !== null} aria-describedby={`why-${action}`} onClick={() => onAction(action)}>
              {label}
            </button>
            <span id={`why-${action}`} className="muted small">
              {reason}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const TONES: Readonly<Record<PhaseText["tone"], string>> = { calm: "alert", busy: "alert warn", alarm: "alert danger" };

function PhaseBox({ text, left = null }: { readonly text: PhaseText; readonly left?: number | null }) {
  return (
    <div className={`${TONES[text.tone]} phaseBox`}>
      <div>
        <div role="status">
          <h2>{text.title}</h2>
        </div>
        <p>{text.meaning}</p>
        <p>
          <strong>Next:</strong> {text.next}
        </p>
      </div>
      {left === null ? null : (
        <div className="phaseClock" role="timer" aria-label="Time left">
          {countdownText(left)}
        </div>
      )}
    </div>
  );
}

function SaidBox({ said }: { readonly said: Said | null }) {
  return said === null ? null : (
    <div className={said.alarm ? "alert danger" : "alert"}>
      {said.text}
      {said.reason === null ? null : (
        <div>
          <code>{said.reason}</code>
        </div>
      )}
    </div>
  );
}

function Facts({ view, result }: { readonly view: AdminUpdate; readonly result: Said | null }) {
  const { version, pending, activeHumans, timeZone } = view;
  return (
    <dl className="kv">
      <dt>Running</dt>
      <dd>
        <strong>{version}</strong>
      </dd>
      <dt>Players</dt>
      <dd>{peopleText(activeHumans)}</dd>
      <dt>Waiting</dt>
      {pending === null ? (
        <dd className="muted">nothing</dd>
      ) : (
        <>
          <dd>
            <strong>{pending.version}</strong> {pending.emergency ? <span className="badge state-halted">Emergency</span> : null}
          </dd>
          <dt>Built</dt>
          <dd>{timeIn(timeZone, pending.builtAt)}</dd>
          <dt>Waiting since</dt>
          <dd>{timeIn(timeZone, pending.firstPendingAt)}</dd>
        </>
      )}
      {result === null ? null : (
        <>
          <dt>Last result</dt>
          <dd>
            {result.text} {result.reason}
          </dd>
        </>
      )}
    </dl>
  );
}

function HistoryPanel({ view: { history, timeZone, version } }: { readonly view: AdminUpdate }) {
  return (
    <div className="panel">
      <h2>Releases</h2>
      {history.length === 0 ? <p className="muted">No release is on record yet.</p> : null}
      {history.map((release, index) => (
        <details key={release.version} className="release" open={index === 0}>
          <summary>
            <span className="cupId">{release.version}</span>
            {/* After a rollback the newest is not the one that runs. */}
            {release.version === version ? <span className="badge state-running">Running</span> : null}
            <span className="muted small">
              {timeIn(timeZone, release.appliedAt)}
              {release.appliedWith === null ? "" : ` · came with ${release.appliedWith}`}
            </span>
          </summary>
          <div className="releaseNotes">
            <Notes title="For players" sections={release.players} />
            <Notes title="Internal" sections={release.internal} />
          </div>
        </details>
      ))}
    </div>
  );
}

function Notes({ title, sections }: { readonly title: string; readonly sections: NoteSections }) {
  const filled = filledSections(sections);
  return (
    <div>
      <h3>{title}</h3>
      {filled.length === 0 ? <p className="muted small">No notes.</p> : null}
      {filled.map((section) => (
        <div key={section.title}>
          <h4>{section.title}</h4>
          <ul>
            {section.entries.map((entry) => (
              <li key={entry}>
                <NoteText text={entry} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function NoteText({ text }: { readonly text: string }) {
  return boldParts(text).map((part, index) => (part.bold ? <strong key={index}>{part.text}</strong> : part.text));
}
