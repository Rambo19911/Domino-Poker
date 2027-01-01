"use client";

import type { CSSProperties } from "react";

import type { FriendTexts } from "../../lib/friends/texts";
import type { LetterTexts } from "../../lib/letters/texts";
import { useSocial } from "../../lib/social/useSocial";
import { Tabs } from "../ui/Tabs";

export const FRIENDS_TABS = "friends";
export type FriendsTab = "friends" | "letters";

/** The number on a tab, as the style sheet writes it. */
const sign = (count: number): string | undefined => (count > 0 ? `"${count}"` : undefined);

/** The two parts of the window. What waits in the one that is not open stands on its tab as a number, and in the row's name for who hears the page. */
export function FriendsTabs({ selected, words, t, onSelect }: { readonly selected: FriendsTab; readonly words: FriendTexts; readonly t: LetterTexts; readonly onSelect: (tab: FriendsTab) => void }) {
  const asks = useSocial((now) => (selected === "friends" ? 0 : (now?.unread.friends ?? 0)));
  const letters = useSocial((now) => (selected === "letters" || now === null ? 0 : now.unread.letters + now.unread.requests));
  const said = [words("title"), ...(asks > 0 ? [words("somebodyAsks")] : []), ...(letters > 0 ? [t("tabNew", { count: letters })] : [])];
  return (
    <div className="friendsTabs" style={{ "--friends-wait": sign(asks), "--letters-wait": sign(letters) } as CSSProperties}>
      <Tabs
        base={FRIENDS_TABS}
        label={said.join(". ")}
        tabs={[
          { id: "friends", label: words("tabFriends") },
          { id: "letters", label: t("tab") }
        ]}
        selected={selected}
        onSelect={onSelect}
      />
    </div>
  );
}
