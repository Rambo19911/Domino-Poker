/**
 * A switch the client is built with (`NEXT_PUBLIC_<NAME>_MODE=on`), the twin of
 * a server switch of the same name. The server's switches take only the word
 * "on", so the client's take only that word too: a build that was not told a
 * part is on has none of it.
 */
export function buildSwitch(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "on";
}
