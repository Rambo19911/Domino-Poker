"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { CrestHologram } from "../../components/crystal/CrestHologram";
import { useWornCrest } from "../teams/useWornCrest";
import { isCrestHologram } from "./shopArt";
import type { RoundSeen, TableEmblem } from "./tableEmblem";

/** How long two emblems take to change places: the `transition` of their opacity in `sp-table.css`. */
const CROSSING_MS = 800;

/** What is seen of an emblem: two with one name look the same. */
interface Look {
  readonly name: string;
  readonly src: string;
  readonly worn: boolean;
  readonly isHologram: boolean;
  /** The code of the crest in it. */
  readonly crest: string | null;
}

interface EmblemPictureProps {
  readonly emblem: TableEmblem;
  readonly className: string;
  readonly style?: CSSProperties;
  /** What of the round an emblem that answers the table is told; missing where no round is played. */
  readonly round?: RoundSeen;
  /** It is shown as a table shows it when that opens. */
  readonly opens?: boolean;
}

/**
 * The emblem in the middle of a table. When it changes during a game (its host has left,
 * or wears another one now), the next picture is loaded first, and then one fades into the other.
 */
export function EmblemPicture({ emblem, className, style, round, opens }: EmblemPictureProps) {
  const look = useLook(emblem);
  const [settled, setSettled] = useState(look);
  const [loaded, setLoaded] = useState<string | null>(null);
  const { name, src, worn, isHologram, crest } = look;
  const changes = name !== settled.name;
  const crossing = changes && loaded === name;
  useEffect(() => {
    if (!crossing) return undefined;
    const timer = window.setTimeout(() => setSettled({ name, src, worn, isHologram, crest }), CROSSING_MS);
    return () => window.clearTimeout(timer);
  }, [crossing, name, src, worn, isHologram, crest]);

  const picture = (shown: Look, seen: boolean) => {
    const onHere = (): void => setLoaded(shown.name);
    const placed = seen ? style : { ...style, opacity: 0 };
    if (shown.isHologram) return <CrestHologram key={shown.name} crest={shown.crest} className={className} style={placed} round={round} opens={opens} onHere={onHere} />;
    return <img key={shown.name} className={className} src={shown.src} alt="" aria-hidden="true" data-worn={shown.worn || undefined} style={placed} onLoad={onHere} />;
  };
  return (
    <>
      {picture(settled, !crossing)}
      {changes ? picture(look, crossing) : null}
    </>
  );
}

function useLook({ src, worn, item, crest: wornCrest }: TableEmblem): Look {
  const crest = useWornCrest(wornCrest && { crest: wornCrest })?.code ?? null;
  return { name: crest === null ? src : `${src} ${crest}`, src, worn, isHologram: isCrestHologram(item), crest };
}
