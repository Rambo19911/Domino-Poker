"use client";

import { createContext, useContext, type ReactNode } from "react";

import { sizedAvatar } from "../../lib/auth/avatarUrl";
import { LivePicture, type Cue } from "./LivePicture";

/** How a face moves at a table. */
export interface LiveFace {
  readonly loop: string;
  readonly cue: Cue | null;
}

/** By the still picture of the face. */
const LiveFacesContext = createContext<ReadonlyMap<string, LiveFace>>(new Map());

/** Round a table where faces move: every avatar in it with one of these pictures shows the moving one. */
export function LiveFaces({ faces, children }: { readonly faces: ReadonlyMap<string, LiveFace>; readonly children: ReactNode }) {
  return <LiveFacesContext value={faces}>{children}</LiveFacesContext>;
}

/** The picture in an avatar's circle, `shownPx` wide. */
export function FacePicture({ src, className, shownPx }: { readonly src: string; readonly className: string | undefined; readonly shownPx: number }) {
  const live = useContext(LiveFacesContext).get(src);
  return live === undefined ? <img className={className} src={sizedAvatar(src, shownPx)} alt="" aria-hidden="true" /> : <LivePicture className={className} still={src} {...live} />;
}
