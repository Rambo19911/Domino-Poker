/**
 * What any player may read about another: the trophies there are, and the one answer that
 * carries a profile.
 */
import { z } from "zod";

import { CRYSTAL_KEEPERS, TREE_STEPS } from "./economy.js";
import { publicLoadoutSchema } from "./loadout.js";
import { keeperCoins } from "./teams/crystal.js";

interface Trophy {
  readonly id: `trophy.${string}`;
  readonly name: string;
  /** What it takes, as its owner-to-be reads it. The server holds the rule itself. */
  readonly condition: string;
  /** Nobody can earn it yet: it is told to no one and has no rule. */
  readonly hidden?: true;
}

/** At which level of their team's crystal each of these trophies is given. */
export const KEEPER_TROPHIES = { "trophy.emerald-keeper": CRYSTAL_KEEPERS.levels[0], "trophy.sapphire-keeper": CRYSTAL_KEEPERS.levels[1] } as const;

const keeperCondition = (trophy: keyof typeof KEEPER_TROPHIES): string => {
  const level = KEEPER_TROPHIES[trophy];
  return `Invest ${keeperCoins(level).toLocaleString("en-US")} coins in the crystal of your team before it reaches level ${level}`;
};

/** Every trophy, in the order they are shown. */
export const TROPHIES = [
  { id: "trophy.cup-champion", name: "Cup Champion", condition: "Win a Weekly Challenge" },
  { id: "trophy.vault-master", name: "Vault Master", condition: "Finish the whole vault in Relic" },
  { id: "trophy.boss-slayer", name: "First Boss Win", condition: "Beat the bosses" },
  { id: "trophy.club-patron", name: "Club Patron", condition: "Support a Weekly Challenge as a patron" },
  { id: "trophy.classic-champion", name: "Classic Champion", condition: "Win 25 rated Classic games" },
  { id: "trophy.win-streak", name: "Win Streak", condition: "Win 5 rated multiplayer games in a row" },
  { id: "trophy.high-roller", name: "High Roller", condition: "Own goods worth 10,000,000" },
  { id: "trophy.club-host", name: "Club Host", condition: "Invite 25 friends who play" },
  { id: "trophy.team-founder", name: "Team Founder", condition: "Create a team" },
  { id: "trophy.emerald-keeper", name: "Emerald Keeper", condition: keeperCondition("trophy.emerald-keeper") },
  { id: "trophy.sapphire-keeper", name: "Sapphire Keeper", condition: keeperCondition("trophy.sapphire-keeper") },
  { id: "trophy.league-champion", name: "League Champion", condition: "Reach the highest level of the league" },
  { id: "trophy.winter-crown", name: "Winter Crown", condition: "Collect all four winter items", hidden: true }
] as const satisfies readonly Trophy[];

/** A trophy that can be earned. One that stops being `hidden` joins these, and the server then does not compile without its rule. */
export type TrophyId = Exclude<(typeof TROPHIES)[number], { readonly hidden: true }>["id"];

/** The trophies that can be earned, in the order they are shown. */
export const TROPHY_IDS: readonly TrophyId[] = TROPHIES.flatMap((trophy) => ("hidden" in trophy ? [] : [trophy.id]));

/** How many trophies a card has room for: a place for each, for an empty one says that there is something to put there. */
export const SHOWCASE_SIZE = TROPHY_IDS.length;

/** The team a player is in, as everybody sees it: nothing here leads to it. */
const teamOnCardSchema = z.strictObject({
  name: z.string(),
  tag: z.string(),
  /** The code of its design (`crestCode`). */
  crest: z.string()
});
export type TeamOnCard = z.infer<typeof teamOnCardSchema>;

/**
 * `GET /profile/<public key>`. Strict: the server sends its answer through this, so a field
 * that is not named here cannot leave it.
 */
export const publicProfileSchema = z.strictObject({
  username: z.string(),
  /** As `publicAvatarKey` makes it. */
  avatar: z.string(),
  loadout: publicLoadoutSchema,
  trophies: z.array(z.enum(TROPHY_IDS)).max(SHOWCASE_SIZE),
  /** The player gave to a cup that is not paid yet. */
  patron: z.literal(true).optional(),
  /** The step of the player's Domino Tree. Missing when none is planted. */
  tree: z.int().min(1).max(TREE_STEPS.length).optional(),
  /** Missing when the player is in none. */
  team: teamOnCardSchema.optional(),
  /** Missing when the player keeps them private. Multiplayer Domino Poker, and the wins in Classic Domino. */
  stats: z
    .strictObject({
      wins: z.int().nonnegative(),
      /** 0 to 1. */
      winRate: z.number().nonnegative(),
      games: z.int().nonnegative(),
      classicWins: z.int().nonnegative()
    })
    .optional()
});

export type PublicProfile = z.infer<typeof publicProfileSchema>;

/** The trophies this version knows, of a list that a newer server may have made. */
export const knownTrophiesSchema = z
  .array(z.unknown())
  .transform((ids) => ids.flatMap((id) => TROPHY_IDS.filter((known) => known === id)))
  .catch([]);

/** The same answer as a client reads it: what this version does not know is left out, and the rest of the card stands. */
export const profileAnswerSchema = z.object({
  username: z.string(),
  avatar: z.string(),
  loadout: publicLoadoutSchema.catch({}),
  trophies: knownTrophiesSchema.transform((ids) => ids.slice(0, SHOWCASE_SIZE)),
  patron: publicProfileSchema.shape.patron.catch(undefined),
  tree: publicProfileSchema.shape.tree.catch(undefined),
  team: z.object(teamOnCardSchema.shape).optional().catch(undefined),
  stats: z.object(publicProfileSchema.shape.stats.unwrap().shape).optional().catch(undefined)
});

/** The body of `PUT /profile/me`: it takes the place of the whole earlier choice. */
export const profileChoiceSchema = z.strictObject({
  publicStats: z.boolean(),
  /**
   * The trophies to show, in this order; empty for none. `null`: not chosen, so the first ones earned are shown.
   * No limit of its own: the server takes none twice and only earned ones, and a page that is older than the
   * server reads here a choice of more trophies than it knows.
   */
  showcase: z
    .array(z.string())
    .refine((ids) => new Set(ids).size === ids.length)
    .nullable()
});

export type ProfileChoice = z.infer<typeof profileChoiceSchema>;

/** What `GET` and `PUT /profile/me` answer, to the player alone. */
export interface OwnProfile extends ProfileChoice {
  /** Every trophy the player has, shown or not. */
  readonly earned: readonly TrophyId[];
}
