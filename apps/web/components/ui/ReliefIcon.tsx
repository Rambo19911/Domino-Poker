import type { CSSProperties, ReactNode } from "react";

/** The signs in the order they lie in the sheet (`/assets/icons/icons.webp`): a new one goes to the end of both. */
export const RELIEF_SIGNS = ["help", "sound", "sound_off", "exit", "login", "settings", "trophy", "calendar", "store", "slots", "news", "friends", "teams", "chat", "reactions"] as const;
type ReliefSign = (typeof RELIEF_SIGNS)[number];

/** A sign on a button or beside a title, in the two colours of the look it is seen in (`styles/relief-icon.css`). For 24 px and more: smaller, a flat line is read better. `children`: parts of it that move by themselves. */
export function ReliefIcon({ name, children }: { readonly name: ReliefSign; readonly children?: ReactNode }) {
  const place = { "--nth": RELIEF_SIGNS.indexOf(name), "--signs": RELIEF_SIGNS.length } as CSSProperties;
  return <span className="reliefIcon" data-icon={name} style={place} aria-hidden="true">{children}</span>;
}
