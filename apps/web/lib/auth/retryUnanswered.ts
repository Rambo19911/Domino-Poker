import type { AuthResult } from "./authApi";

/** The waits between tries: together longer than a server's restart for an update. */
export const RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];

/** No answer of the game server's own: the network was lost, or the proxy found no server behind it. */
export function unanswered(status: number): boolean {
  return status === 0 || (status >= 502 && status <= 504);
}

/** Sends a request the server may safely get twice, again and again until it answers or the waits are over. */
export async function retryUnanswered<T>(send: () => Promise<AuthResult<T>>): Promise<AuthResult<T>> {
  let answer = await send();
  for (const delay of RETRY_DELAYS_MS) {
    if (answer.ok || !unanswered(answer.status)) return answer;
    await new Promise((resolve) => setTimeout(resolve, delay));
    answer = await send();
  }
  return answer;
}
