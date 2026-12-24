"use client";

import { WHEEL_FIELDS, WHEEL_RING } from "@domino-poker/shared";
import { useEffect, type CSSProperties } from "react";

import { dailyTexts } from "../../lib/daily/texts";
import { useTurning } from "../../lib/daily/useSpin";
import { wheelPicture } from "../../lib/daily/wheelArt";
import { degreesOfField, type WheelAngles, type WheelTurn } from "../../lib/daily/wheelMotion";
import type { WheelPlace } from "../../lib/daily/wheelView";
import type { Locale } from "../../lib/i18n";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { formatNumber } from "../../lib/text/format";
import type { TileChoice } from "../../lib/tileLook";
import { ClassicTile } from "../classic/ClassicTile";

const TOP_PRIZE = Math.max(...WHEEL_RING);

type Field = (typeof WHEEL_FIELDS)[number];

/** Painted gold on the disc: light words can not be read on it. */
const GOLD: readonly Field["id"][] = ["00", "11"];

const turned = (degrees: number): CSSProperties => ({ transform: `rotate(${degrees}deg)` });

/** The wheel, or its ring, as it stands or turns. Its words are beside it for a screen reader (`WheelTab`). */
export function WheelScene({
  place: { ring, field },
  angles,
  turn,
  opens,
  locale,
  look
}: {
  readonly place: WheelPlace;
  /** Where the wheel and the ring stand; while they turn, where they will. */
  readonly angles: WheelAngles;
  readonly turn: WheelTurn | undefined;
  /** The ring comes out of the hub, over the disc. */
  readonly opens: boolean;
  readonly locale: Locale;
  readonly look: TileChoice | undefined;
}) {
  const parts = useTurning(turn);
  // The picture is there when the ring opens.
  useEffect(() => {
    new Image().src = wheelPicture("ring");
  }, []);
  const shade = field === null ? null : <div className="wheelShade" style={turned(field * degreesOfField(ring))} />;
  return (
    <div className="dailyScene" aria-hidden="true">
      <div className="sceneStage" data-ring={ring || undefined}>
        {ring && !opens ? null : (
          <div ref={parts.wheel} className="wheelTurn" data-leaves={opens || undefined} style={turned(angles.wheel)}>
            <DiscFields locale={locale} look={look} />
            {shade}
          </div>
        )}
        {ring ? (
          <div ref={parts.ring} className="wheelTurn" data-ring="" data-opens={opens || undefined} style={turned(angles.ring)}>
            <RingFields locale={locale} />
            {shade}
          </div>
        ) : null}
        {/* A peg stands on every border of the disc, so the rim turns with it and not with the ring. */}
        <img ref={parts.rim} className="wheelRim" src={wheelPicture("rim")} alt="" style={turned(angles.wheel)} />
        <img className="wheelHub" src={wheelPicture("hub")} alt="" />
        <img ref={parts.pointer} className="wheelPointer" src={wheelPicture("pointer")} alt="" />
      </div>
    </div>
  );
}

function DiscFields({ locale, look }: { readonly locale: Locale; readonly look: TileChoice | undefined }) {
  return (
    <>
      <img className="wheelDisc" src={wheelPicture("disc")} alt="" />
      {WHEEL_FIELDS.map((field, nth) => (
        <div key={field.id} className="wheelPrize" data-gold={GOLD.includes(field.id) || undefined} style={turned(nth * degreesOfField(false))}>
          <span className="prizeWords">{fieldWords(field, locale)}</span>
          <FieldPicture field={field} look={look} size={38} />
        </div>
      ))}
    </>
  );
}

function RingFields({ locale }: { readonly locale: Locale }) {
  return (
    <>
      <img className="wheelRing" src={wheelPicture("ring")} alt="" />
      {WHEEL_RING.map((coins, nth) => (
        <div key={nth} className="wheelPrize" data-top={coins === TOP_PRIZE || undefined} style={turned(nth * degreesOfField(true))}>
          <span className="prizeWords">{formatNumber(locale, coins)}</span>
        </div>
      ))}
    </>
  );
}

/** What a field pays; 0-0 has the name of the ring. */
export function fieldWords({ kind, coins }: Field, locale: Locale): string {
  return kind === "ring" ? dailyTexts(locale)("wheelRing") : formatNumber(locale, coins);
}

/** A field's tile, in the look its player has bought, or its picture. `size`: the short side of a tile. */
export function FieldPicture({ field: { id }, look, size }: { readonly field: Field; readonly look: TileChoice | undefined; readonly size?: number }) {
  switch (id) {
    case "respin":
    case "chest":
      return <img data-art={id} src={wheelPicture(id)} alt="" />;
    case "plain1000":
    case "plain2000":
      return <img data-art="coin" src={COIN_PICTURE} alt="" />;
    default:
      return <ClassicTile first={Number(id[0])} second={Number(id[1])} look={look} {...(size === undefined ? {} : { size })} />;
  }
}
