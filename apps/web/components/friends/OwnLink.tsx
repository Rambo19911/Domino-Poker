"use client";

import { INVITE_COINS } from "@domino-poker/shared";
import type { ReactNode } from "react";

import { ownLink } from "../../lib/friends/ownLink";
import type { FriendTexts } from "../../lib/friends/texts";
import { useAreCoinsPromised } from "../../lib/friends/useAreCoinsPromised";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import { SHARING_IMAGES, SITE_NAME } from "../../lib/site";
import { formatNumber } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CoinGif } from "../CoinGif";
import { ShareSign } from "../share/ShareButton";
import { ShareLink } from "../share/ShareLink";
import { ShareWindow } from "../share/ShareWindow";
import { useShare } from "../share/useShare";
import type { Shared } from "../share/ways";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";

export interface OwnLinkProps {
  /** Null: not known yet. Its place is kept, so that nothing moves as it comes. */
  readonly code: string | null;
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly words: FriendTexts;
  /** Under what it brings: who has come by it, and how far they are. */
  readonly invited?: ReactNode;
}

/** What is given on with the own link. */
export const ownShared = (code: string | null, words: FriendTexts): Shared => ({ sentence: words("previewFriend"), address: ownLink(code ?? "") });

/** What a press that gives the own link on opens where there is no list of apps. It goes beside the dialog of the button, not into it. */
export function OwnLinkWindow({ isOpen, code, audio, labels, words, onClose }: Omit<OwnLinkProps, "locale"> & { readonly isOpen: boolean; readonly onClose: () => void }) {
  return (
    <Presence open={isOpen}>
      <ShareWindow
        {...ownShared(code, words)}
        addressName={words("ownLink")}
        labels={labels}
        audio={audio}
        title={words("shareOwn")}
        image={SHARING_IMAGES.friend}
        note={words("previewAbout", { game: SITE_NAME })}
        onClose={onClose}
      />
    </Presence>
  );
}

/**
 * The player's own link with the ways to give it on, and what it brings to both. A phone has one button, for its own
 * list of apps. `window`: what that opens without one.
 */
export function useOwnLink({ code, audio, labels, locale, words, invited }: OwnLinkProps): { readonly part: ReactNode; readonly window: ReactNode } {
  const isPhone = useIsPhonePortrait();
  const hasCoins = useAreCoinsPromised();
  const { share, isOpen, close } = useShare();
  const shared = ownShared(code, words);
  // Beside the longest "Copy" there is room for this much, and the code is at the end.
  const written = shared.address.replace("https://", "");
  const playClick = (): void => audio.play("uiClick");
  const part = (
    <section className="ownLink">
      {isPhone ? null : (
        <>
          <div className="ownLinkPicture">
            <img src={SHARING_IMAGES.table.path} width={SHARING_IMAGES.table.width} height={SHARING_IMAGES.table.height} alt="" draggable={false} />
          </div>
          <h3>{words("inviteFriend")}</h3>
        </>
      )}
      <div className="ownLinkWays" inert={code === null}>
        {isPhone ? (
          <div className="shareAddress">
            <input readOnly value={written} aria-label={words("ownLink")} onFocus={(event) => event.currentTarget.select()} />
            <Button
              onClick={() => {
                playClick();
                share(shared);
              }}
            >
              <ShareSign />
              {words("share")}
            </Button>
          </div>
        ) : (
          <ShareLink {...shared} addressName={words("ownLink")} labels={labels} written={written} playClick={playClick} />
        )}
      </div>
      {hasCoins ? (
        <p className="ownLinkCoins">
          <Coins said={(coins) => words("youGet", { coins })} count={INVITE_COINS.inviter} locale={locale} />
          <Coins said={(coins) => words("friendGets", { coins })} count={INVITE_COINS.joined + INVITE_COINS.played} locale={locale} />
        </p>
      ) : null}
      {invited}
    </section>
  );
  return { part, window: <OwnLinkWindow isOpen={isOpen} code={code} audio={audio} labels={labels} words={words} onClose={close} /> };
}

const COINS = "\u0000";

/** A sentence with coins in it: the coin and its number are drawn where the language has them. */
export function Coins({ said, count, locale }: { readonly said: (coins: string) => string; readonly count: number; readonly locale: Locale }) {
  const [before, after] = said(COINS).split(COINS);
  return (
    <span>
      {before === "" ? null : <span>{before}</span>}
      <CoinGif />
      <b>{formatNumber(locale, count)}</b>
      {after === "" ? null : <span>{after}</span>}
    </span>
  );
}
