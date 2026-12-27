import type { PublicKey, social } from "@domino-poker/shared";

type FirstWord = Extract<social.ServerMessage, { readonly type: "SOCIAL_STATE" }>;

/** What the page knows from the social line. */
export interface SocialState {
  /** Who of the account's circle, friends and team, is online. Whoever is not here is not. */
  readonly online: ReadonlyMap<PublicKey, Extract<social.PersonState, { readonly online: true }>>;
  /** What waited when the line was opened. The server says it anew with whatever changes it, as it does for `friends`; the page counts nothing. */
  readonly unread: FirstWord["unread"];
}

/** What the page knows after a message. `null`: nothing yet, and only the server's first word changes that. */
export function afterMessage(state: SocialState | null, message: social.ServerMessage): SocialState | null {
  if (message.type === "SOCIAL_STATE") return { online: withChanges(new Map(), message.online), unread: message.unread };
  if (state === null) return null;
  if (message.type === "SOCIAL_PRESENCE") return { ...state, online: withChanges(state.online, message.changes) };
  if (message.type === "SOCIAL_FRIEND") return { ...state, unread: { ...state.unread, friends: message.waiting } };
  return state;
}

function withChanges(online: SocialState["online"], changes: readonly social.PersonState[]): SocialState["online"] {
  const next = new Map(online);
  for (const person of changes) {
    if (person.online) next.set(person.u, person);
    else next.delete(person.u);
  }
  return next;
}
