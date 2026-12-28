"use client";

import type { social } from "@domino-poker/shared";
import { useEffect, useId } from "react";

import { saidOf } from "../../lib/friends/deeds";
import { keyboardToField, useLeavesFocus } from "../../lib/friends/focus";
import type { FriendTexts } from "../../lib/friends/texts";
import { useDeed } from "../../lib/friends/useDeed";
import type { AppStrings } from "../../lib/i18n";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { PersonRow } from "./PersonRow";

export interface BlockedWindowProps {
  readonly blocked: readonly social.Person[];
  readonly token: string | null;
  readonly labels: AppStrings;
  readonly words: FriendTexts;
  readonly playClick: () => void;
  readonly onClose: () => void;
}

/** Whom the player has blocked, each with the way to take it back. It closes with the last of them. */
export function BlockedWindow({ blocked, token, labels, words, playClick, onClose }: BlockedWindowProps) {
  const isEmpty = blocked.length === 0;
  useEffect(() => {
    if (!isEmpty) return;
    keyboardToField();
    onClose();
  }, [isEmpty, onClose]);
  const close = (): void => {
    playClick();
    onClose();
  };
  return (
    <Dialog ariaLabelledBy="blocked-title" className="blockedDialog" onEscape={close}>
      <header className="friendsHead">
        <h2 id="blocked-title">{words("blocked")}</h2>
        <IconButton label={labels.close} onClick={close}>
          <CloseIcon />
        </IconButton>
      </header>
      <ul className="friendsRows">
        {blocked.map((person) => (
          <BlockedRow key={person.u} person={person} token={token} words={words} playClick={playClick} />
        ))}
      </ul>
    </Dialog>
  );
}

function BlockedRow({ person, token, words, playClick }: Pick<BlockedWindowProps, "token" | "words" | "playClick"> & { readonly person: social.Person }) {
  const { send, isBusy, problem } = useDeed(token, person);
  const id = useId();
  useLeavesFocus(id, toItsWindow);
  const unblock = (): void => {
    playClick();
    void send("unblock");
  };
  return (
    <PersonRow
      person={person}
      problem={problem && saidOf(problem, person.name, words)}
      actions={(nameId) => (
        <Button id={id} variant="secondary" aria-busy={isBusy || undefined} aria-labelledby={`${id} ${nameId}`} onClick={unblock}>
          {words("unblock")}
        </Button>
      )}
    />
  );
}

const toItsWindow = (button: HTMLElement): void => button.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
