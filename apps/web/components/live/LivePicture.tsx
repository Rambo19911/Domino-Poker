"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, type AnimationEvent, type CSSProperties } from "react";

import { loadChange, loadClip, picturesMove } from "../../lib/live/clips";

/** Something shown once. */
export interface Cue {
  /** Another key is another showing, of the same clip too. */
  readonly key: string;
  readonly clip: string;
  /** How long the clip is; four seconds without it. */
  readonly ms?: number;
}

interface PictureProps {
  readonly className?: string | undefined;
  /** What stands there until the moving picture has come, and for good where nothing may move. */
  readonly still: string;
  /** At rest: it goes round and round. */
  readonly loop: string;
  readonly cue?: Cue | null;
  readonly width?: number;
  readonly height?: number;
}

interface ClearProps extends PictureProps {
  /**
   * The pictures have a clear ground: what lies under a clip would be seen through it, so nothing is. `still` and `loop` may
   * change together with the cue: what stood there stays until the clip begins, and when it has ended, or does not come, the
   * new picture stands there. The place is `position: relative` and as large as the picture.
   */
  readonly clear: true;
  /** Of each cue once: the first picture of its clip is on the screen in the next frame. `moves`: false when it does not come, and the new picture simply stands there. */
  readonly onBegin?: (moves: boolean) => void;
  /** The clip is over, or nobody looks at it any more. Not told of one that another has begun over. */
  readonly onEnd?: () => void;
}

/** A clip that comes later than this after its moment is not shown. */
const LATE_MS = 700;
const CLIP_MS = 4_000;

/**
 * A picture that moves. Every clip begins and ends in the pose of the still picture, so one
 * goes over into the other unseen (only one on `clear` ground may end in a new picture); a browser
 * that does not know the clips' format (AVIF that moves) keeps the still one, and is shown no cue.
 */
export function LivePicture(props: ClearProps | (PictureProps & { readonly clear?: false })) {
  return props.clear ? <ClearPicture {...props} /> : <SolidPicture {...props} />;
}

const imageOf = ({ width, height }: PictureProps) => ({ alt: "", "aria-hidden": true, draggable: false, width, height }) as const;
const lengthOf = (ms: number) => ({ "--cue-ms": `${ms}ms` }) as CSSProperties;

function SolidPicture(props: PictureProps) {
  const { className, still, loop, cue = null } = props;
  const moving = useLoop(loop);
  const { playing, onAnimationEnd } = useCue(moving === null ? null : cue);
  const picture = imageOf(props);
  return (
    <>
      <img {...picture} className={className} src={moving ?? still} />
      {playing.map(({ key, url, ms }) => (
        <img {...picture} key={key} style={lengthOf(ms)} className={className === undefined ? "liveCue" : `${className} liveCue`} src={url} onAnimationEnd={(event) => onAnimationEnd(event, key)} />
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
  readonly ms: number;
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
  const ms = cue?.ms ?? CLIP_MS;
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
      setPlaying((now) => [...now, { key, url, ms }]);
    });
  }, [key, clip, ms]);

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

/** One of the pictures that lie on one another on clear ground. */
interface Layer {
  readonly key: string;
  readonly src: string;
}
interface Film extends Layer {
  readonly ms: number;
}
interface Scene {
  /** How many films there were: the picture under each is a new one. */
  readonly nth: number;
  readonly film: Film | null;
  /** What was seen when the film began. */
  readonly before: Layer | null;
}

/**
 * Only one of the three is seen at a time. All that will be needed is here before a film begins, and when each is seen stands in
 * the style sheet: the page can be busy the whole time, and still the film gives way to the new picture in time.
 */
function ClearPicture(props: ClearProps) {
  const { atRest, film, before } = useChange(props);
  const { className } = props;
  const picture = { ...imageOf(props), style: film === null ? undefined : lengthOf(film.ms) } as const;
  const named = (part: string): string => (className === undefined ? part : `${className} ${part}`);
  return (
    <>
      <img {...picture} key={atRest.key} className={film === null ? className : named("liveUnder")} src={atRest.src} />
      {film && <img {...picture} key={film.key} className={named("liveFilm")} src={film.src} />}
      {before && <img {...picture} key={before.key} className={named("liveBefore")} src={before.src} />}
    </>
  );
}

function useChange({ still, loop, cue = null, onBegin, onEnd }: ClearProps) {
  const [{ nth, film, before }, setScene] = useState<Scene>({ nth: 0, film: null, before: null });
  /** The last cue of which it is known whether its film is shown. */
  const [settled, setSettled] = useState<string | null>(null);
  const awaited = cue?.key === settled ? null : cue;
  const rest = useHeld(still, loop, awaited !== null);
  const moving = useLoop(rest.loop);
  // The loop waits for the end of the film: it is to begin at its first picture then, and one address has one clock.
  const atRest: Layer = { key: `rest-${nth}`, src: film === null && moving !== null ? moving : rest.still };

  useFilmOf(awaited, still, (key, next) => {
    setSettled(key);
    if (next !== null) setScene({ nth: nth + 1, film: next, before: film ?? atRest });
    onBegin?.(next !== null);
  });
  useEndOf(film, () => {
    setScene({ nth, film: null, before: null });
    onEnd?.();
  });
  return { atRest, film, before };
}

/** The picture to show: while it is held, the one from before. */
function useHeld(still: string, loop: string, isHeld: boolean): { readonly still: string; readonly loop: string } {
  const [shown, setShown] = useState({ still, loop });
  if (!isHeld && (shown.still !== still || shown.loop !== loop)) setShown({ still, loop });
  return shown;
}

/** Tells once for each cue what film it brings; null: none, it does not come, or not in time. */
function useFilmOf(awaited: Cue | null, still: string, onKnown: (key: string, film: Film | null) => void): void {
  const tell = useEffectEvent(onKnown);
  const { key, clip, ms = CLIP_MS }: Partial<Cue> = awaited ?? {};
  useEffect(() => {
    if (key === undefined || clip === undefined) return undefined;
    let isOpen = true;
    const come = (src: string | null): void => {
      if (isOpen) tell(key, src === null ? null : { key: `film-${key}`, src, ms });
      else if (src !== null) URL.revokeObjectURL(src);
      isOpen = false;
    };
    const late = setTimeout(come, LATE_MS, null);
    void loadChange(clip, still).then(come);
    return () => {
      isOpen = false;
      clearTimeout(late);
    };
  }, [key, clip, ms, still]);
}

/** Its time is over, or nobody looks any more. */
function useEndOf(film: Film | null, onEnd: () => void): void {
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    if (film === null) return undefined;
    const isOver = new AbortController();
    const finish = (): void => {
      if (isOver.signal.aborted) return;
      isOver.abort();
      end();
    };
    const over = setTimeout(finish, film.ms);
    document.addEventListener("visibilitychange", finish, { signal: isOver.signal });
    return () => {
      isOver.abort();
      clearTimeout(over);
      URL.revokeObjectURL(film.src);
    };
  }, [film]);
}
