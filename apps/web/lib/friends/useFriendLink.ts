"use client";

import { INVITE_COINS, type ClaimedFriend, type PublicKey, type social } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { avatarUrl } from "../auth/avatarUrl";
import { ONCE_MORE_MS } from "../auth/retryUnanswered";
import type { UseAuthUser } from "../auth/useAuthUser";
import { watchBrowserConnectivity } from "../mp/browserConnectivity";
import { claimLink, doDeed, ownerOf, type Outcome } from "./deeds";
import { dueClaim, forgetClaim, forgetLink, giveLinkTo, hasFinishedAGame, keptLink, noteAsked, type KeptLink } from "./inviter";
import { useAreCoinsPromised } from "./useAreCoinsPromised";
import { fetchLists, noteDeed } from "./useFriendLists";

/** The one whose link somebody came by, and the coins that wait for a new account as a gift; null: nothing may be promised. */
export interface Inviter {
  readonly person: social.Person;
  readonly coins: number | null;
}

/** What a window has to tell or to ask of a friend's link. */
export type LinkWord =
  /** The player has an account already: shall this person be asked to be a friend? */
  | { readonly is: "ask"; readonly person: social.Person }
  /** The two are friends now. */
  | ({ readonly is: "met" } & Inviter)
  | { readonly is: "own" }
  /** The link is nobody's any more. */
  | { readonly is: "gone" };

export interface FriendLink {
  /** Whose link a guest came by. Null for everybody else, and until it is known. */
  readonly guestOf: Inviter | null;
  /** Whether it is time to ask a guest to create an account: once, after a game. */
  readonly shouldAsk: () => boolean;
  readonly noteAsked: () => void;
  readonly word: LinkWord | null;
  /** The player's own picture. */
  readonly ownAvatar: string | null;
  /** Yes to the question. What it came to; null: `word` tells it. */
  readonly sayYes: () => Promise<Outcome | null>;
  /** The window with the word is closed. */
  readonly done: () => void;
  /** The server is hearing by whose link the account came: the gift for it is not there yet. */
  readonly isClaiming: boolean;
}

/** Nobody came by a friend's link. */
export const NO_LINK: FriendLink = {
  guestOf: null,
  shouldAsk: () => false,
  noteAsked: () => undefined,
  word: null,
  ownAvatar: null,
  sayYes: () => Promise.resolve(null),
  done: () => undefined,
  isClaiming: false
};

type Auth = Pick<UseAuthUser, "status" | "user" | "token">;
interface Account {
  readonly key: PublicKey;
  readonly token: string;
  readonly avatar: string | null;
}

/** Two who are friends now. `hasGift`: the server has laid one ready for it. */
interface Met {
  readonly is: "met";
  readonly person: social.Person;
  readonly hasGift: boolean;
}
type Told = Met | { readonly is: "own" | "gone" };

interface FriendLinkOptions {
  readonly auth: Auth;
  readonly register: UseAuthUser["register"];
  /** The page was opened by a friend's own link: whoever does that reads it when the link leads to nobody. */
  readonly isPersonal: boolean;
  /** The player is being led to a table: nothing is asked meanwhile. */
  readonly isOnTheWay: boolean;
}

/**
 * What the link of a friend comes to, wherever in the game the player is. A guest is told whom they came to, and is that
 * friend's friend with the account they create here: `register` sees to it. Somebody who has an account is asked, and
 * nothing happens before their yes. To be called after `useInviteLink`, which keeps the code it finds in the address.
 */
export function useFriendLink({ auth, register, isPersonal, isOnTheWay }: FriendLinkOptions): FriendLink & Pick<UseAuthUser, "register"> {
  const account = useAccount(auth);
  const { link, usedUp, noteAsked, giveTo } = useKeptLink();
  const { told, tell, forgetTold } = useTold(account);
  const standing = useStanding(link, auth.status, account);
  const { isClaiming, claimNow } = useDueClaim(account, tell);
  const coins = usePromisedCoins();
  useSpent(standing?.is, usedUp, isPersonal ? tell : null);
  return {
    guestOf: guestIn(standing, coins),
    shouldAsk: () => !isOnTheWay && isTimeToAsk(standing),
    noteAsked,
    word: isOnTheWay ? null : wordOf(told, coins, standing),
    ownAvatar: account?.avatar ?? null,
    sayYes: () => yesTo(standing, tell),
    done: () => {
      forgetTold();
      usedUp();
    },
    isClaiming,
    register: useRegister(register, giveTo, claimNow)
  };
}

/** `register` that gives the kept link to the new account. */
function useRegister(register: UseAuthUser["register"], giveTo: (who: PublicKey) => void, claimNow: () => void): UseAuthUser["register"] {
  return useCallback(
    async (input) => {
      const result = await register(input);
      if (result.ok) {
        // From here on the claim is due, also when the page is closed now.
        giveTo(result.data.user.publicKey);
        claimNow();
      }
      return result;
    },
    [register, giveTo, claimNow]
  );
}

/** What a window has to tell, for as long as the same account, or nobody, is at the page. */
function useTold(account: Account | null) {
  const me = account?.key ?? null;
  const [known, setKnown] = useState<{ readonly to: PublicKey | null; readonly what: Told } | null>(null);
  return {
    told: known !== null && known.to === me ? known.what : null,
    tell: useCallback((what: Told) => setKnown({ to: me, what }), [me]),
    forgetTold: () => setKnown(null)
  };
}

/** A link that can make no new friend is of no more use. `tell`: to whoever has just opened it; null: they came for something else. */
function useSpent(standing: Standing["is"] | undefined, usedUp: () => void, tell: ((what: Told) => void) | null): void {
  useEffect(() => {
    if (standing !== "gone" && standing !== "own" && standing !== "friends") return;
    usedUp();
    if (standing !== "friends") tell?.({ is: standing });
  }, [standing, usedUp, tell]);
}

const guestIn = (standing: Standing | null, coins: number | null): Inviter | null => (standing?.is === "guest" ? { person: standing.person, coins } : null);
const isTimeToAsk = (standing: Standing | null): boolean => standing?.is === "guest" && !standing.hasAsked && hasFinishedAGame();

/** What the player reads next. */
function wordOf(told: Told | null, coins: number | null, standing: Standing | null): LinkWord | null {
  if (told === null) return standing?.is === "strangers" ? { is: "ask", person: standing.person } : null;
  return told.is === "met" ? { is: "met", person: told.person, coins: told.hasGift ? coins : null } : told;
}

/** Null: a guest, or it is not known yet who plays. */
function useAccount({ status, user, token }: Auth): Account | null {
  return useMemo(() => (status !== "authenticated" || user === null || token === null ? null : { key: user.publicKey, token, avatar: avatarUrl(user.avatar, user.publicKey, user.avatarVersion) }), [status, user, token]);
}

/** The link the browser keeps (`inviter.ts`), as the page shows it. */
function useKeptLink() {
  const [link, setLink] = useState<KeptLink | null>(null);
  useEffect(() => setLink(keptLink()), []);
  return {
    link,
    ...useMemo(() => {
      const after =
        <Args extends readonly unknown[]>(change: (...args: Args) => void) =>
        (...args: Args): void => {
          change(...args);
          setLink(keptLink());
        };
      return { usedUp: after(forgetLink), noteAsked: after(noteAsked), giveTo: after(giveLinkTo) };
    }, [])
  };
}

/** The coins a new account gets for coming by a link. Null while they are switched off, and until that is known. */
const usePromisedCoins = (): number | null => (useAreCoinsPromised() ? INVITE_COINS.joined : null);

/** Somebody with an account who came by the link of a person they are not friends with. */
interface Strangers {
  readonly is: "strangers";
  readonly person: social.Person;
  readonly token: string;
  readonly code: string;
}
/** What the player and the owner of the link are to each other. `gone`: it has no owner. */
type Standing = { readonly is: "guest"; readonly person: social.Person; readonly hasAsked: boolean } | Strangers | { readonly is: "friends" | "own" | "gone" };

/** Null: there is no link, or it is not known yet. */
function useStanding(link: KeptLink | null, status: Auth["status"], account: Account | null): Standing | null {
  const owner = useAnswer(link && { id: link.code }, ({ id }) => ownerOf(id));
  const areFriends = useAnswer(owner && account && { id: `${account.key} ${owner.u}`, token: account.token, u: owner.u }, isFriend);
  return link === null || owner === undefined ? null : standingOf(link, owner, status, account, areFriends);
}

function standingOf(link: KeptLink, owner: social.Person | null, status: Auth["status"], account: Account | null, areFriends: boolean | undefined): Standing | null {
  // What is told before it is known who plays is told to nobody.
  if (status === "loading") return null;
  if (owner === null) return { is: "gone" };
  if (account === null) return status === "anonymous" ? { is: "guest", person: owner, hasAsked: link.hasAsked } : null;
  if (owner.u === account.key) return { is: "own" };
  if (areFriends === undefined) return null;
  return areFriends ? { is: "friends" } : { is: "strangers", person: owner, token: account.token, code: link.code };
}

/** Without an answer the player is asked: the server knows better, and says so to a yes. */
const isFriend = async ({ token, u }: { readonly token: string; readonly u: PublicKey }): Promise<boolean> => (await fetchLists(token))?.friends.some((friend) => friend.u === u) ?? false;

/** The answer to a question, asked once for each `id`. Undefined: there is none (yet), or nothing is asked. */
function useAnswer<Question extends { readonly id: string }, Answer>(question: Question | null | undefined, ask: (question: Question) => Promise<Answer | undefined>): Answer | undefined {
  const [known, setKnown] = useState<{ readonly id: string; readonly answer: Answer } | null>(null);
  const latest = useRef<() => Promise<Answer | undefined>>(() => Promise.resolve(undefined));
  if (question) latest.current = () => ask(question);
  const id = question?.id;
  useEffect(() => {
    if (id === undefined) return undefined;
    let isOver = false;
    void latest.current().then((answer) => {
      if (!isOver && answer !== undefined) setKnown({ id, answer });
    });
    return () => {
      isOver = true;
    };
  }, [id]);
  return known?.id === id ? known?.answer : undefined;
}

/**
 * Says by whose link the account came that was made in this browser, until the server has answered: at once, on the next
 * page, and whenever the connection may be back.
 */
function useDueClaim(account: Account | null, tell: (met: Met) => void): { readonly isClaiming: boolean; readonly claimNow: () => void } {
  const [isClaiming, setIsClaiming] = useState(false);
  const [times, setTimes] = useState(0);
  const claimNow = useCallback(() => setTimes((before) => before + 1), []);
  // Not the account itself: its name and picture come anew while the claim is on its way.
  const [me, token] = [account?.key, account?.token];
  useEffect(() => (isClaiming ? undefined : watchBrowserConnectivity({ onOnline: claimNow, onVisible: claimNow })), [isClaiming, claimNow]);
  useEffect(() => {
    if (me === undefined || token === undefined) return undefined;
    const code = dueClaim(me);
    if (code === null) return undefined;
    let isOver = false;
    setIsClaiming(true);
    void settleClaim({ me, token, code }).then((met) => {
      if (isOver) return;
      setIsClaiming(false);
      if (met !== null) tell(met);
    });
    return () => {
      isOver = true;
      setIsClaiming(false);
    };
  }, [me, token, times, tell]);
  return { isClaiming, claimNow };
}

/** Null: there is no answer and the claim stays due, or the two are not friends by it. Why not is nothing to tell. */
async function settleClaim({ me, token, code }: { readonly me: PublicKey; readonly token: string; readonly code: string }): Promise<Met | null> {
  const claimed = await claimLink(token, code);
  if (claimed === null) return null;
  forgetClaim(me);
  if (claimed === "already") return metBefore(token, code);
  return typeof claimed === "string" ? null : metBy(token, claimed);
}

/** The server had heard the claim, and its answer was lost. The gift may be opened by now. */
async function metBefore(token: string, code: string): Promise<Met | null> {
  const [person, lists] = await Promise.all([ownerOf(code), fetchLists(token)]);
  return person && lists?.friends.some(({ u }) => u === person.u) ? { is: "met", person, hasGift: false } : null;
}

function metBy(token: string, { player, friends }: ClaimedFriend): Met | null {
  if (!friends) return null;
  noteDeed(token, player, "friends");
  return { is: "met", person: player, hasGift: true };
}

async function yesTo(standing: Standing | null, onMet: (met: Met) => void): Promise<Outcome | null> {
  if (standing?.is !== "strangers") return null;
  const outcome = await befriend(standing);
  if (typeof outcome === "string") return outcome;
  onMet(outcome);
  return null;
}

/** An account that was made a moment ago may still say by whose link it came, and is a friend at once. Any other asks, and waits for the answer. */
async function befriend({ token, code, person }: Strangers): Promise<Met | Outcome> {
  const claimed = await claimLink(token, code, ONCE_MORE_MS);
  const met = claimed !== null && typeof claimed === "object" ? metBy(token, claimed) : null;
  if (met !== null) return met;
  const outcome = await doDeed(token, "ask", person);
  return outcome === "friends" ? { is: "met", person, hasGift: false } : outcome;
}
