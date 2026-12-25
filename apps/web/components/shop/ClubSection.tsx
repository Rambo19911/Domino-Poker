"use client";

import type { StoreItem } from "@domino-poker/shared";

import { ARENA_EMBLEM_SRC, ARENA_NAME } from "../../lib/boss/bossArt";
import { itemState } from "../../lib/store/itemState";
import type { SeasonNow } from "../../lib/store/season";
import { clubScenePath } from "../../lib/store/shopArt";
import { collectionOf, type SetOnShow } from "../../lib/store/shopTabs";
import { endsInDays, seasonTexts, shopTexts } from "../../lib/store/texts";
import { countdownClock } from "../../lib/text/format";
import { Countdown } from "../Countdown";
import { SeasonDrift } from "../season/SeasonDrift";
import { Arrow, WayToSet } from "./SeasonSetPanel";
import { ShopBody } from "./ShopBody";
import { ShopCard } from "./ShopCard";
import { panelOf, shownItem, shownSet, waitingCards, type SectionPlace, type SectionProps } from "./ShopSection";

/**
 * The club: the collection of the season it is, in a scene of its own, how long it is
 * still sold, and the way to the Boss Arena. Its items are the same as among those of
 * their kinds, with the same panel; all of it at once is one more thing to buy.
 */
export function ClubSection({ ref, season, items, phone, pickedId, onPick, onPutAway, sets, onPickItem, onOpenArena, ...rest }: SectionProps & SectionPlace & {
  readonly season: SeasonNow | undefined;
  /** All of the store: an item stays in the panel when its season has ended. */
  readonly items: readonly StoreItem[];
  readonly onOpenArena: () => void;
}) {
  const { labels: t, locale, shopper, player, status } = rest;
  const collection = collectionOf(items, season?.id);
  const shownId = pickedId ?? (phone ? undefined : shownFirst(collection, sets, season));
  const shown = thingOf(shownId, items, sets, rest);
  const panel = shown === undefined ? null : panelOf(shown.item.kind, shown, rest, { sets, onPickItem });
  return (
    <ShopBody ref={ref} labels={t} phone={phone} panel={panel} onPutAway={onPutAway}>
      {status === "loading" || season === undefined ? (
        <ul className="shopGrid" aria-busy="true">{waitingCards(4)}</ul>
      ) : (
        <section className="club" data-season={season.id} aria-labelledby="club-title">
          <img key={season.id} className="clubScene" src={clubScenePath(season.id)} alt="" draggable={false} />
          <SeasonDrift season={season.id} amount={22} />
          <ClubWords locale={locale} season={season} whole={sets.find((each) => each.season === season.id)} shownId={shownId} onPick={onPick} />
          <ul className="clubGoods">
            {collection.map((item) => (
              <ShopCard key={item.id} labels={t} locale={locale} kind={item.kind} item={item} state={itemState(item, shopper)} player={player} picked={item.id === shownId} onPick={() => onPick(item.id)} />
            ))}
          </ul>
          <button type="button" className="clubArena" onClick={onOpenArena}>
            <img src={ARENA_EMBLEM_SRC} alt="" draggable={false} />
            <span>
              <strong>{ARENA_NAME}</strong>
              <span>{shopTexts(locale)("arenaBeat")}</span>
            </span>
            <Arrow />
          </button>
        </section>
      )}
    </ShopBody>
  );
}

/** What the collection is called, how long it is still sold, and the way to all of it at once. */
function ClubWords({ locale, season, whole, shownId, onPick }: Pick<SectionProps, "locale"> & Pick<SectionPlace, "onPick"> & {
  readonly season: SeasonNow;
  readonly whole: SetOnShow | undefined;
  readonly shownId: string | undefined;
}) {
  const words = seasonTexts(locale, season.id);
  return (
    <header className="clubWords">
      <h3 id="club-title">{words.collection}</h3>
      <p>
        <Countdown until={season.endsAt} now={season.now}>
          {(left) => (left.days > 0 ? <span>{endsInDays(locale, left.days)}</span> : shopTexts(locale)("endsInTime", { time: countdownClock(left) }))}
        </Countdown>{" "}
        <span>{words.every}</span>
      </p>
      {whole && <WayToSet locale={locale} shown={whole} picked={whole.item.id === shownId} onPick={() => onPick(whole.item.id)} />}
    </header>
  );
}

/** Beside the goods there always is one thing in the panel: until one is picked the whole collection, while something of it is missing. */
function shownFirst(collection: readonly StoreItem[], sets: readonly SetOnShow[], season: SeasonNow | undefined): string | undefined {
  const toComplete = sets.find((each) => each.season === season?.id && each.set.missing.length > 0);
  return (toComplete?.item ?? collection[0])?.id;
}

/** Anything of the store: a season's whole collection, or a single item. */
function thingOf(id: string | undefined, items: readonly StoreItem[], sets: readonly SetOnShow[], { shopper, locale }: SectionProps) {
  const set = sets.find((each) => each.item.id === id);
  if (set !== undefined) return shownSet(set, locale);
  const item = items.find((each) => each.id === id);
  return item && shownItem(item, shopper);
}
