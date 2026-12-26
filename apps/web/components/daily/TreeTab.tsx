"use client";

import type { TreeView } from "@domino-poker/shared";
import { useState, type ComponentProps } from "react";

import type { Locale } from "../../lib/i18n";
import { countdownClock, formatNumber } from "../../lib/text/format";
import { treeTexts } from "../../lib/tree/texts";
import { treePicture } from "../../lib/tree/treeArt";
import { askWords, fruitLine, growButton, headWords, ruleWords, stepRows, type StepRow } from "../../lib/tree/treeView";
import { useTreeActions, type TreeNow, type TreePress } from "../../lib/tree/useTreeActions";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Countdown } from "../Countdown";
import { Decor } from "../decor/Decor";
import { Button } from "../ui/Button";
import { TreeScene } from "./TreeScene";

/** On a phone the answers lie where the question was opened: a double tap must not buy a step unread. */
const NO_ANSWER_MS = 400;

/** The Domino Tree in the window of daily rewards. */
export function LiveTreeTab({
  audio,
  locale,
  balance,
  ...server
}: Parameters<typeof useTreeActions>[0] & Pick<ComponentProps<typeof TreeTab>, "locale" | "balance"> & { readonly audio: Pick<AudioSettings, "play"> }) {
  const { now, tree, press } = useTreeActions(server);
  const onPress = (does: TreePress): void => {
    audio.play("uiClick");
    press(does);
  };
  return <TreeTab locale={locale} tree={tree} balance={balance} {...now} onPress={onPress} />;
}

/** The tree and its words at one moment. */
export function TreeTab({
  locale,
  tree,
  balance,
  phase = "still",
  asking = false,
  motion = null,
  paid = null,
  onPress
}: {
  readonly locale: Locale;
  readonly tree: TreeView;
  /** The account's coins. */
  readonly balance: number;
  readonly onPress: (does: TreePress) => void;
} & { readonly [Part in keyof TreeNow]?: TreeNow[Part] | undefined }) {
  const fruit = fruitLine(tree, locale);
  return (
    <div className="scenePane treePane">
      <TreeScene tree={tree} motion={motion} collectWords={fruit?.words ?? ""} locale={locale} onCollect={() => onPress("collect")} />
      <div className="dailySide">
        <div className="sideResult" data-failed={phase === "failed" || undefined} data-prize={paid !== null || undefined} role="status">
          {paid === null ? headWords(tree, phase, locale) : <Paid coins={paid} locale={locale} />}
        </div>
        <p>{ruleWords(tree, locale)}</p>
        {fruit === null ? null : (
          <div className="fruitLine">
            {fruit.collects ? (
              <Button className="dailyMainButton" loading={asking && phase !== "asked"} onClick={() => onPress("collect")}>
                {fruit.words}
              </Button>
            ) : (
              <p>{fruit.words}</p>
            )}
          </div>
        )}
        <Growing tree={tree} balance={balance} asked={phase === "asked"} asking={asking} collects={fruit?.collects === true} locale={locale} onPress={onPress} />
      </div>
      <Decor place="dailyTree" full={tree.step === 5} />
      <Decor place="dailyTreeFoot" full={false} />
    </div>
  );
}

function Paid({ coins, locale }: { readonly coins: number; readonly locale: Locale }) {
  return (
    <>
      <img src="/assets/coins/spinRight-32.gif" alt="" />
      <span>+{formatNumber(locale, coins)}</span>
    </>
  );
}

/** The steps with the button for the next one, or the question over them: they keep their room, so that nothing beside them moves. */
function Growing({
  tree,
  balance,
  asked,
  asking,
  collects,
  locale,
  onPress
}: {
  readonly tree: TreeView;
  readonly balance: number;
  readonly asked: boolean;
  readonly asking: boolean;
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
      {asks ? <Question tree={tree} asking={asking} locale={locale} onPress={onPress} /> : null}
    </div>
  );
}

const intoView = (question: HTMLElement | null): void => question?.scrollIntoView({ block: "nearest" });

/** In a low window its answers can be below the edge, and no scrollbar would tell: they are brought into view as it opens. */
function Question({ tree, asking, locale, onPress }: { readonly tree: TreeView; readonly asking: boolean; readonly locale: Locale; readonly onPress: (does: TreePress) => void }) {
  const t = treeTexts(locale);
  const [openedAt] = useState(() => performance.now());
  const answer = (does: TreePress): void => {
    if (performance.now() - openedAt >= NO_ANSWER_MS) onPress(does);
  };
  return (
    <div ref={intoView} className="treeAsk">
      <p>{askWords(tree, locale)}</p>
      <div>
        <Button variant="secondary" disabled={asking} onClick={() => answer("no")}>
          {t("treeAskNo")}
        </Button>
        <Button loading={asking} onClick={() => answer("grow")}>
          {t("treeAskYes")}
        </Button>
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
