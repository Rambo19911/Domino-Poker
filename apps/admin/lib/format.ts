/** `2026-12-26 14:05:00`, UTC. */
export const utc = (ms: number): string => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

export const amount = (value: number): string => value.toLocaleString("en-US");

export const playerHref = (id: string): string => `/players/${encodeURIComponent(id)}`;
