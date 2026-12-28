import { social, type PublicKey } from "@domino-poker/shared";

type FirstWord = Extract<social.ServerMessage, { readonly type: "SOCIAL_STATE" }>;

/** A friend waits at a table and has called the player to it. */
export interface Call {
  readonly player: social.Person;
  /** Of the room of Domino Poker they wait in. */
  readonly code: string;
  /** It has just come, and nothing was said to it. */
  readonly isNew: boolean;
}

/** What the page knows from the social line. */
export interface SocialState {
  /** Who of the account's circle, friends and team, is online. Whoever is not here is not. */
  readonly online: ReadonlyMap<PublicKey, Extract<social.PersonState, { readonly online: true }>>;
  /** What waits for the account. The server says it anew with whatever changes it; the page counts nothing. */
  readonly unread: FirstWord["unread"];
  /** The calls that still lead to a table, the first first; one of each friend, their latest. A new line begins without any. */
  readonly calls: readonly Call[];
}

/** What the page knows after a message. `null`: nothing yet, and only the server's first word changes that. */
export function afterMessage(state: SocialState | null, message: social.ServerMessage): SocialState | null {
  if (message.type === "SOCIAL_STATE") return { online: withChanges(new Map(), message.online), unread: message.unread, calls: [] };
  if (state === null) return null;
  if (message.type === "SOCIAL_PRESENCE") return { ...state, online: withChanges(state.online, message.changes) };
  if (message.type === "SOCIAL_CALL") return { ...state, calls: afterCall(state, message) };
  const calls = message.type === "SOCIAL_FRIEND" && message.kind === "gone" ? callsOfOthers(state, message.player) : state.calls;
  const unread = social.unreadAfter(state.unread, message);
  return calls === state.calls && unread === state.unread ? state : { ...state, unread, calls };
}

const callsOfOthers = ({ calls }: SocialState, { u }: social.Person): readonly Call[] => calls.filter(({ player }) => player.u !== u);

function afterCall(state: SocialState, { player, code, over }: Extract<social.ServerMessage, { readonly type: "SOCIAL_CALL" }>): readonly Call[] {
  // The end of an older one says nothing of the one after it.
  if (over) return state.calls.filter((call) => call.code !== code || call.player.u !== player.u);
  return [...callsOfOthers(state, player), { player, code, isNew: true }];
}

function withChanges(online: SocialState["online"], changes: readonly social.PersonState[]): SocialState["online"] {
  const next = new Map(online);
  for (const person of changes) {
    if (person.online) next.set(person.u, person);
    else next.delete(person.u);
  }
  return next;
}
