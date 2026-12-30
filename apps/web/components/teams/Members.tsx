"use client";

import { TEAM_CONFIG } from "@domino-poker/shared";
import { useId, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { GAME_BRANDS } from "../../lib/classic/brand";
import { cupTexts } from "../../lib/cup/texts";
import { whereWords, type OnlineNow } from "../../lib/friends/places";
import type { FriendTexts } from "../../lib/friends/texts";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import { MenuInListContext, useSteadyHand, useSteadyOrder } from "../../lib/friends/useSteadyOrder";
import type { Locale } from "../../lib/i18n";
import { accountOf } from "../../lib/profile/player";
import { useSocial } from "../../lib/social/useSocial";
import { shortAmount } from "../../lib/teams/amount";
import { byContribution, byLastSeen, type Given, type InList } from "../../lib/teams/contributions";
import type { Leader } from "../../lib/teams/model";
import type { InTeam, Mate, PartProps } from "../../lib/teams/parts";
import type { TeamTexts } from "../../lib/teams/texts";
import { useGlidingRows } from "../../lib/teams/useGlidingRows";
import { useIsPhone } from "../../lib/teams/useIsPhone";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import { shortDays } from "../../lib/text/format";
import { EmptyPlace } from "../decor/EmptyPlace";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { useTeamInvite } from "../share/TeamInvite";
import { OnlineSign } from "../ui/OnlineSign";
import { Fill } from "./Fill";
import { deedsFor, MemberMenu, MemberWindow, type MemberMenuProps, type Picked } from "./MemberMenu";
import { Places } from "./TeamList";

const TITLE_ID = "teams-members";
/** As wide as a face is on a phone, the largest of its places (teams.css). */
const FACE = 34;

/**
 * Who is in the team: who leads it, who is here, how long the others were away, what each has put into the crystal, and what can
 * be done about each. For a leader the empty places are the way to invite. A phone has the sums in a list of their own (`Contributions`).
 */
export function Members(props: PartProps<InTeam>) {
  const { state, t, playClick, locale } = props;
  const window = useOneWindow<Picked>();
  const { isBusy, hand, onMenu } = useSteadyHand();
  const isPhone = useIsPhone();
  const shown = useSteadyOrder((isPhone ? null : byContribution(state.members)) ?? byLastSeen(state.members), isBusy);
  const list = useGlidingRows<HTMLUListElement>(shown);
  return (
    <section className="tmMembers" aria-labelledby={TITLE_ID}>
      <header>
        <h3 id={TITLE_ID}>{t("members")}</h3>
        <Places team={{ members: state.members.length }} t={t} />
      </header>
      <MenuInListContext.Provider value={onMenu}>
        <ul ref={list} {...hand}>
          {shown.map((listed) => (
            <MemberRow key={listed.u} {...listed} t={t} locale={locale} playClick={playClick} onPick={(deed) => window.openWith({ deed, u: listed.u })} />
          ))}
          {state.role === "leader" ? <FreePlaces {...props} state={state} /> : null}
        </ul>
      </MenuInListContext.Provider>
      <RoomForMore state={state} t={t} />
      <MemberWindow {...props} window={window} />
    </section>
  );
}

interface MateRowProps extends InList, Pick<PartProps<InTeam>, "t" | "locale"> {
  /** What is said of them beside the name, for who points at the row. */
  readonly about?: string | undefined;
  readonly nameId?: string;
  readonly isCrowned?: boolean;
  /** What stands beside the name. */
  readonly children?: ReactNode;
  /** What stands at the end of the row. */
  readonly menu?: ReactNode;
}

/** A press anywhere on the row but on its buttons opens their card. */
export function MateRow({ mate: { player, loadout, isMe }, given, t, locale, about, nameId, isCrowned = false, children, menu }: MateRowProps) {
  const avatarSrc = avatarUrl(player.avatar);
  const opener = usePlayerOpener()(accountOf(player.u, { name: player.name, avatarSrc, loadout }));
  const sum = given === null ? null : { ...given, said: t("inTheCrystal", { coins: given.coins }) };
  return (
    // The button over the row lies on its words too: only the row itself can say to who points at it what is cut or short.
    <li data-u={player.u} data-me={isMe || undefined} title={[player.name, about, sum?.said].filter((words) => words !== undefined).join(" · ")}>
      <PlayerAvatar place="cup" src={avatarSrc} loadout={loadout} listSize={FACE} isOwn={isMe} />
      <span className="tmLine">
        <span className="tmMate">
          <PlayerName id={nameId} variant="compact" loadout={loadout}>
            {player.name}
          </PlayerName>
          {isCrowned ? <img src="/assets/teams/crest/T52-crown.avif" alt={t("leader")} draggable={false} /> : null}
        </span>
        {opener === undefined ? null : <OpenPlayer {...opener} />}
        {children}
      </span>
      {sum === null ? null : <Sum {...sum} locale={locale} />}
      {menu}
    </li>
  );
}

/** What somebody has put into the crystal, and under their name how much that is beside the largest. */
function Sum({ coins, part, said, locale }: Given & { readonly said: string; readonly locale: Locale }) {
  return (
    <>
      <b className="tmSum" role="img" aria-label={said}>
        {shortAmount(locale, coins)}
      </b>
      <span className="tmBar" aria-hidden="true">
        <Fill part={part} />
      </span>
    </>
  );
}

function MemberRow({ u, mate, given, locale, ...menu }: InList & MemberMenuProps & { readonly locale: Locale }) {
  const { t, playClick, onPick } = menu;
  const [nameId, removeId] = [useId(), useId()];
  const words = useSeenWords(mate, t, locale);
  const isGone = mate.seen.when === "days" && mate.seen.tone === "gone";
  const remove = (): void => {
    playClick();
    onPick("remove");
  };
  return (
    <MateRow u={u} mate={mate} given={given} t={t} locale={locale} about={words?.said} nameId={nameId} isCrowned={mate.isLeader} menu={<MemberMenu mate={mate} {...menu} />}>
      {isGone && deedsFor(mate).includes("remove") ? (
        <button id={removeId} type="button" className="tmRemove" aria-labelledby={`${removeId} ${nameId}`} onClick={remove}>
          {t("remove")}
        </button>
      ) : null}
      {words === null ? null : words.tone === "here" ? (
        <span className="tmSeen" data-tone="here">
          <OnlineSign said={words.said}>{words.short}</OnlineSign>
        </span>
      ) : (
        <span className="tmSeen" data-tone={words.tone} role="img" aria-label={words.said}>
          {words.short}
        </span>
      )}
    </MateRow>
  );
}

interface SeenWords {
  readonly tone: "here" | "fine" | "late" | "gone";
  /** What stands in the row. Null: the dot says it all. */
  readonly short: string | null;
  /** The whole of it. */
  readonly said: string;
}

/** Where they are now, or since when they were not here. Null: nothing is known of them. */
function useSeenWords({ player, seen }: Mate, t: TeamTexts, locale: Locale): SeenWords | null {
  const now = useSocial((line) => line?.online.get(player.u) ?? null);
  const words = useFriendWords(now !== null, locale);
  const away = (tone: SeenWords["tone"], when: string, short = when): SeenWords => ({ tone, short, said: t("awayFor", { when }) });
  switch (seen.when) {
    case "online":
      return { tone: "here", short: gameOf(now, locale), said: placeOf(now, words, locale) ?? t("online") };
    case "today":
      return away("fine", t("today"));
    case "days":
      return away(seen.tone, t("daysAgo", { count: seen.days }), shortDays(locale, seen.days));
    case "unknown":
      return null;
  }
}

/** Where they are, in full; null: at no table, or not known yet, or those words have not come. */
const placeOf = (now: OnlineNow, words: FriendTexts | null, locale: Locale): string | null => (now === null || words === null ? null : whereWords(now, words, locale));

/** The game somebody is at a table of; null: at none, or at one that is nobody's business. */
function gameOf(now: OnlineNow, locale: Locale): string | null {
  const place = now?.place ?? null;
  if (place === null || place.kind === "private") return null;
  return place.kind === "cup" ? cupTexts(locale)("title") : GAME_BRANDS[place.kind].name;
}

const freeIn = ({ members }: InTeam): number => Math.max(0, TEAM_CONFIG.maxMembers - members.length);

/** The free places for who does not see each of them in the list: for a member, who has nobody to invite, and on a phone, where one row stands for all. */
function RoomForMore({ state, t }: Pick<PartProps<InTeam>, "state" | "t">) {
  const isPhone = useIsPhone();
  const free = freeIn(state);
  return free === 0 || (state.role === "leader" && !isPhone) ? null : <EmptyPlace place="freePlaces">{t("roomFor", { count: free })}</EmptyPlace>;
}

/** All of them lead to the one window: the keyboard and the voice meet the first alone. */
function FreePlaces({ state, ...part }: PartProps<Leader>) {
  const { t, playClick } = part;
  const { invite, window } = useTeamInvite({ team: state, ...part });
  const press = (): void => {
    playClick();
    invite();
  };
  return (
    <>
      {Array.from({ length: freeIn(state) }, (_, nth) => (
        <li key={nth} className="tmFree" aria-hidden={nth > 0 || undefined}>
          <button type="button" tabIndex={nth > 0 ? -1 : 0} onClick={press}>
            <i aria-hidden="true" />
            {t("inviteToTeam")}
          </button>
        </li>
      ))}
      {window}
    </>
  );
}
