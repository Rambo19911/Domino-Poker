"use client";

import { useEffect, useState, type CSSProperties } from "react";

import type { TableEmblem } from "./tableEmblem";

/** How long two emblems take to change places: the `transition` of their opacity in `sp-table.css`. */
const CROSSING_MS = 800;

/**
 * The emblem in the middle of a table. When it changes during a game (its host has left,
 * or wears another one now), the next picture is loaded first, and then one fades into the other.
 */
export function EmblemPicture({ emblem: { src, worn }, className, style }: { readonly emblem: TableEmblem; readonly className: string; readonly style?: CSSProperties }) {
  const [settled, setSettled] = useState<TableEmblem>({ src, worn });
  const [loaded, setLoaded] = useState<string | null>(null);
  const changes = src !== settled.src;
  const crossing = changes && loaded === src;
  useEffect(() => {
    if (!crossing) return undefined;
    const timer = window.setTimeout(() => setSettled({ src, worn }), CROSSING_MS);
    return () => window.clearTimeout(timer);
  }, [crossing, src, worn]);

  const picture = (shown: TableEmblem, seen: boolean) => (
    <img
      key={shown.src}
      className={className}
      src={shown.src}
      alt=""
      aria-hidden="true"
      data-worn={shown.worn || undefined}
      style={seen ? style : { ...style, opacity: 0 }}
      onLoad={() => setLoaded(shown.src)}
    />
  );
  return (
    <>
      {picture(settled, !crossing)}
      {changes ? picture({ src, worn }, crossing) : null}
    </>
  );
}
