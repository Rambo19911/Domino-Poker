"use client";

import { useRef, useState, type FormEvent } from "react";

import { askByName, saidOf } from "../../lib/friends/deeds";
import type { FriendTexts } from "../../lib/friends/texts";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";

export interface AskFieldProps {
  readonly token: string | null;
  readonly words: FriendTexts;
  readonly playClick: () => void;
  /** Somebody new stands over the friends. */
  readonly onAsked: () => void;
}

/** Asks a player to be friends by their exact name, and says under it what came of that. */
export function AskField({ token, words, playClick, onAsked }: AskFieldProps) {
  const [name, setName] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const isOnWay = useRef(false);

  const ask = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const wanted = name.trim();
    if (wanted === "") return void event.currentTarget.querySelector("input")?.focus();
    if (isOnWay.current) return;
    isOnWay.current = true;
    playClick();
    setSaid(null);
    setIsAsking(true);
    const answer = await askByName(token, wanted);
    isOnWay.current = false;
    setIsAsking(false);
    setSaid(saidOf(answer.outcome, answer.name, words));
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
          setSaid(null);
        }}
      />
      <Button type="submit" variant="secondary" aria-busy={isAsking || undefined}>{words("ask")}</Button>
      <p role="status">{said}</p>
    </form>
  );
}
