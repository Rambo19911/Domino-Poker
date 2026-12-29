/** `2026-12-26 14:05:00`, UTC. */
export const utc = (ms: number): string => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

export const amount = (value: number): string => value.toLocaleString("en-US");

/** `inviteBonus` → `Invite bonus`: a part of the game that is added later has its name by itself. */
export function partName(key: string): string {
  const words = key.replace(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const playerHref = (id: string): string => `/players/${encodeURIComponent(id)}`;
export const teamHref = (id: string): string => `/teams/${encodeURIComponent(id)}`;

/** As the game writes it too. */
export const teamTitle = ({ name, tag }: { readonly name: string; readonly tag: string }): string => `${name} [${tag}]`;
