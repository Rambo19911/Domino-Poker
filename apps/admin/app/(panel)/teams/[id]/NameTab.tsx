import { useState } from "react";

import { notDone, OPEN_AGAIN } from "@/lib/answer";
import { apiChangeTeam, type AdminTeam, type TeamChange } from "@/lib/api";
import { usePress } from "@/lib/usePress";

import { StatusLine } from "../../StatusLine";
import { reasonProblem } from "../../switches/switchText";
import { refusalText } from "../teamText";

/** What was typed; what is not there is as the team has it. */
interface Typed {
  readonly name?: string;
  readonly tag?: string;
  readonly isPlain: boolean;
  readonly reason: string;
}

const NOTHING: Typed = { isPlain: false, reason: "" };

/** Another name, tag or crest for a team that has one that may not stay. */
export function NameTab({ team, onChanged }: { readonly team: AdminTeam; readonly onChanged: () => Promise<void> }) {
  const [typed, setTyped] = useState(NOTHING);
  const { status, press, complain } = usePress();
  if (team.closedAt !== null) return <p className="muted">The team is closed: nothing can be changed any more.</p>;

  const type = (more: Partial<Typed>): void => setTyped({ ...typed, ...more });
  const save = async (): Promise<void> => {
    const change = changeOf(typed, team);
    if (typeof change === "string") return complain(change);
    await press(() => apiChangeTeam(team.id, change), {
      onDone: ({ isNew }) => {
        setTyped(NOTHING);
        return isNew ? "Changed. The whole team sees it now." : "The team was so already: nothing is changed.";
      },
      whyNot: notDone(OPEN_AGAIN, refusalText),
      reload: onChanged
    });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="muted">Everybody in the team, and whoever has asked to join, sees it at once. The audit log keeps the old and the new.</p>
      <div className="formGrid">
        <label>
          Name
          <input value={typed.name ?? team.name} onChange={({ target }) => type({ name: target.value })} />
        </label>
        <label>
          Tag
          <input value={typed.tag ?? team.tag} onChange={({ target }) => type({ tag: target.value })} />
        </label>
        <label>
          Crest
          <select value={typed.isPlain ? "plain" : "own"} onChange={({ target }) => type({ isPlain: target.value === "plain" })}>
            <option value="own">Leave as it is</option>
            <option value="plain">Replace with the plain one</option>
          </select>
        </label>
      </div>
      <label>
        Reason (for the audit log)
        <input value={typed.reason} onChange={({ target }) => type({ reason: target.value })} />
      </label>
      <button type="submit" disabled={status === "busy"}>
        Save changes
      </button>
      <StatusLine status={status} />
    </form>
  );
}

/** What to send, or why nothing can be sent yet. */
function changeOf({ name, tag, isPlain, reason }: Typed, team: AdminTeam): TeamChange | string {
  const change = {
    ...(name === undefined || name === team.name ? {} : { name }),
    ...(tag === undefined || tag === team.tag ? {} : { tag }),
    ...(isPlain ? { resetCrest: true as const } : {})
  };
  if (Object.keys(change).length === 0) return "Nothing is changed yet.";
  if (reason.trim() === "") return "A reason is needed.";
  return reasonProblem(reason) ?? { ...change, reason: reason.trim() };
}
