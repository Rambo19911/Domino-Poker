"use client";

import type { SharingImage } from "../../lib/site";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { TitledDialog } from "../TitledDialog";
import { ShareLink, type ShareLinkProps } from "./ShareLink";

export interface ShareWindowProps extends Omit<ShareLinkProps, "playClick"> {
  readonly audio: Pick<AudioSettings, "play">;
  readonly title: string;
  /** What a messenger shows of the link. */
  readonly image: SharingImage;
  /** A line under the sentence. */
  readonly note: string;
  readonly onClose: () => void;
}

/** A link as whoever gets it will see it, and the ways to give it on. */
export function ShareWindow({ audio, title, image, note, onClose, ...link }: ShareWindowProps) {
  return (
    <TitledDialog audio={audio} labels={link.labels} titleId="share-title" icon={null} title={title} className="shareDialog" onClose={onClose}>
      <figure className="sharePreview">
        <img src={image.path} width={image.width} height={image.height} alt="" draggable={false} />
        <figcaption>
          <b>{link.sentence}</b>
          <span>{note}</span>
        </figcaption>
      </figure>
      <ShareLink {...link} playClick={() => audio.play("uiClick")} />
    </TitledDialog>
  );
}
