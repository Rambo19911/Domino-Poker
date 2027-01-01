"use client";

import type { FriendLists, social } from "@domino-poker/shared";

import { saidOf, type Deed } from "../../lib/friends/deeds";
import { isAmong } from "../../lib/friends/isAmong";
import { useDeed } from "../../lib/friends/useDeed";
import { useMetToday } from "../../lib/letters/useLetters";
import type { LetterTexts } from "../../lib/letters/texts";
import type { FriendRowWays } from "../friends/FriendList";
import { PersonRow } from "../friends/PersonRow";
import { WriteSign } from "../friends/WriteSign";
import { Sign } from "../friends/YesNo";

export interface MetTodayProps {
  readonly token: string;
  /** Null: nobody can say yet who is a friend already, and so nobody is offered. */
  readonly lists: FriendLists | null;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  readonly onWrite: (person: social.Person) => void;
}

/** The people of today's tables who are no friends yet: the card of somebody cannot be opened once the match is over. */
export function MetToday({ token, lists, t, ways, onWrite }: MetTodayProps) {
  const met = useMetToday(token);
  if (met === null || lists === null) return null;
  const people = met.filter((person) => !isAmong(lists.friends, person) && !isAmong(lists.blocked, person));
  if (people.length === 0) return null;
  return (
    <section className="ltMet" aria-label={t("metToday")}>
      <div className="friendsCount">
        <h3>{t("metToday")}</h3>
      </div>
      <ul>
        {people.map((person) => (
          <MetRow key={person.u} person={person} lists={lists} ways={ways} writeLabel={t("startWith", { name: person.name })} onWrite={() => onWrite(person)} />
        ))}
      </ul>
    </section>
  );
}

interface MetRowProps {
  readonly person: social.Person;
  readonly lists: FriendLists;
  readonly ways: FriendRowWays;
  readonly writeLabel: string;
  readonly onWrite: () => void;
}

/** What is between the two already is said, and a press on the sign goes on from there. */
function MetRow({ person, lists, ways: { words, token, playClick }, writeLabel, onWrite }: MetRowProps) {
  const { send, isBusy, problem } = useDeed(token, person);
  const press = (deed: Deed) => (): void => {
    playClick();
    void send(deed);
  };
  const [isAsked, asks] = [isAmong(lists.asked, person), isAmong(lists.asking, person)];
  return (
    <PersonRow
      person={person}
      line={isAsked ? words("notAnswered") : asks ? words("wantsToBe") : null}
      // That they were asked is said by the line.
      problem={problem === null || problem === "asked" ? null : saidOf(problem, person.name, words)}
      actions={(nameId) => (
        <>
          <WriteSign label={writeLabel} onPress={onWrite} />
          {isAsked ? null : asks ? (
            <Sign is="yes" label={words("accept")} nameId={nameId} isBusy={isBusy} onPress={press("accept")} />
          ) : (
            <Sign is="add" label={words("add")} nameId={nameId} isBusy={isBusy} onPress={press("ask")} />
          )}
        </>
      )}
    />
  );
}
