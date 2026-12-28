"use client";

import type { FriendLists } from "@domino-poker/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { askByName, saidOf } from "../../lib/friends/deeds";
import { isStillSo, type Asked } from "../../lib/friends/guestAsks";
import type { FriendTexts } from "../../lib/friends/texts";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";

export interface AskFieldProps {
  readonly token: string | null;
  readonly lists: FriendLists;
  readonly words: FriendTexts;
  readonly playClick: () => void;
  /** What came of an ask that was made on the way here; null: there was none. */
  readonly before: Asked | null;
  /** Somebody new stands over the friends. */
  readonly onAsked: () => void;
}

/** Asks a player to be friends by their exact name, and says under it what came of that, for as long as it is so. */
export function AskField({ token, lists, words, playClick, before, onAsked }: AskFieldProps) {
  const [name, setName] = useState("");
  const [asked, setAsked] = useState<Asked | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const isOnWay = useRef(false);
  useEffect(() => {
    if (before !== null) setAsked(before);
  }, [before]);

  const ask = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const wanted = name.trim();
    if (wanted === "") return void event.currentTarget.querySelector("input")?.focus();
    if (isOnWay.current) return;
    isOnWay.current = true;
    playClick();
    setAsked(null);
    setIsAsking(true);
    const answer = await askByName(token, wanted);
    isOnWay.current = false;
    setIsAsking(false);
    setAsked(answer);
    if (answer.outcome !== "asked" && answer.outcome !== "friends") return;
    setName((now) => (now.trim() === wanted ? "" : now));
    onAsked();
  };
  return (
    <form className="askField" onSubmit={(event) => void ask(event)}>
      <TextField
        aria-label={words("findLabel")}
        placeholder={words("findLabel")}
        value={name}
        // A name that was copied brings spaces along.
        maxLength={40}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="send"
        onChange={(event) => {
          setName(event.currentTarget.value);
          setAsked(null);
        }}
      />
      <Button type="submit" variant="secondary" aria-busy={isAsking || undefined}>{words("ask")}</Button>
      <p role="status">{wordsOf(asked, lists, words)}</p>
    </form>
  );
}

const wordsOf = (asked: Asked | null, lists: FriendLists, words: FriendTexts): string | null =>
  asked !== null && isStillSo(asked, lists) ? saidOf(asked.outcome, asked.name, words) : null;
