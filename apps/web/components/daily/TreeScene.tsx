import type { TreeView } from "@domino-poker/shared";
import type { CSSProperties } from "react";

import type { Locale } from "../../lib/i18n";
import { formatNumber } from "../../lib/text/format";
import { ACORN, hangingFruit, treePicture, TREES } from "../../lib/tree/treeArt";

/** The height at which the shadow on the ground has its full width. */
const FULL_HEIGHT = TREES[5].height;
const ACORN_SHADOW = 0.4;

const percent = (part: number): string => `${part * 100}%`;

/** The tree, or the acorn before it, with the fruit that waits. A fruit does what the button Collect does. Its other words are beside it (`TreeTab`). */
export function TreeScene({
  tree: { step, waiting },
  collectWords,
  locale,
  onCollect
}: {
  readonly tree: TreeView;
  /** What the button says. */
  readonly collectWords: string;
  readonly locale: Locale;
  readonly onCollect: () => void;
}) {
  const stands = step === 0 ? undefined : TREES[step];
  const { picture, height } = stands ?? ACORN;
  return (
    <div className="dailyScene">
      <div className="sceneStage">
        <div className="treeGround" style={{ "--ground": stands ? height / FULL_HEIGHT : ACORN_SHADOW } as CSSProperties} />
        <div className="treeBox">
          <img {...treePicture(picture)} alt="" style={{ height }} />
          {stands &&
            hangingFruit(stands, waiting).map(({ day, coins, place: [left, top] }) => (
              <button key={day} className="treeFruit" type="button" aria-label={collectWords} style={{ left: percent(left), top: percent(top), width: stands.fruit }} onClick={onCollect}>
                <img {...treePicture("fruit")} alt="" />
                <span>{formatNumber(locale, coins)}</span>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
