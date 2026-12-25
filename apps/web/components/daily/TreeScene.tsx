import type { TreeView } from "@domino-poker/shared";
import type { CSSProperties } from "react";

import type { Locale } from "../../lib/i18n";
import { formatNumber } from "../../lib/text/format";
import { ACORN, hangingFruit, treePicture, TREES } from "../../lib/tree/treeArt";
import { FALL_MS, NEXT_FALL_MS, type TreeNow } from "../../lib/tree/useTreeActions";

/** The height at which the shadow on the ground has its full width. */
const FULL_HEIGHT = TREES[5].height;
const ACORN_SHADOW = 0.4;

const falling = (nth: number): CSSProperties => ({ animationDuration: `${FALL_MS}ms`, animationDelay: `${nth * NEXT_FALL_MS}ms` });
const percent = (part: number): string => `${part * 100}%`;

/** The tree, or the acorn before it, with the fruit that waits. A fruit does what the button Collect does. Its other words are beside it (`TreeTab`). */
export function TreeScene({
  tree: { step, waiting },
  motion,
  collectWords,
  locale,
  onCollect
}: {
  readonly tree: TreeView;
  readonly motion: TreeNow["motion"];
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
        <div className="treeBox" data-motion={motion ?? undefined}>
          <img {...treePicture(picture)} alt="" style={{ height }} />
          {stands &&
            hangingFruit(stands, waiting).map(({ day, coins, place: [left, top] }, nth) => (
              <button
                key={day}
                className="treeFruit"
                type="button"
                aria-label={collectWords}
                style={{ left: percent(left), top: percent(top), width: stands.fruit, ...(motion === "falls" ? falling(nth) : {}) }}
                onClick={onCollect}
              >
                <img {...treePicture("fruit")} alt="" />
                <span>{formatNumber(locale, coins)}</span>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
