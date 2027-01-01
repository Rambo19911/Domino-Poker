"use client";

import type { LettersFrom } from "@domino-poker/shared";
import { useId } from "react";

import type { LetterTexts } from "../../lib/letters/texts";
import { useLettersFrom } from "../../lib/letters/useLetters";
import type { LettersMessages } from "../../lib/locales/letters/types";
import type { FriendRowWays } from "../friends/FriendList";
import { HelpIcon } from "../RulesDialog";
import { IconButton } from "../ui/IconButton";

export interface WhoMayWriteProps {
  readonly token: string;
  /** What the server has. */
  readonly from: LettersFrom;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  readonly onRules: () => void;
}

const CHOICES = [["all", "everybody"], ["friends", "friends"], ["none", "nobody"]] as const satisfies readonly (readonly [LettersFrom, keyof LettersMessages])[];

/** Who may write to the player. That "everybody" is not the whole world is in the rules, which are beside it. */
export function WhoMayWrite({ token, from, t, ways: { words, playClick }, onRules }: WhoMayWriteProps) {
  const { chosen, problem, choose } = useLettersFrom(token, from);
  const id = useId();
  return (
    <div className="ltWho">
      <h3 id={id}>{t("whoMayWrite")}</h3>
      <IconButton label={words("rulesFirst")} title={words("rulesFirst")} onClick={onRules}>
        <HelpIcon />
      </IconButton>
      <div role="radiogroup" aria-labelledby={id}>
        {CHOICES.map(([value, word]) => (
          <label key={value}>
            <input
              type="radio"
              className="srOnly"
              name={id}
              checked={chosen === value}
              onChange={() => {
                playClick();
                choose(value);
              }}
            />
            {t(word)}
          </label>
        ))}
      </div>
      {problem === null ? null : <p role="alert">{t(problem)}</p>}
    </div>
  );
}
