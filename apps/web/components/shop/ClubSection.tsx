"use client";

import type { StoreItem } from "@domino-poker/shared";

import { ARENA_EMBLEM_SRC, ARENA_NAME } from "../../lib/boss/bossArt";
import { itemState } from "../../lib/store/itemState";
import type { SeasonNow } from "../../lib/store/season";
import { clubScenePath } from "../../lib/store/shopArt";
import { collectionOf } from "../../lib/store/shopTabs";
import { endsInDays, seasonTexts, shopTexts } from "../../lib/store/texts";
import { countdownClock } from "../../lib/text/format";
import { Countdown } from "../Countdown";
import { SeasonDrift } from "../season/SeasonDrift";
import { ShopBody } from "./ShopBody";
import { ShopCard } from "./ShopCard";
import { panelOf, waitingCards, type SectionPlace, type SectionProps } from "./ShopSection";

/**
 * The club: the collection of the season it is, in a scene of its own, how long it is
 * still sold, and the way to the Boss Arena. Its items are the same as among those of
 * their kinds, with the same panel.
 */
export function ClubSection({ ref, season, items, phone, pickedId, onPick, onPutAway, onPickItem, onOpenArena, ...rest }: SectionProps & SectionPlace & {
  readonly season: SeasonNow | undefined;
  /** All of the store: an item stays in the panel when its season has ended. */
  readonly items: readonly StoreItem[];
  readonly onOpenArena: () => void;
}) {
  const { labels: t, locale, shopper, player, status } = rest;
  const collection = collectionOf(items, season?.id);
  const shown = items.find(({ id }) => id === pickedId) ?? (phone ? undefined : collection[0]);
  const stateOf = (item: StoreItem) => itemState(item, shopper);
  const panel = shown === undefined ? null : panelOf(shown.kind, { id: shown.id, item: shown, state: stateOf(shown) }, rest, onPickItem);
  return (
    <ShopBody ref={ref} labels={t} phone={phone} panel={panel} onPutAway={onPutAway}>
      {status === "loading" || season === undefined ? (
        <ul className="shopGrid" aria-busy="true">{waitingCards(4)}</ul>
      ) : (
        <section className="club" data-season={season.id} aria-labelledby="club-title">
          <img key={season.id} className="clubScene" src={clubScenePath(season.id)} alt="" draggable={false} />
          <SeasonDrift season={season.id} amount={22} />
          <header className="clubWords">
            <h3 id="club-title">{seasonTexts(locale, season.id).collection}</h3>
            <p>
              <Countdown until={season.endsAt} now={season.now}>
                {(left) => (left.days > 0 ? <span>{endsInDays(locale, left.days)}</span> : shopTexts(locale)("endsInTime", { time: countdownClock(left) }))}
              </Countdown>{" "}
              <span>{seasonTexts(locale, season.id).every}</span>
            </p>
          </header>
          <ul className="clubGoods">
            {collection.map((item) => (
              <ShopCard key={item.id} labels={t} locale={locale} kind={item.kind} item={item} state={stateOf(item)} player={player} picked={item === shown} onPick={() => onPick(item.id)} />
            ))}
          </ul>
          <button type="button" className="clubArena" onClick={onOpenArena}>
            <img src={ARENA_EMBLEM_SRC} alt="" draggable={false} />
            <span>
              <strong>{ARENA_NAME}</strong>
              <span>{shopTexts(locale)("arenaBeat")}</span>
            </span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </button>
        </section>
      )}
    </ShopBody>
  );
}
