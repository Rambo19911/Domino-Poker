/** A connection that hangs is none. What is asked here may be asked again: a task is paid once. */
const GIVE_UP_MS = 10_000;

export const inTime = (init: RequestInit): RequestInit => ({ ...init, signal: AbortSignal.timeout(GIVE_UP_MS) });
