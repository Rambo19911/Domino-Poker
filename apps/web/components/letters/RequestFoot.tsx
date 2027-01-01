"use client";

import type { social } from "@domino-poker/shared";
import { useId } from "react";

import type { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
import type { LetterTexts } from "../../lib/letters/texts";
import { useOneAtATime } from "../../lib/letters/useOneAtATime";
import type { FriendRowWays } from "../friends/FriendList";
import { Sign } from "../friends/YesNo";

export interface RequestFootProps {
  readonly talk: TalkOfTwo;
  readonly person: social.Person;
  readonly t: LetterTexts;
  readonly ways: Pick<FriendRowWays, "playClick">;
}

/** In the place of the field: a stranger has written, and nothing can be written before the yes. */
export function RequestFoot({ talk, person: { name }, t, ways: { playClick } }: RequestFootProps) {
  const { send, isBusy, said: problem } = useOneAtATime((accept: boolean) => talk.answer(accept));
  const askId = useId();
  const press = (accept: boolean) => (): void => {
    playClick();
    void send(accept);
  };
  return (
    <>
      {problem === null ? null : (
        <p className="talkProblem" role="alert">
          {t(problem)}
        </p>
      )}
      <div className="ltFoot ltAnswer">
        <p id={askId}>{t("firstAccept", { name })}</p>
        <Sign is="no" label={t("decline")} nameId={askId} isBusy={isBusy} onPress={press(false)} />
        <Sign is="yes" label={t("accept")} nameId={askId} isBusy={isBusy} onPress={press(true)} />
      </div>
    </>
  );
}
