import { useState } from "react";

/** What is said, but while `isStill` what was said before: nothing on the screen moves then. What comes first is shown at once. */
export function useStill<Said>(said: Said | null, isStill: boolean): Said | null {
  const [shown, setShown] = useState(said);
  if (shown === said || (isStill && shown !== null)) return shown;
  setShown(said);
  return said;
}
