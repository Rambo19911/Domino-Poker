import {
  awayText,
  boldParts,
  buttonsOf,
  commandText,
  countdownText,
  filledSections,
  peopleText,
  phaseText,
  refusalText,
  resultText,
  serverTime,
  timeIn,
  timeLeft,
  type AdminUpdate,
  type Known,
  type NoteSections,
  type PhaseText,
  type Release,
  type Said,
  type UpdateAction
} from "@/lib/update";

/**
 * The update page's panels: what the page knows, drawn. They hold no state and
 * fetch nothing. `stopwatch` is the page's `performance.now()`; from it and the
 * server's last answer comes every time that runs here.
 */

const ACTIONS: readonly { readonly action: UpdateAction; readonly className: string }[] = [
  { action: "force", className: "" },
  { action: "cancel", className: "secondary" },
  { action: "rollback", className: "danger" }
];

const AWAY = "The server does not answer now.";

export function UpdateView({
  known,
  stopwatch,
  onAction
}: {
  readonly known: Known;
  readonly stopwatch: number;
  readonly onAction: (action: UpdateAction) => void;
}) {
  const { view, awaySince, refused } = known;
  if (refused !== null) {
    return <p className="alert danger">{refusalText(refused)}</p>;
  }
  const away = awaySince === null ? null : awayText(view, stopwatch - awaySince);
  if (view === null) {
    return away === null ? null : <PhaseBox text={away} />;
  }
  return (
    <>
      <StatePanel view={view} now={serverTime(view, known.at, stopwatch)} away={away} onAction={onAction} />
      <HistoryPanel history={view.history} timeZone={view.timeZone} />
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
  const command = commandText(view, now);
  const buttons = buttonsOf(view, now);
  return (
    <div className="panel">
      <PhaseBox text={away ?? phaseText(view, now)} left={left} />
      {command === null || away !== null ? null : <SaidBox said={command} />}
      <div className="updateActions">
        {ACTIONS.map(({ action, className }) => {
          const { label, blocked } = buttons[action];
          const reason = away === null ? blocked : AWAY;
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
      <Facts view={view} />
      {view.lastResult === null ? null : (
        <>
          <h3>Last work of the updater</h3>
          <SaidBox said={resultText(view.lastResult, view)} />
        </>
      )}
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

function SaidBox({ said }: { readonly said: Said }) {
  return (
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

function Facts({ view }: { readonly view: AdminUpdate }) {
  const { version, pending, activeHumans, timeZone } = view;
  return (
    <dl className="kv updateFacts">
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
    </dl>
  );
}

function HistoryPanel({ history, timeZone }: { readonly history: readonly Release[]; readonly timeZone: string }) {
  return (
    <div className="panel">
      <h2>Releases</h2>
      {history.length === 0 ? <p className="muted">No release is on record yet.</p> : null}
      {history.map((release, index) => (
        <details key={release.version} className="release" open={index === 0}>
          <summary>
            <span className="cupId">{release.version}</span>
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
