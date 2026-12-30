import type { ReactNode } from "react";

/**
 * Somebody is here now: the game's one green dot, in the place of the word. Beside it stands what a dot cannot say: how many
 * they are, or which game they play. `said`: all of it in words, for who hears the page or points at it.
 */
export function OnlineSign({ said, children }: { readonly said: string; readonly children?: ReactNode }) {
  return (
    <span className="onlineSign" role="img" aria-label={said} title={said}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}
