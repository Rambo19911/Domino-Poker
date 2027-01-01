import type { PublicKey } from "@domino-poker/shared";
import { useEffect } from "react";

/** With whom the letters are that stand on this page now: one entry for each place where they do. */
const onScreen = new Set<{ readonly other: PublicKey }>();

export const isTalkOnScreen = (other: PublicKey): boolean => [...onScreen].some((place) => place.other === other);

/** The letters of the player and `other` are on the screen for as long as the component is: one that comes is seen there, and no notice tells it. */
export function useTalkOnScreen(other: PublicKey): void {
  useEffect(() => {
    const place = { other };
    onScreen.add(place);
    return () => void onScreen.delete(place);
  }, [other]);
}
