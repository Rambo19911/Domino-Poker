import { social } from "@domino-poker/shared";
import { useEffect, useState, type ReactNode } from "react";

import { readSessionStorage, writeSessionStorage } from "../safeStorage";

/**
 * Where a guest was going when signing in came first: the lobby goes on there once there is an account.
 *
 * It is kept for this tab alone, so that a page loaded anew on the way (a password manager on a phone) still knows
 * it. What is kept is the name of a place and never an address, so nothing written there leads out of the game.
 */

/**
 * Every place, and what it needs beside its name, such as the code of a link. A new place is added here: the compiler
 * then asks for how it is read back, and the lobby for the way to it.
 */
interface Places {
  readonly store: object;
  /** `ask`: whom they wanted as a friend. */
  readonly friends: { readonly ask?: social.Person | undefined };
  /** The code of a leader's link is in the page's address, and stays there meanwhile. */
  readonly teams: object;
}
type Place = keyof Places;
export type AfterAuth<P extends Place = Place> = { readonly [To in P]: { readonly to: To } & Places[To] }[P];
/** How the lobby opens each place. */
type Ways = { readonly [To in Place]: (place: AfterAuth<To>) => void };

/** What the browser had, before anything of it is believed. */
type Kept = Readonly<Record<string, unknown>>;
/** Each place out of what was kept, with only what was checked. */
const READ_BACK: { readonly [To in Place]: (kept: Kept) => AfterAuth<To> } = {
  store: () => ({ to: "store" }),
  friends: ({ ask }) => ({ to: "friends", ask: social.personSchema.safeParse(ask).data }),
  teams: () => ({ to: "teams" })
};

export const AFTER_AUTH_KEY = "domino-poker-after-auth";
/** Long enough for a form, a password manager or an e-mail with a new password; whoever sits here later starts anew. */
const KEPT_MS = 30 * 60_000;

export function rememberAfterAuth(place: AfterAuth): void {
  writeSessionStorage(AFTER_AUTH_KEY, JSON.stringify({ ...place, at: Date.now() }));
}

export function forgetAfterAuth(): void {
  writeSessionStorage(AFTER_AUTH_KEY, "");
}

/** The place to go on to, once: it is forgotten with that. */
export function takeAfterAuth(): AfterAuth | null {
  const kept = parsed(readSessionStorage(AFTER_AUTH_KEY));
  forgetAfterAuth();
  return isPlace(kept.to) && isFresh(kept.at) ? READ_BACK[kept.to](kept) : null;
}

function parsed(text: string | null): Kept {
  try {
    return Object(JSON.parse(text ?? "")) as Kept;
  } catch {
    return {};
  }
}

const isPlace = (to: unknown): to is Place => typeof to === "string" && Object.hasOwn(READ_BACK, to);

function isFresh(at: unknown): boolean {
  const age = Date.now() - Number(at);
  return age >= 0 && age < KEPT_MS;
}

function goTo<P extends Place>(ways: Ways, place: AfterAuth<P>): void {
  const way: (place: AfterAuth<P>) => void = ways[place.to];
  way(place);
}

/** Signing in on the way to somewhere, as the lobby needs it. */
export interface SignInFirst {
  /** Opens the window to sign in on the way to a place; null: to none. A `reason` says why there has to be an account: it opens on Register then; null: the button has said it. */
  readonly ask: (place: AfterAuth | null, reason?: ReactNode) => void;
  /** What the window is given, on the way to somewhere or not. */
  readonly forWindow: { readonly initialTab: "login" | "register"; readonly reason: ReactNode; readonly onSignedIn: () => void };
  /** The window was closed, signed in or not. */
  readonly closed: () => void;
}

export function useSignInFirst({ isAuthed, isOpen, open, ways }: {
  readonly isAuthed: boolean;
  /** The window to sign in is on the page. */
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly ways: Ways;
}): SignInFirst {
  const [reason, setReason] = useState<ReactNode>();
  // The page came with an account: whoever was on the way before it was loaded is not signing in any more.
  useEffect(() => {
    if (isAuthed && !isOpen) forgetAfterAuth();
  }, [isAuthed, isOpen]);
  return {
    ask: (place, why) => {
      if (place === null) forgetAfterAuth();
      else rememberAfterAuth(place);
      setReason(why);
      open();
    },
    forWindow: {
      initialTab: reason === undefined ? "login" : "register",
      reason,
      onSignedIn: () => {
        const place = takeAfterAuth();
        if (place !== null) goTo(ways, place);
      }
    },
    closed: () => {
      forgetAfterAuth();
      setReason(undefined);
    }
  };
}
