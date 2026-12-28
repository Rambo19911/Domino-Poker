/** What pressing somebody's avatar or name does, and what a screen reader calls it. */
export interface PlayerOpener {
  /** `button`: the one that was pressed. */
  readonly onOpen: (button: HTMLElement) => void;
  readonly openLabel: string;
}

/**
 * The button on an avatar or a name: a clear one over all of it, so that nothing of
 * what is under it is drawn or placed another way. What it is in must be positioned.
 */
export function OpenPlayer({ onOpen, openLabel }: PlayerOpener) {
  return <button type="button" className="openPlayer" aria-label={openLabel} onClick={(event) => onOpen(event.currentTarget)} />;
}
