import type { CSSProperties } from "react";

import { EDGE, FRONT, LIT, MIDDLE, SHEET, STONE, type Turn } from "../../lib/crystal/frozenCrest";
import { pieceStyle, type Piece } from "../../lib/crystal/sheet";
import { backColor } from "../../lib/store/shopArt";
import { wornCrestAddress } from "../../lib/teams/crestUrl";

const styles = (pieces: readonly Piece[]): readonly CSSProperties[] => pieces.map((piece) => pieceStyle(SHEET, piece, EDGE));
const [STONES, LIGHTS, FRONTS] = [STONE, LIT, FRONT].map(styles) as [readonly CSSProperties[], readonly CSSProperties[], readonly CSSProperties[]];
const COLOR = { "--back-color": backColor("reward.back.frozen-crest") } as CSSProperties;

/** What the player's team has, if they are in one: the stone is whole without a crest as well. */
type CrestCode = string | undefined;

/** One tile of the stone, standing: the stone, its light, the crest in it and the crystals before that. `isLight`: only what the light shows as it goes over. */
export function FrozenSlab({ piece, crest, turn = 0, isLight = false }: { readonly piece: number; readonly crest: CrestCode; readonly turn?: Turn; readonly isLight?: boolean }) {
  return (
    <span className="frozenSlab" data-piece={piece} data-turn={turn === 0 ? undefined : turn}>
      {isLight ? null : <i className="frozenStone" style={STONES[piece]} />}
      <i className="frozenCore" style={LIGHTS[piece]} />
      {crest === undefined ? null : <i className="frozenCrest" style={{ backgroundImage: `url(${wornCrestAddress(crest)})` }} />}
      <i className="frozenFront" style={FRONTS[piece]} />
    </span>
  );
}

/** A tile face down with this back, for `HiddenTile` and for a hand, whose tiles are pieces of one stone. */
export function FrozenTile({ turn, piece = MIDDLE, crest, style }: {
  readonly turn: Turn;
  readonly piece?: number | undefined;
  readonly crest: CrestCode;
  readonly style?: CSSProperties | undefined;
}) {
  return (
    <span className={`hiddenTile ${turn === 0 ? "hiddenVertical" : "hiddenHorizontal"} hiddenWithBack frozenTile`} data-piece={piece} style={{ ...style, ...COLOR }}>
      <FrozenSlab piece={piece} crest={crest} turn={turn} />
    </span>
  );
}
