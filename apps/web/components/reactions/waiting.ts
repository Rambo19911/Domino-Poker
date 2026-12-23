import type { CountdownParts } from "../../lib/text/format";

/** Never none: the last second is shown until the wait is over. */
export const secondsOf = ({ minutes, seconds }: CountdownParts): number => Math.max(1, minutes * 60 + seconds);
