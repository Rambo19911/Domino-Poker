import type { league, OwnProfile, ProfileChoice, PublicKey, PublicProfile, TrophyId } from "@domino-poker/shared";

import { viewer } from "../friends/viewer";
import { fetchLeagueOf } from "./leagueApi";
import { fetchOwnProfile, fetchProfile, saveProfileChoice, type ProfileAnswer } from "./profileApi";
import { forgetProfile, keepProfile, keptProfile, type KnownCard } from "./profileCache";

export type ProfileStats = NonNullable<PublicProfile["stats"]>;

/** A player's card as it is drawn. */
export interface CardView extends Pick<PublicProfile, "username" | "avatar" | "loadout" | "tree" | "team"> {
  /** The ones shown, in their order. */
  readonly trophies: readonly TrophyId[];
  /** `loading`: just made public again, and not known here yet. */
  readonly stats: ProfileStats | "private" | "loading";
  /** Their level in the league and the highest one; null: they have never played in it, or it is not known. */
  readonly standing: league.LeaguePlayerCard["league"];
  /** Null too while the numbers are private, also for its owner: the card is what the others see. */
  readonly rating: league.LeaguePlayerCard["rating"];
  /** Gave to the cup that is on. */
  readonly patron: boolean;
  /** What only its owner sees; null on another player's card. */
  readonly own: Pick<OwnProfile, "earned" | "publicStats"> | null;
}

export type PlayerCardState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  /** No account has this key (any more). */
  | { readonly status: "missing" }
  /** `unsaved`: the last change was refused, and the card is as it was before it. */
  | { readonly status: "ready"; readonly card: CardView; readonly unsaved: boolean };

/**
 * One player's card: another's, or the player's own, which can be changed. The server
 * decides; what is here is its last answer, with the owner's change shown before it is saved.
 */
export interface PlayerCard {
  readonly get: () => PlayerCardState;
  readonly subscribe: (listener: () => void) => () => void;
  /** `hasLeague`: the league is switched on. While it is off nothing is asked of it, for a server without one has no answer. */
  readonly load: (hasLeague?: boolean) => Promise<void>;
  /** Puts an earned trophy on the card, after the others, or takes it off. */
  readonly toggleTrophy: (id: TrophyId) => void;
  readonly showStats: (shown: boolean) => void;
}

/** The change on its way to the server: a card opened meanwhile must not show, and then save, what was before it. */
let onItsWay: Promise<void> = Promise.resolve();

/** The card of the account that is signed in: one for as long as it is, so that opened again it is there at once. */
let ownCard: { readonly key: PublicKey; readonly token: string; readonly card: PlayerCard } | null = null;

/** The player's own card. Another account, or the same one signed in again, has a new one: nothing of the last is in it. */
export function ownPlayerCard(key: PublicKey, token: string): PlayerCard {
  if (ownCard?.key !== key || ownCard.token !== token) ownCard = { key, token, card: createPlayerCard(key, token) };
  return ownCard.card;
}

/** `token`: of the account whose card it is; undefined for the card of another player. */
export function createPlayerCard(key: PublicKey, token: string | undefined): PlayerCard {
  /** Looked at a moment ago. */
  const kept = token === undefined ? keptProfile(key) : undefined;
  let state: PlayerCardState = kept === undefined ? { status: "loading" } : { status: "ready", card: cardOf(kept, null), unsaved: false };
  const listeners = new Set<() => void>();
  const set = (next: PlayerCardState): void => {
    state = next;
    for (const listener of listeners) listener();
  };

  /** The server's own answers, and the choice that is not saved yet. */
  let profile: PublicProfile | null = null;
  let inLeague: KnownCard["league"];
  let confirmed: OwnProfile | null = null;
  let wanted: ProfileChoice | null = null;
  let saving = false;
  /** Moves with every choice: an answer to an older question is then out of date. */
  let changes = 0;
  let loading: Promise<void> | null = null;

  const own = (): OwnProfile | null => (confirmed === null || wanted === null ? confirmed : { ...confirmed, ...wanted });
  const show = (unsaved: boolean): void => {
    if (profile !== null) set({ status: "ready", card: cardOf({ profile, league: inLeague }, own()), unsaved });
  };

  /** What was refused stays said. */
  const showAsBefore = (): void => show(state.status === "ready" && state.unsaved);

  /** A card that is there stays in view meanwhile, and when the question fails. */
  const read = async (hasLeague: boolean): Promise<void> => {
    if (profile !== null) show(false);
    else if (state.status !== "loading") set({ status: "loading" });
    // The league is waited for: a row that came late would move all that is under it.
    const ask = async (): Promise<[ProfileAnswer, OwnProfile | null | undefined, KnownCard["league"]]> => {
      if (token !== undefined) await onItsWay;
      const before = changes;
      const answers = await Promise.all([fetchProfile(key), token === undefined ? null : fetchOwnProfile(token), hasLeague ? leagueOf(key, token) : undefined]);
      return before === changes ? answers : ask();
    };
    const [answer, mine, told] = await ask();
    if (answer.kind === "missing") profile = null;
    if (answer.kind !== "ready" || mine === undefined) return profile === null ? set({ status: answer.kind === "missing" ? "missing" : "failed" }) : undefined;
    profile = answer.profile;
    inLeague = told ?? inLeague;
    confirmed = mine;
    if (token === undefined) keepProfile(key, { profile, league: inLeague });
    showAsBefore();
  };

  /** One request at a time, and of the changes made meanwhile only the last: each replaces the whole choice. */
  const save = async (known: string): Promise<void> => {
    saving = true;
    forgetProfile(key);
    let saved = true;
    while (wanted !== null) {
      const choice: ProfileChoice = wanted;
      const answer = await saveProfileChoice(known, choice);
      saved = answer !== undefined;
      confirmed = answer ?? confirmed;
      if (wanted === choice) wanted = null;
    }
    saving = false;
    forgetProfile(key);
    show(!saved);
    if (confirmed?.publicStats === true && profile?.stats === undefined) void readStats();
  };

  /** The server does not send stats that are private: once public, they have to be asked for. */
  const readStats = async (): Promise<void> => {
    const answer = await fetchProfile(key);
    if (answer.kind !== "ready") return set({ status: answer.kind });
    profile = answer.profile;
    showAsBefore();
  };

  const choose = (change: Partial<ProfileChoice>): void => {
    const now = own();
    if (token === undefined || now === null) return;
    changes += 1;
    wanted = { publicStats: now.publicStats, showcase: now.showcase, ...change };
    show(false);
    if (!saving) onItsWay = save(token);
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: (hasLeague = true) => {
      if (kept !== undefined) return Promise.resolve();
      loading ??= read(hasLeague).finally(() => {
        loading = null;
      });
      return loading;
    },
    toggleTrophy: (id) => {
      const now = own();
      if (profile === null || now?.earned.includes(id) !== true) return;
      const { trophies } = cardOf({ profile, league: inLeague }, now);
      choose({ showcase: trophies.includes(id) ? trophies.filter((each) => each !== id) : [...trophies, id] });
    },
    showStats: (publicStats) => choose({ publicStats })
  };
}

/** Asked for by the account that looks; a guest may not. */
async function leagueOf(key: PublicKey, ownToken: string | undefined): Promise<KnownCard["league"]> {
  const token = ownToken ?? viewer.get()?.token;
  return token === undefined ? undefined : fetchLeagueOf(key, token);
}

/** The rating is told by games, as the other numbers are. */
const leagueView = (told: KnownCard["league"], arePublic: boolean): Pick<CardView, "standing" | "rating"> => ({ standing: told?.league ?? null, rating: (arePublic && told?.rating) || null });

function cardOf({ profile, league }: KnownCard, own: OwnProfile | null): CardView {
  const { username, avatar, loadout, tree, team, trophies, stats, patron } = profile;
  const person = { username, avatar, loadout, tree, team, patron: patron === true, ...leagueView(league, own?.publicStats ?? stats !== undefined) };
  if (own === null) return { ...person, trophies, stats: stats ?? "private", own };
  const { earned, publicStats, showcase } = own;
  return {
    ...person,
    // Until the player chooses, the server does. One chosen before may no longer be earned.
    trophies: showcase === null ? trophies : showcase.flatMap((id) => earned.filter((each) => each === id)),
    stats: publicStats ? (stats ?? "loading") : "private",
    own: { earned, publicStats }
  };
}
