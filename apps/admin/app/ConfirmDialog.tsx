/** What a dialog says before an action that cannot simply be taken back. */
export interface DialogPlan {
  readonly title: string;
  /** What must not be overlooked, in a frame above the rest. */
  readonly warning?: string | null;
  readonly body: readonly string[];
  readonly confirm: string;
  /** The action asks for a note for the audit log. */
  readonly needsNote?: boolean;
  readonly danger: boolean;
}

export function ConfirmDialog({
  plan,
  note = "",
  onNote,
  busy,
  blocked = false,
  error,
  onConfirm,
  onClose
}: {
  readonly plan: DialogPlan;
  readonly note?: string;
  readonly onNote?: (note: string) => void;
  readonly busy: boolean;
  /** The action cannot be confirmed any more: that changed while the dialog was open, and `error` says why. */
  readonly blocked?: boolean;
  readonly error: string | null;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}) {
  const cannot = busy || blocked || (plan.needsNote === true && note.trim() === "");
  return (
    <div className="modalBack">
      <div className="panel modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{plan.title}</h2>
        {plan.warning ? <p className="alert danger">{plan.warning}</p> : null}
        {plan.body.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {plan.needsNote ? (
          <label>
            Why (kept in the audit log)
            <textarea value={note} maxLength={500} rows={3} onChange={(event) => onNote?.(event.target.value)} />
          </label>
        ) : null}
        {error === null ? null : <p className="error">{error}</p>}
        <div className="btnRow">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Back
          </button>
          <button type="button" className={plan.danger ? "danger" : ""} onClick={onConfirm} disabled={cannot}>
            {plan.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
