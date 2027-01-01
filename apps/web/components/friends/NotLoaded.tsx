import { Button } from "../ui/Button";

export interface NotLoadedProps {
  readonly said: string;
  readonly again: string;
  readonly onAgain: () => void;
}

/** What could not be loaded, and the way to ask for it once more. */
export function NotLoaded({ said, again, onAgain }: NotLoadedProps) {
  return (
    <>
      <p role="alert">{said}</p>
      <Button variant="secondary" onClick={onAgain}>{again}</Button>
    </>
  );
}
