import type { Parcel, PublicProfile, TrophyId } from "@domino-poker/shared";

import { waiting } from "./friends.js";
import type { Account, Server } from "./server.js";
import { letIn, mine, newPress, press, type Team } from "./teams.js";

/** What the stories about the crystal of a team have in common. */

/** A member puts coins into the crystal. `sent`: a press that is sent again. */
export const invest = (server: Server, who: Account, team: Team, amount: number, sent = newPress()): Promise<{ readonly amount: number; readonly balance: number; readonly isNew: boolean }> =>
  press(server, who, team, "invest", { ...sent, amount });

/** The team with its crystal, as a member sees it. By name: what each of the members has put into it, and who has finished a game today. */
export async function crystalOf(server: Server, who: Account) {
  const team = await mine(server, who);
  if (team.role === "none") throw new Error(`${who.name} is in no team`);
  const { level, bank, crystal, members } = team;
  const given = Object.fromEntries(members.map(({ player, invested }) => [player.name, invested]));
  return { level, bank, ...crystal!, given, playedToday: members.filter(({ playedToday }) => playedToday).map(({ player }) => player.name) };
}

/**
 * The books of all days that are over are closed at once, and not in the next round of the server: whatever may change who is in
 * a team does that first. The leader answers somebody who is in it already, which changes nothing else.
 */
export const closeBooks = (server: Server, team: Team, leader: Account, member: Account): Promise<unknown> => letIn(server, leader, team, member);

/** What the crystal has given back and nobody has opened: the coins of each level. A box with a bonus of the crystal has none. */
export const giftsOf = async (server: Server, who: Account): Promise<Record<number, number>> =>
  Object.fromEntries((await waiting(server, who)).flatMap(({ item, coins, why }) => (item === null && why.of === "crystalBack" ? [[why.level, coins]] : [])));

/** Of which levels a box waits that holds a bonus of the crystal. */
export const bonusBoxesOf = async (server: Server, who: Account): Promise<readonly number[]> =>
  (await waiting(server, who)).flatMap(({ item, why }) => (item !== null && why.of === "crystalBack" ? [why.level] : [])).sort((one, other) => one - other);

/** The box of a level, to be opened (`open`), and to be tried again. */
export const giftOf = async (server: Server, who: Account, level: number): Promise<Parcel | undefined> =>
  (await waiting(server, who)).find(({ why }) => why.of === "crystalBack" && why.level === level);

const KEEPERS: readonly TrophyId[] = ["trophy.emerald-keeper", "trophy.sapphire-keeper"];
/** Which trophies of a crystal others see on the card of an account. */
export async function keeps(server: Server, who: Account): Promise<readonly TrophyId[]> {
  const { player } = await server.ask<{ player: { u: string } }>(who, `/friends/find?name=${who.name}`);
  const { trophies } = await server.ask<PublicProfile>(who, `/profile/${player.u}`);
  return trophies.filter((id) => KEEPERS.includes(id));
}
