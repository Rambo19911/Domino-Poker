"use client";

import { TEAM_PRICE, type CrestDesign } from "@domino-poker/shared";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type RefObject } from "react";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { Strike } from "../../lib/effects/strike";
import { leftInPurse, MOMENTS } from "../../lib/effects/strike/moments";
import type { Glide, Square } from "../../lib/effects/strike/stage";
import type { Locale } from "../../lib/i18n";
import { loadPicture } from "../../lib/slam/picture";
import { screenShake } from "../../lib/tableEffects";
import { crestAddress, HALL_CREST_WIDTH } from "../../lib/teams/crest";
import type { Founding as FoundingOfTeam, TeamFace } from "../../lib/teams/useFounding";
import { measure, useStrike } from "../../lib/teams/useStrike";
import { formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { Button } from "../ui/Button";
import { CrestPicture } from "./CrestPicture";
import { Crest } from "./LobbyCrest";

/** What becomes of the page of a new team once that is founded: the scene that is played over it, and what stands there when it is over. */

// ---- what stands on the marble ----

/**
 * The crest as large as the marble carries it. It is drawn here until the server's picture of it is at hand, and that takes
 * its place unseen. `founded`: the server has one.
 */
export function StandingCrest({ design, founded }: { readonly design: CrestDesign; readonly founded: string | null }) {
  return useIsAtHand(founded === null ? null : crestAddress(founded, HALL_CREST_WIDTH)) ? <Crest code={founded!} width={HALL_CREST_WIDTH} /> : <CrestPicture design={design} />;
}

/** Whether the picture can be shown in this moment, and not only a moment later. */
function useIsAtHand(address: string | null): boolean {
  const [atHand, setAtHand] = useState(() => (address !== null && Object.assign(new Image(), { src: address }).complete ? address : null));
  useEffect(() => {
    if (address === null) return undefined;
    let isOver = false;
    loadPicture(address).then(
      () => {
        if (!isOver) setAtHand(address);
      },
      () => undefined
    );
    return () => {
      isOver = true;
    };
  }, [address]);
  return address !== null && atHand === address;
}

/** The name on the front of the marble. `id`: it names the page, and is told aloud as it comes; without one it is only seen. */
export function NameOnMarble({ team, id, isTold = false }: { readonly team: Pick<TeamFace, "name" | "tag">; readonly id?: string; readonly isTold?: boolean }) {
  return (
    <p id={id} className="tmNewName" role={isTold ? "status" : undefined} aria-hidden={id === undefined || undefined} style={widthOf(team)}>
      {team.name} {team.tag === "" ? null : <small>[{team.tag}]</small>}
    </p>
  );
}

const widthOf = ({ name, tag }: Pick<TeamFace, "name" | "tag">): CSSProperties => ({ "--wide": wideOf(name) + 0.7 * wideOf(`[${tag}]`) }) as CSSProperties;

/** How wide words are at the most, in sizes of their font: capitals and the wide small letters take almost a square each. */
const wideOf = (words: string): number => [...words].reduce((sum, sign) => sum + (/[\p{Lu}\p{Lo}mwжмфшщыю]/u.test(sign) ? 1 : 0.62), 0);

/** The same name sign by sign: each falls onto the marble a little after the one before it. */
function Letters({ name, tag }: Pick<TeamFace, "name" | "tag">) {
  const signs = (words: string, first: number) =>
    [...words].map((sign, nth) => (
      <span key={nth} style={{ "--nth": first + nth } as CSSProperties}>
        {sign}
      </span>
    ));
  const gap = [...name].length + 1;
  return (
    <p className="tmNewName tmLetters" style={{ ...widthOf({ name, tag }), "--signs": gap + tag.length + 2 } as CSSProperties}>
      {signs(`${name} `, 0)}
      <small>{signs(`[${tag}]`, gap)}</small>
    </p>
  );
}

// ---- how it is shown ----

/** So long after the founding the scene may be made ready. */
const LATEST_MS = 1_000;
/** So long the team is shown with its whole crest where there is no scene, before its page takes the place. */
const STILL_MS = 1_400;

/** What is asked of the page on which a team was founded. */
export interface Showing {
  /** The scene that is played now. */
  readonly scene: Pick<SceneProps, "strike" | "stood" | "onOver"> | null;
  /** The team is shown, and its page may come. */
  readonly skip: () => void;
}

/**
 * The team that was founded is shown: by the scene, or where there is none by a still, and then its own page comes. `asked`:
 * the team whose founding the player is asked about; from there on the scene is made ready.
 */
export function useShowing({ founded, end }: FoundingOfTeam, asked: TeamFace | null, page: RefObject<HTMLElement | null>): Showing {
  const [isShown, setIsShown] = useState(false);
  const team = founded ?? asked;
  const { strike, stood } = useStrike(page, isShown ? null : (team?.crest ?? null));
  const isFounded = founded !== null;
  useFirstMoment(isFounded, page, stood);
  const [isLate, setIsLate] = useState(false);
  const skip = useCallback(() => {
    setIsShown(true);
    end();
  }, [end]);
  const shown = isFounded && !isShown ? whatIsShown(strike, isLate) : "nothing";
  useAfter(shown === "awaited", LATEST_MS, useCallback(() => setIsLate(true), []));
  useAfter(shown === "still", STILL_MS, skip);
  return { scene: strike && shown === "scene" ? { strike, stood, onOver: skip } : null, skip };
}

/** The page has the keyboard as soon as the team is founded, and from the next picture on the crest stands in another place. */
function useFirstMoment(isFounded: boolean, page: RefObject<HTMLElement | null>, stood: RefObject<Square | null>): void {
  useEffect(() => {
    if (!isFounded) return;
    page.current?.focus({ preventScroll: true });
    stood.current = null;
  }, [isFounded, page, stood]);
}

/** What a founded team is shown by. `strike`: the scene, when it is ready; `null`: there is none. `isLate`: it was waited for long enough. */
function whatIsShown(strike: Strike | null | undefined, isLate: boolean): "scene" | "still" | "awaited" {
  if (isLate || strike === null) return "still";
  return strike === undefined ? "awaited" : "scene";
}

/** Calls `then` once `isOn` has lasted for so long. */
function useAfter(isOn: boolean, ms: number, then: () => void): void {
  useEffect(() => {
    if (!isOn) return undefined;
    const timer = setTimeout(then, ms);
    return () => clearTimeout(timer);
  }, [isOn, ms, then]);
}

/** The page of a founded team is called by its name; and whoever has seen enough presses, and the team's own page comes. */
export const asFounded = (nameId: string, skip: () => void) => ({
  "data-founded": true,
  "aria-labelledby": nameId,
  // The second half of a double click belongs to the press that founded the team, and so does a key that is still held.
  onClick: ({ detail }: MouseEvent): void => {
    if (detail <= 1) skip();
  },
  onKeyDown: (event: KeyboardEvent): void => {
    if (!SKIPS.has(event.key)) return;
    // Escape would close the layer.
    event.preventDefault();
    if (!event.repeat) skip();
  }
});
const SKIPS: ReadonlySet<string> = new Set(["Enter", " ", "Escape"]);

// ---- the scene ----

export interface SceneProps {
  readonly strike: Strike;
  readonly stood: RefObject<Square | null>;
  readonly team: TeamFace;
  readonly locale: Locale;
  /** What the button said that was pressed. */
  readonly words: string;
  /** It was seen to its end, or could not go on. */
  readonly onOver: () => void;
}

/**
 * The coins burn, and become the crest. The page lies under it as it will be, and is moved with it; when it is over, or was
 * taken away, nothing of it is left.
 */
export function Scene({ strike, stood, team, locale, words, onOver }: SceneProps) {
  const stage = useRef<HTMLSpanElement>(null);
  const price = useRef<HTMLSpanElement>(null);
  // Only what was seen a moment ago glides to its place: later nobody remembers where it stood.
  const [from] = useState(stood.current);
  const tell = useRef(onOver);
  useEffect(() => {
    tell.current = onOver;
  }, [onOver]);

  useLayoutEffect(() => {
    const page = stage.current!.closest<HTMLElement>(".tmNew")!;
    const hall = page.querySelector<HTMLElement>(".tmStage")!;
    // Before anything is measured: from then on the page would change over to it, and not begin with it.
    const show = shownOn(page, hall, price.current!, locale);
    show.phase(phaseAt(0));
    const measured = measure(page, from);
    const { left, top } = page.getBoundingClientRect();
    const frame = page.closest(".cupPanel")!.getBoundingClientRect();
    const stands = hall.getBoundingClientRect();
    const sound = new AbortController();
    let [isOn, isWhole] = [true, false];

    Object.assign(stage.current!.style, { left: `${frame.left - left}px`, top: `${frame.top - top}px`, width: `${frame.width}px`, height: `${frame.height}px` });
    stage.current!.append(strike.canvas);
    show.price(TEAM_PRICE);
    price.current!.style.minWidth = `${price.current!.offsetWidth}px`;
    soundEffects.voice(undefined, sound.signal).play("teamFounded");
    const stop = strike.play(measured, {
      onFrame: (time, moved, [across, down]) => {
        show.phase(phaseAt(time));
        show.shake(screenShake.on() && Math.hypot(across, down) > 0.1 ? `translate(${across}px, ${down}px)` : "");
        show.glide(moved.by === 1 ? "" : glideOf(moved, stands.left - frame.left, stands.top - frame.top));
        show.price(Math.round((leftInPurse(time) * TEAM_PRICE) / 1_000) * 1_000);
      },
      onEnd: (end) => {
        isWhole = end === "whole";
        if (isOn) tell.current();
      }
    });
    return () => {
      isOn = false;
      stop();
      // Seen to its end, the last tone may ring on.
      if (!isWhole) sound.abort();
      show.shake("");
      show.glide("");
      delete page.dataset.scene;
    };
  }, [strike, from, locale]);

  return (
    <>
      <span ref={stage} className="tmScene" aria-hidden="true" />
      <div className="tmStage" aria-hidden="true">
        <div className="tmArt">
          <Letters {...team} />
        </div>
      </div>
      <div className="tmPaying" aria-hidden="true" inert>
        <Button className="cupAction tmMain" variant="secondary">
          {words}
          <span className="tmCoins">
            <CoinIcon />
            <span ref={price} />
          </span>
        </Button>
      </div>
    </>
  );
}

/** What of the page is changed as the scene goes on, and only where it is another than before. */
function shownOn(page: HTMLElement, hall: HTMLElement, price: HTMLElement, locale: Locale) {
  const changed = <Value,>(write: (value: Value) => void) => {
    let last: Value | undefined;
    return (value: Value): void => {
      if (value !== last) write(value);
      last = value;
    };
  };
  // With another text in the same place the browser has only that to draw; with another node it works out the styles of the whole page.
  const digits = new Text();
  price.replaceChildren(digits);
  return {
    phase: changed((phase: string) => (page.dataset.scene = phase)),
    shake: changed((transform: string) => (page.style.transform = transform)),
    // In its place it is drawn anew: a layer that is kept for its motion stays as sharp as it was in its first size.
    glide: changed((transform: string) => Object.assign(hall.style, { transform, willChange: transform === "" ? "" : "transform" })),
    price: changed((coins: number) => (digits.data = formatNumber(locale, coins)))
  };
}

/** The hall on its way to its place, which begins at `left`, `top` of the panel. */
const glideOf = ({ x, y, by }: Glide, left: number, top: number): string => `translate(${x + (by - 1) * left}px, ${y + (by - 1) * top}px) scale(${by})`;

/** What the style sheet has to know of the time (founding.css): each phase, and when it ends. */
const PHASES = [["pays", 1], ["strikes", MOMENTS.lands + 0.1], ["lands", MOMENTS.name], ["named", MOMENTS.name + 0.7], ["stands", Infinity]] as const;
const phaseAt = (time: number): string => PHASES.find(([, ends]) => time < ends)![0];
