"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";

import type { Locale } from "../../lib/i18n";
import { placesIn, seatsOf, type Seat } from "../../lib/parcels/row";
import { parcelTexts } from "../../lib/parcels/texts";
import { Turns } from "../../lib/parcels/turns";
import type { WaitingRewards } from "../../lib/parcels/useWaitingRewards";
import type { TaskReward, WaitingReward } from "../../lib/parcels/waiting";
import { shopTexts } from "../../lib/store/texts";
import { Parcel, type ParcelChoice, type ParcelReward } from "./Parcel";

/** The profile draws the purse, and there is none while the coins are not known. */
const PURSE: RefObject<HTMLElement | null> = {
  get current() {
    return document.querySelector<HTMLElement>(".lobbyProfileBalance");
  }
};

const WHY = { daily: "dailyTask", weekly: "weeklyTask", boss: "bossTask" } as const satisfies Record<TaskReward["of"], string>;

/** What lies in it, and what for. */
function insideOf(reward: WaitingReward, locale: Locale): ParcelReward {
  return reward.of === "parcel" ? reward.says(locale) : { coins: reward.coins, why: parcelTexts(locale)(WHY[reward.of]) };
}

/** A thing stays open until the player says what becomes of it; coins go to the purse by themselves. */
function choicesFor(reward: WaitingReward, locale: Locale, wear: WaitingRewards["wear"]): readonly ParcelChoice[] | undefined {
  const thing = reward.of === "parcel" ? reward.thing : null;
  if (thing === null) return undefined;
  return [{ label: shopTexts(locale)("equip"), onChoose: () => wear(thing) }, { label: parcelTexts(locale)("later") }];
}

/** One that is on its way has left its place to the next. */
const hasPlace = ({ box }: Seat): boolean => box.is !== "leaving";

interface LobbyParcelsProps {
  /** The lobby has two places for them, and they stand in one: in the top row, or on a phone beside the purse. */
  readonly place: "row" | "purse";
  readonly rewards: WaitingRewards;
  readonly locale: Locale;
  readonly localeCode: string;
  readonly covered: boolean;
}

/** The rewards that wait, each in a box of its own. A press on one claims it. */
export function LobbyParcels(props: LobbyParcelsProps) {
  const { place, rewards } = props;
  // Taken off the page in the middle, no coins fly any more.
  const left = useRef(rewards.onLeft);
  left.current = rewards.onLeft;
  useEffect(() => () => left.current(), []);
  if (rewards.row.boxes.length === 0 || rewards.onPhone !== (place === "purse")) return null;
  return <Boxes {...props} />;
}

/** Side by side, the first at the right end. The keyboard goes through them as they are read, from the left. */
function Boxes({ rewards, locale, localeCode, covered }: LobbyParcelsProps) {
  const { row, onPhone, purseIsFull, open, wear, onArrived, onLeaves, onOver } = rewards;
  const room = useRef<HTMLDivElement | null>(null);
  const element = useRef<HTMLDivElement | null>(null);
  const [turns] = useState(() => new Turns());
  const seats = seatsOf(row, usePlaces(room, onPhone));
  const onClickCapture = useNextByKeyboard(element, seats);
  const t = parcelTexts(locale);
  return (
    <div ref={room} className="lobbyParcels">
      <div ref={element} className="parcelRow" style={{ "--places": seats.filter(hasPlace).length } as CSSProperties}>
        {[...seats].reverse().map(({ box: { nth, reward, is }, place, more }) => {
          const inside = insideOf(reward, locale);
          const choices = choicesFor(reward, locale, wear);
          return (
            <div key={nth} className="parcelPlace" data-place={is === "leaving" ? undefined : place} style={{ "--place": place } as CSSProperties} onClickCapture={onClickCapture(place)}>
              <Parcel
                kind={reward.kind}
                reward={inside}
                label={t("openReward", { what: inside.why })}
                localeCode={localeCode}
                purse={PURSE}
                row={{ turns, element }}
                more={more}
                covered={covered}
                {...(choices === undefined ? {} : { choices })}
                onPress={async () => {
                  const coins = await open(nth);
                  if (coins === null) return null;
                  return inside.item === undefined ? { ...inside, coins } : inside;
                }}
                onArrived={(coins) => onArrived(nth, coins)}
                onLeaves={() => onLeaves(nth)}
                onSettled={() => onOver(nth)}
                onGone={() => onOver(nth)}
              />
            </div>
          );
        })}
      </div>
      {purseIsFull ? (
        <p className="parcelFull" role="alert">
          {t("purseFull")}
        </p>
      ) : null}
    </div>
  );
}

/** How many boxes the room beside the buttons has a place for. */
function usePlaces(room: RefObject<HTMLElement | null>, onPhone: boolean): number {
  const [places, setPlaces] = useState(1);
  useLayoutEffect(() => {
    const measure = (): void => {
      const place = room.current?.querySelector<HTMLElement>(".parcelPlace");
      // Under a layer it is not drawn, and has no size.
      if (room.current && place && room.current.offsetWidth > 0) setPlaces(placesIn(room.current.offsetWidth, place.offsetWidth, onPhone));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room.current!);
    return () => observer.disconnect();
  }, [room, onPhone]);
  return places;
}

/** Unless the player has put the focus somewhere else meanwhile. */
function focusPlace(row: HTMLElement | null, place: number): void {
  if (document.activeElement !== document.body) return;
  row?.querySelector<HTMLElement>(`[data-place="${place}"] > .parcel:not([disabled])`)?.focus({ preventScroll: true });
}

/** Whoever opened a box by the keyboard goes on at the next one, once it is on its way: its button is gone. */
function useNextByKeyboard(row: RefObject<HTMLElement | null>, seats: readonly Seat[]): (place: number) => (event: MouseEvent) => void {
  const opened = useRef<{ readonly nth: number; readonly place: number } | null>(null);
  useEffect(() => {
    const before = opened.current;
    if (before === null || seats.some((seat) => seat.box.nth === before.nth && hasPlace(seat))) return;
    opened.current = null;
    focusPlace(row.current, Math.max(0, before.place - 1));
  }, [row, seats]);
  return (place) => ({ detail }) => {
    const seat = seats.find((one) => one.place === place && hasPlace(one));
    // The keyboard's press counts no clicks.
    if (seat !== undefined) opened.current = detail === 0 ? { nth: seat.box.nth, place } : null;
  };
}
