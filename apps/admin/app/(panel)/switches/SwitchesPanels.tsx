import type { GameSwitch, SwitchesView } from "@/lib/api";
import { utc } from "@/lib/format";

import { ConfirmDialog } from "../ConfirmDialog";
import { PageHead } from "../PageHead";
import { StackTable } from "../StackTable";
import type { SwitchesState, SwitchSession } from "./switchSession";
import { besideOf, loadText, nameOf, planOf, reasonProblem, summaryOf, usedSince, type Beside } from "./switchText";

/** The switches page: what it knows, drawn. Nothing here holds state or fetches. */

type Presses = Pick<SwitchSession, "open" | "write" | "close" | "confirm">;

export function SwitchesPanels({ state, presses }: { readonly state: SwitchesState; readonly presses: Presses }) {
  const { view, trouble } = state;
  return (
    <>
      <PageHead title="Switches">Parts of the game that can be switched off while it runs. Refreshes every 5 s.</PageHead>
      {trouble === null ? null : <p className="alert danger">{trouble}</p>}
      {view === null ? trouble === null ? <p className="muted">Loading…</p> : null : <Known view={view} isNow={trouble === null} onAsk={presses.open} />}
      <SwitchDialog state={state} presses={presses} />
    </>
  );
}

/** `isNow`: the server answers. While it does not, nothing can be switched by what it said last. */
function Known({ view, isNow, onAsk }: { readonly view: SwitchesView; readonly isNow: boolean; readonly onAsk: (part: GameSwitch) => void }) {
  const { switches, load } = view;
  const isAllOn = switches.every(({ on }) => on);
  return (
    <>
      <p className={isAllOn ? "alert" : "alert danger"} role="status">
        <strong>{summaryOf(switches, isNow)}</strong>
      </p>
      <div className="panel">
        <dl className="counters">
          <div className={load !== null && load >= 1 ? "counter hot" : "counter"}>
            <dt>Processor load, last minute</dt>
            <dd>{loadText(load)}</dd>
          </div>
        </dl>
        <StackTable
          columns={[
            { label: "Part", cell: (part) => <Part name={nameOf(part)} beside={besideOf(part, view)} /> },
            { label: "State", cell: ({ on }) => <State on={on} /> },
            { label: "When off, players see", cell: ({ whenOff }) => whenOff },
            { label: "Last change (UTC)", cell: ({ lastChange }) => <LastChange change={lastChange} /> },
            { label: "Switch", cell: (part) => <SwitchButton part={part} canSwitch={isNow} onAsk={onAsk} /> }
          ]}
          rows={switches}
          keyOf={({ key }) => key}
          rowClass={({ on }) => (on ? undefined : "rowDanger")}
        />
      </div>
    </>
  );
}

function Part({ name, beside }: { readonly name: string; readonly beside: Beside | null }) {
  return (
    <div>
      <strong>{name}</strong>
      {beside === null ? null : <div className={beside.isHot ? "muted hot" : "muted"}>{beside.text}</div>}
    </div>
  );
}

/** In a box of its own, or on a phone the badge is as wide as the page. */
function State({ on }: Pick<GameSwitch, "on">) {
  return (
    <div>
      <span className={`badge state-${on ? "running" : "halted"}`}>{on ? "On" : "Off"}</span>
    </div>
  );
}

function LastChange({ change }: { readonly change: GameSwitch["lastChange"] }) {
  if (change === null) return "never";
  return (
    <div className="breaks">
      <span className="nowrap">{utc(change.changedAt)}</span> by {change.changedBy}
      <div>{change.reason}</div>
    </div>
  );
}

function SwitchButton({ part, canSwitch, onAsk }: { readonly part: GameSwitch; readonly canSwitch: boolean; readonly onAsk: (part: GameSwitch) => void }) {
  const label = part.on ? "Switch off" : "Switch on";
  return (
    <button type="button" className="secondary nowrap" aria-label={`${label} ${nameOf(part)}`} disabled={!canSwitch} onClick={() => onAsk(part)}>
      {label}
    </button>
  );
}

/** Its text follows the server's answers while it is open. */
function SwitchDialog({ state: { view, asked, note, busy, error }, presses }: { readonly state: SwitchesState; readonly presses: Presses }) {
  if (asked === null || view === null) return null;
  const cannot = usedSince(asked, view) ?? reasonProblem(note);
  return (
    <ConfirmDialog
      plan={planOf(asked)}
      note={note}
      onNote={presses.write}
      busy={busy}
      blocked={cannot !== null}
      error={cannot ?? error}
      onConfirm={() => void presses.confirm()}
      onClose={presses.close}
    />
  );
}
