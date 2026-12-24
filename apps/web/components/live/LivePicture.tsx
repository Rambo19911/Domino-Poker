"use client";

import { useCallback, useEffect, useRef, useState, type AnimationEvent } from "react";

import { loadClip, picturesMove } from "../../lib/live/clips";

/** Something shown once. */
export interface Cue {
  /** Another key is another showing, of the same clip too. */
  readonly key: string;
  readonly clip: string;
}

interface LiveProps {
  readonly className?: string | undefined;
  /** What stands there until the moving picture has come, and for good where nothing may move. */
  readonly still: string;
  /** At rest: it goes round and round. */
  readonly loop: string;
  readonly cue?: Cue | null;
  readonly width?: number;
  readonly height?: number;
}

/** A clip that comes later than this after its moment is not shown. */
const LATE_MS = 700;

/**
 * A picture that moves. Every clip begins and ends in the pose of the still picture, so one
 * goes over into the other unseen; a browser that does not know the clips' format (AVIF that
 * moves) keeps the still one, and is shown no cue.
 */
export function LivePicture({ className, still, loop, cue = null, width, height }: LiveProps) {
  const moving = useLoop(loop);
  const { playing, onAnimationEnd } = useCue(moving === null ? null : cue);
  const picture = { alt: "", "aria-hidden": true, draggable: false, width, height } as const;
  return (
    <>
      <img {...picture} className={className} src={moving ?? still} />
      {playing.map(({ key, url }) => (
        <img {...picture} key={key} className={className === undefined ? "liveCue" : `${className} liveCue`} src={url} onAnimationEnd={(event) => onAnimationEnd(event, key)} />
      ))}
    </>
  );
}

/** The moving picture, once it has come. */
function useLoop(path: string): string | null {
  const [come, setCome] = useState<string | null>(null);
  useEffect(() => {
    if (!picturesMove()) return undefined;
    const image = new Image();
    image.onload = () => setCome(path);
    image.src = path;
    return () => {
      image.onload = null;
    };
  }, [path]);
  return come === path ? come : null;
}

interface Playing {
  readonly key: string;
  readonly url: string;
}

function useCue(cue: Cue | null) {
  const [playing, setPlaying] = useState<readonly Playing[]>([]);
  const urls = useRef(new Map<string, string>());
  /** Of its own for each showing: a cue that was given up must not come back with its file. */
  const latest = useRef<Cue | null>(null);

  const drop = useCallback((keys: readonly string[]): void => {
    for (const key of keys) {
      const url = urls.current.get(key);
      if (url !== undefined) URL.revokeObjectURL(url);
      urls.current.delete(key);
    }
    setPlaying((now) => now.filter(({ key }) => !keys.includes(key)));
  }, []);

  const key = cue?.key;
  const clip = cue?.clip;
  useEffect(() => {
    if (key === undefined || clip === undefined || key === latest.current?.key) return;
    const asking = { key, clip };
    latest.current = asking;
    const asked = performance.now();
    void loadClip(clip).then((blob) => {
      if (blob === null || latest.current !== asking || performance.now() - asked > LATE_MS) return;
      // An address of its own makes the clip begin at its first frame: one address has one clock.
      const url = URL.createObjectURL(blob);
      urls.current.set(key, url);
      setPlaying((now) => [...now, { key, url }]);
    });
  }, [key, clip]);

  useEffect(() => {
    const made = urls.current;
    return () => {
      latest.current = null;
      for (const url of made.values()) URL.revokeObjectURL(url);
      made.clear();
    };
  }, []);

  const onAnimationEnd = ({ animationName }: AnimationEvent, ended: string): void => {
    if (animationName === "liveCueOut") drop([ended]);
    // Fully there: what it came in over is not seen any more.
    if (animationName === "liveCueIn") drop([...urls.current.keys()].slice(0, [...urls.current.keys()].indexOf(ended)));
  };
  return { playing, onAnimationEnd };
}
