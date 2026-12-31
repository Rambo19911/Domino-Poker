import { readLocalStorage, writeLocalStorage } from "../safeStorage";

/** Where the browser keeps the token of who is signed in; the empty text once they have signed out. */
export const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";

/** The token of who is signed in in this browser. All its tabs share it, so another tab may have changed it since this one read it. */
export function storedToken(): string | null {
  const stored = readLocalStorage(AUTH_TOKEN_STORAGE_KEY);
  return stored === null || stored.trim() === "" ? null : stored;
}

export function storeToken(token: string): void {
  writeLocalStorage(AUTH_TOKEN_STORAGE_KEY, token);
}

/** Its session is over. Whoever has signed in since in another tab stays signed in. */
export function forgetToken(token: string): void {
  if (storedToken() === token) writeLocalStorage(AUTH_TOKEN_STORAGE_KEY, "");
}
