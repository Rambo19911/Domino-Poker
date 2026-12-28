"use client";

import { invitedFriendsSchema, type InvitedFriends, type social } from "@domino-poker/shared";

import { LatestAnswer, useLatestAnswer, type AnswerNow } from "./latestAnswer";

const latest = new LatestAnswer<InvitedFriends>("/friends/invited", invitedFriendsSchema);

/** Not every word about friends: the server counts everybody's games for the answer. Whoever comes by the link is a friend at once, and who has played enough brings a gift. */
const isNews = (message: social.ServerMessage): boolean =>
  message.type === "SOCIAL_STATE" || message.type === "SOCIAL_PARCEL" || (message.type === "SOCIAL_FRIEND" && message.kind === "accepted");

/** How far each invited friend is, and the player themselves if they came by a link. */
export const useInvited = (token: string | null): AnswerNow<InvitedFriends> => useLatestAnswer(latest, token, isNews);
