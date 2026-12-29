"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { TeamState } from "./model";
import type { Body, Deed, Outcome } from "./teamsApi";
import type { Team } from "./useTeam";

/** What everybody sees of a team. */
export type TeamFace = Pick<Body<"create">, "name" | "tag" | "crest">;

export interface Founding extends Steps {
  /** A team is put together, or was founded just now and is being shown: nothing else of Teams stands on the page. */
  readonly isOn: boolean;
  /** The team that was founded: as the server has it, and until that is known as it was chosen. `null`: there is none yet. */
  readonly founded: TeamFace | null;
  /** The press that founds it. */
  readonly press: Team["press"];
  /** The team that was founded since this page is open, and shown: its own page goes on from there. */
  readonly shown: string | null;
}

/** Always the same functions. */
interface Steps {
  readonly open: () => void;
  /** Without founding anything. */
  readonly leave: () => void;
  /** The team was shown: its page comes, as soon as the server has told of it. */
  readonly end: () => void;
}

/** So often the server is asked for a team it has founded and has not told of. */
const ASK_MS = 3_000;

type Stage = "closed" | "open" | "shown";
/** What was sent to be founded. `isDone`: the server has said that it is. */
interface Sent {
  readonly team: TeamFace;
  readonly isDone: boolean;
}

const hasTeam = ({ role }: TeamState): boolean => role === "leader" || role === "member";

/** The team that was founded here, as far as it is known; also when only the answer was lost: whoever pressed here and leads one now has founded it. */
function foundedBy(sent: Sent | null, state: TeamState): TeamFace | null {
  if (sent === null) return null;
  if (state.role === "leader") return state;
  return sent.isDone ? sent.team : null;
}

/** Asks for the team again and again while the server has founded it and not told of it. */
function useAsking(isAwaited: boolean, refresh: () => void): void {
  useEffect(() => {
    if (!isAwaited) return undefined;
    const timer = setInterval(refresh, ASK_MS);
    return () => clearInterval(timer);
  }, [isAwaited, refresh]);
}

/** The founding of a team, from the first press to the page of the team. */
export function useFounding(state: TeamState, { press, refresh }: Pick<Team, "press" | "refresh">): Founding {
  const [stage, setStage] = useState<Stage>("closed");
  const [sent, setSent] = useState<Sent | null>(null);
  const founded = foundedBy(sent, state);
  const isInTeam = hasTeam(state);
  const [shown, setShown] = useState<string | null>(null);

  // Into the team they founded once it was shown, or into another that has let them in meanwhile.
  if (stage !== "closed" && isInTeam && (stage === "shown" || founded === null)) {
    setStage("closed");
    setSent(null);
    if (founded !== null && "teamId" in state) setShown(state.teamId);
  }

  useAsking(founded !== null && !isInTeam, refresh);
  const steps = useMemo(
    () => ({
      open: () => {
        setStage("open");
        // The last one was founded, and shown or not: this is another.
        setSent(null);
      },
      leave: () => setStage("closed"),
      end: () => setStage("shown")
    }),
    []
  );
  const watched = useCallback(
    async <D extends Deed>(deed: D, body: Body<D>): Promise<Outcome<D>> => {
      const team = body as Body<"create">;
      setSent({ team, isDone: false });
      const outcome = await press(deed, body);
      if (outcome.ok) setSent({ team, isDone: true });
      return outcome;
    },
    [press]
  );
  return { isOn: stage !== "closed" && (state.role === "none" || founded !== null), founded, press: watched, shown, ...steps };
}
