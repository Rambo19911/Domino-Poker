"use client";

import { FREE_REACTIONS, getStoreItem, reactionPack, STICKER_PACKS, type ReactionId } from "@domino-poker/shared";
import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from "react";

import { opensAt } from "../../lib/reactions/buttonPlaces";
import type { ReactionRefusal } from "../../lib/reactions/news";
import { reactionsShown } from "../../lib/reactions/shown";
import { stickerName } from "../../lib/reactions/stickers";
import { OwnedContext } from "../../lib/store/OwnedContext";
import { COIN_PICTURE, stickerPath } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { Countdown } from "../Countdown";
import { GlassSwitch } from "../GlassControls";
import { TableClock } from "../profile/TableClock";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Presence, PresenceContext } from "../usePresence";
import { ReactionPicture } from "./ReactionPicture";
import { giftProblemText } from "./GiftWindow";
import { useFeed, useGiftOrder, useReactions } from "./TableReactions";
import { secondsOf } from "./waiting";

type Reactions = NonNullable<ReturnType<typeof useReactions>>;

const PACKS = Object.entries(STICKER_PACKS);

/**
 * What the player can react with. It is no window of the game: nothing waits for it, the table
 * under it can be played, and it goes away at the first press anywhere else. Drawn in a table's
 * screen, over its stage: on a computer up from the player's seat, and never on the player's tiles.
 */
export function ReactionMenu() {
  const reactions = useReactions();
  return reactions === null ? null : <Menu reactions={reactions} />;
}

function Menu({ reactions }: { readonly reactions: Reactions }) {
  const { owned, load } = useContext(OwnedContext);
  const { isOpen, canReact } = reactions;
  const refusal = useFeed(reactions, (now) => now.refusal);
  const { problem } = useGiftOrder(reactions);
  const mustAsk = canReact && owned === null;
  useEffect(() => {
    if (mustAsk) void load();
  }, [mustAsk, load]);
  usePicturesReady();
  const notice = (): string | null => {
    if (!isOpen && refusal !== null) return refusalText(refusal, reactions.text);
    return problem === null || reactions.isGiving ? null : giftProblemText(problem, reactions.text);
  };
  const said = notice();
  const style = useOpensAt(isOpen || said !== null);
  return (
    <>
      {/* It is still there while it goes: the second press of a double one lands on it, and not on the table. */}
      <Presence open={isOpen}>
        <OpenMenu reactions={reactions} owned={owned} style={style} onForeign={() => void load()} />
      </Presence>
      {said === null ? null : <p className="reactionNotice glass" role="status" style={style}>{said}</p>}
    </>
  );
}

/** From where the button is in the window: on a computer (`styles/reactions.css`) the menu, and what is said without it, stand over the player's seat. */
function useOpensAt(isShown: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!isShown) return undefined;
    const measure = (): void => {
      const button = document.querySelector(".reactionButton");
      if (button === null) return;
      const { left, bottom } = opensAt(button.getBoundingClientRect());
      setStyle({ "--opens-left": `${left}px`, "--opens-bottom": `${bottom}px` } as CSSProperties);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [isShown]);
  return style;
}

function refusalText(refusal: ReactionRefusal, text: ShopTexts): string {
  return text(refusal === "not_playing" ? "reactionNotNow" : "reactionNotOwned");
}

function OpenMenu({ reactions, owned, style, onForeign }: { readonly reactions: Reactions; readonly owned: readonly string[] | null; readonly style: CSSProperties | undefined; readonly onForeign: () => void }) {
  const { labels, text, feed, line, clock, setOpen } = reactions;
  const status = useContext(PresenceContext);
  const [asked, setAsked] = useState<string | null>(null);
  const waits = useFeed(reactions, (now) => now.waitUntil !== null);
  const shown = reactionsShown.use();
  const { box, close, closeAndGoBack } = useAsPopover(setOpen);
  /** Until it is known what the player owns the server is asked by trying. */
  const isForeign = (pack: string): boolean => owned !== null && !owned.includes(pack);
  const packs = [...PACKS.filter(([pack]) => !isForeign(pack)), ...PACKS.filter(([pack]) => isForeign(pack))];

  const choose = (id: ReactionId): void => {
    const pack = reactionPack(id);
    if (pack !== undefined && isForeign(pack)) {
      setAsked(pack);
      onForeign();
    } else if (shown && !waits) {
      feed.react(id, line.send);
      closeAndGoBack();
    }
  };
  const choices = (ids: readonly ReactionId[], foreign = false): ReactNode =>
    ids.map((id) => (
      <button key={id} type="button" data-reaction={id} data-foreign={foreign || undefined} aria-label={stickerName(id)} aria-disabled={!foreign && (waits || !shown) || undefined} onClick={() => choose(id)}>
        <ReactionPicture id={id} />
      </button>
    ));

  return (
    <section ref={box} className="reactionMenu glass" data-frame="off" style={style} role="dialog" aria-label={text("reactions")} tabIndex={-1} data-state={status} data-off={!shown || undefined} data-waits={waits || undefined} onBlur={(event) => leftFor(event) && close()}>
      <header>
        <h2>{text("reactions")}</h2>
        <label>
          <span>{text("reactionsHide")}</span>
          <GlassSwitch checked={!shown} onChange={(event) => reactionsShown.set(!event.target.checked)} />
        </label>
        <IconButton size="sm" className="reactionMenuClose" label={labels.close} onClick={closeAndGoBack}>
          <CloseIcon />
        </IconButton>
      </header>
      <TableClock labels={labels} clock={clock} />
      <div className="reactionChoices">
        <div className="reactionRow" data-kind="emoji">{choices(FREE_REACTIONS)}</div>
        {packs.map(([pack, stickers]) => (
          <div key={pack} className="reactionRow">{choices(stickers, isForeign(pack))}</div>
        ))}
      </div>
      <Foot reactions={reactions} asked={asked !== null && isForeign(asked) ? asked : null} sellsMore={PACKS.some(([pack]) => isForeign(pack))} />
    </section>
  );
}

/** The one line of the menu that says something: what stands in the way now, or that there are more. */
function Foot({ reactions, asked, sellsMore }: { readonly reactions: Reactions; readonly asked: string | null; readonly sellsMore: boolean }) {
  const { text, locale } = reactions;
  const waitUntil = useFeed(reactions, (now) => now.waitUntil);
  const refusal = useFeed(reactions, (now) => now.refusal);
  const shown = reactionsShown.use();
  const item = asked === null ? undefined : getStoreItem(asked);
  if (item !== undefined) {
    return (
      <p role="status">
        <b>
          {item.name}
          <span className="reactionPrice">
            {formatNumber(locale, item.price)}
            <img src={COIN_PICTURE} alt="" draggable={false} />
          </span>
        </b>
        {text("reactionsWhere")}
      </p>
    );
  }
  if (!shown) return <p role="status">{text("reactionsHidden")}</p>;
  if (waitUntil !== null) return <p role="status"><Countdown until={waitUntil} now={Date.now}>{(left) => <>{text("reactionsWait", { seconds: secondsOf(left) })}</>}</Countdown></p>;
  if (refusal !== null) return <p role="status">{refusalText(refusal, text)}</p>;
  return sellsMore ? <p>{text("reactionsMore")}</p> : null;
}

/** The focus has gone to something else, such as a window that opened; not merely away with the button that held it. */
function leftFor({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>): boolean {
  return relatedTarget instanceof Element && !currentTarget.contains(relatedTarget) && relatedTarget.closest(".reactionButton") === null;
}

/** Takes the focus as it opens. A press outside closes it and still does what it does there; Escape closes it and gives the focus back. */
function useAsPopover(setOpen: (open: boolean) => void) {
  const box = useRef<HTMLElement>(null);
  const cameFrom = useRef<Element | null>(null);
  const close = (): void => setOpen(false);
  const closeAndGoBack = (): void => {
    setOpen(false);
    if (cameFrom.current instanceof HTMLElement) cameFrom.current.focus({ preventScroll: true });
  };
  const latest = useRef(closeAndGoBack);
  latest.current = closeAndGoBack;
  useLayoutEffect(() => {
    // Once: in development React runs this again a moment later, when the focus may already be elsewhere.
    if (cameFrom.current === null) {
      cameFrom.current = document.querySelector(".reactionButton");
      box.current?.focus({ preventScroll: true });
    }
    const onPress = ({ target }: PointerEvent): void => {
      if (target instanceof Element && !box.current?.contains(target) && target.closest(".reactionButton") === null) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") latest.current();
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [setOpen]);
  return { box, close, closeAndGoBack };
}

/** A bubble is gone in two and a half seconds: the stickers are fetched while nobody waits for them. */
function usePicturesReady(): void {
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const sticker of Object.values(STICKER_PACKS).flat()) new Image().src = stickerPath(sticker);
    }, 1_500);
    return () => clearTimeout(timer);
  }, []);
}
