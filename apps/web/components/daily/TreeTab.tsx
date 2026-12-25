"use client";

import type { TreeView } from "@domino-poker/shared";
import { useState } from "react";

import type { Locale } from "../../lib/i18n";
import { countdownClock } from "../../lib/text/format";
import { treeTexts } from "../../lib/tree/texts";
import { treePicture } from "../../lib/tree/treeArt";
import { askWords, fruitLine, growButton, headWords, ruleWords, stepRows, type StepRow, type TreePhase } from "../../lib/tree/treeView";
import { Countdown } from "../Countdown";
import { Button } from "../ui/Button";
import { TreeScene } from "./TreeScene";

/** What a button of the tree does. `ask` and `no` open and close the question before a step is bought, `grow` buys it. */
export type TreePress = "collect" | "ask" | "no" | "grow";

/** On a phone the answers lie where the question was opened: a double tap must not buy a step unread. */
const NO_ANSWER_MS = 400;

/** The Domino Tree in the window of daily rewards, at one moment. */
export function TreeTab({
  locale,
  tree,
  balance,
  phase = "still",
  onPress
}: {
  readonly locale: Locale;
  readonly tree: TreeView;
  /** The account's coins. */
  readonly balance: number;
  readonly phase?: TreePhase | undefined;
  readonly onPress: (does: TreePress) => void;
}) {
  const fruit = fruitLine(tree, locale);
  return (
    <div className="scenePane treePane">
      <TreeScene tree={tree} collectWords={fruit?.words ?? ""} locale={locale} onCollect={() => onPress("collect")} />
      <div className="dailySide">
        <div className="sideResult" data-failed={phase === "failed" || undefined} role="status">
          {headWords(tree, phase, locale)}
        </div>
        <p>{ruleWords(tree, locale)}</p>
        {fruit === null ? null : (
          <div className="fruitLine">
            {fruit.collects ? (
              <Button className="dailyMainButton" onClick={() => onPress("collect")}>
                {fruit.words}
              </Button>
            ) : (
              <p>{fruit.words}</p>
            )}
          </div>
        )}
        <Growing tree={tree} balance={balance} asked={phase === "asked"} collects={fruit?.collects === true} locale={locale} onPress={onPress} />
      </div>
    </div>
  );
}

/** The steps with the button for the next one, or the question over them: they keep their room, so that nothing beside them moves. */
function Growing({
  tree,
  balance,
  asked,
  collects,
  locale,
  onPress
}: {
  readonly tree: TreeView;
  readonly balance: number;
  readonly asked: boolean;
  /** There is fruit to collect: that button comes first. */
  readonly collects: boolean;
  readonly locale: Locale;
  readonly onPress: (does: TreePress) => void;
}) {
  const t = treeTexts(locale);
  const grow = growButton(tree, balance, locale);
  const asks = asked && grow?.ready === true;
  return (
    <div className="treeGrowing">
      <div className="treeWay" style={asks ? { visibility: "hidden" } : undefined}>
        <ul className="treeSteps">
          {stepRows(tree, locale).map((row) => (
            <Step key={row.step} row={row} />
          ))}
        </ul>
        {grow === null ? (
          <p>{t("treeFull")}</p>
        ) : (
          <Button className="dailyMainButton" variant={grow.ready && !collects ? "primary" : "secondary"} disabled={!grow.ready} onClick={() => onPress("ask")}>
            {grow.label}
          </Button>
        )}
      </div>
      {asks ? <Question tree={tree} locale={locale} onPress={onPress} /> : null}
    </div>
  );
}

function Question({ tree, locale, onPress }: { readonly tree: TreeView; readonly locale: Locale; readonly onPress: (does: TreePress) => void }) {
  const t = treeTexts(locale);
  const [openedAt] = useState(() => performance.now());
  const answer = (does: TreePress): void => {
    if (performance.now() - openedAt >= NO_ANSWER_MS) onPress(does);
  };
  return (
    <div className="treeAsk">
      <p>{askWords(tree, locale)}</p>
      <div>
        <Button variant="secondary" onClick={() => answer("no")}>
          {t("treeAskNo")}
        </Button>
        <Button onClick={() => answer("grow")}>{t("treeAskYes")}</Button>
      </div>
    </div>
  );
}

function Step({ row: { step, state, name, needs, perDay, mark, payback } }: { readonly row: StepRow }) {
  return (
    <li data-state={state}>
      <img {...treePicture(`step-${step}`)} alt="" style={{ height: 20 + step * 6 }} />
      <div>
        <div>
          <span>
            <b>{name}</b>
            {needs === null ? null : <small>{needs}</small>}
          </span>
          <span className="stepMark">{mark}</span>
        </div>
        <div>
          <small>{perDay}</small>
          {payback === null ? null : <small>{payback}</small>}
        </div>
      </div>
    </li>
  );
}

/** The window's last line: when the next day begins, and with it the next fruit. */
export function TreeFoot({ locale, resetAt }: { readonly locale: Locale; readonly resetAt: number }) {
  return (
    <Countdown until={resetAt} now={Date.now}>
      {(parts) => treeTexts(locale)("treeReset", { time: countdownClock(parts) })}
    </Countdown>
  );
}
