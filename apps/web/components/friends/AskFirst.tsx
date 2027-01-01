"use client";

import type { social } from "@domino-poker/shared";

import { saidOf, type Deed, type Outcome } from "../../lib/friends/deeds";
import { keyboardStays } from "../../lib/friends/focus";
import type { FriendTexts } from "../../lib/friends/texts";
import { useDeed } from "../../lib/friends/useDeed";
import type { AppStrings } from "../../lib/i18n";
import { useSwitches } from "../../lib/switches/useSwitches";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";

/** What is not done with one press, and what it comes to. */
const DONE = { remove: "removed", block: "blocked" } as const satisfies Partial<Record<Deed, Outcome>>;
export type AskedDeed = keyof typeof DONE;

export interface AskFirstProps {
  readonly deed: AskedDeed;
  readonly person: social.Person;
  readonly token: string | null;
  readonly labels: AppStrings;
  readonly words: FriendTexts;
  readonly playClick: () => void;
  readonly onDone?: (deed: AskedDeed) => void;
  readonly onClose: () => void;
}

/** Asks before a friend is removed or somebody is blocked, and says what a block does. */
export function AskFirst({ deed, person, token, labels, words, playClick, onDone, onClose }: AskFirstProps) {
  const { send, isBusy, problem } = useDeed(token, person);
  const { isSettled, isOn } = useSwitches();
  const { name } = person;
  const said = problem && saidOf(problem, name, words);
  const stay = (): void => {
    playClick();
    onClose();
  };
  const go = async (): Promise<void> => {
    playClick();
    const outcome = await send(deed);
    if (outcome === DONE[deed]) onDone?.(deed);
    else if (outcome !== "gone") return;
    keyboardStays();
    onClose();
  };
  return (
    <Dialog ariaLabelledBy="ask-first-title" className="alertDialog askFirst" onEscape={stay}>
      <h2 id="ask-first-title">{words(deed === "block" ? "blockAsk" : "removeAsk", { name })}</h2>
      {deed === "block" ? <p>{words(isSettled && isOn("letters") ? "blockMeans" : "blockMeansFirst")}</p> : null}
      {said === null ? null : <p className="personProblem" role="alert">{said}</p>}
      <div className="dialogActions">
        <Button variant="secondary" data-autofocus="" onClick={stay}>{labels.cancel}</Button>
        <Button variant="danger" aria-busy={isBusy || undefined} onClick={() => void go()}>{words(deed)}</Button>
      </div>
    </Dialog>
  );
}
