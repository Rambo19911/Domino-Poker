"use client";

import { crestFiles, type CrestDesign } from "@domino-poker/shared";
import { useId, useState, type KeyboardEvent } from "react";

import { choicesOf, PART_WORDS, PARTS, type Choice, type CrestPart } from "../../lib/teams/crestWords";
import type { PartProps } from "../../lib/teams/parts";
import { useDrawnCrest } from "../../lib/teams/useDrawnCrest";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { Points } from "./CrestPicture";

export interface CrestEditorProps extends Pick<PartProps<unknown>, "t" | "playClick"> {
  readonly design: CrestDesign;
  readonly onPick: (design: CrestDesign) => void;
  /** One part at a time, behind tabs. */
  readonly isPhone: boolean;
}

const TABS_BASE = "crest";

/** What a crest is chosen from: a row of pictures for each of its parts, drawn with what has been chosen by now. */
export function CrestEditor({ isPhone, ...props }: CrestEditorProps) {
  const { design, t, playClick } = props;
  const [part, setPart] = useState<CrestPart>("shield");
  if (!isPhone)
    return (
      <div className="tmParts">
        {PARTS.map((each) => (
          <Row key={each} part={each} {...props} />
        ))}
      </div>
    );
  const tabs = PARTS.filter((each) => !isWithoutUse(each, design)).map((id) => ({ id, label: t(PART_WORDS[id]) }));
  const turnTo = (next: CrestPart): void => {
    playClick();
    setPart(next);
  };
  return (
    <>
      <Tabs base={TABS_BASE} label={t("crest")} className="tmPartTabs" tabs={tabs} selected={part} onSelect={turnTo} />
      <div className="tmParts" id={panelId(TABS_BASE, part)} role="tabpanel" aria-labelledby={tabId(TABS_BASE, part)}>
        <Choices key={part} part={part} name={tabId(TABS_BASE, part)} {...props} />
      </div>
    </>
  );
}

/** A plain field has no pattern to give a colour to. */
const isWithoutUse = (part: CrestPart, { pattern }: CrestDesign): boolean => part === "accent" && pattern === "plain";

type PartOfEditor = Omit<CrestEditorProps, "isPhone"> & { readonly part: CrestPart };

function Row(props: PartOfEditor) {
  const nameId = useId();
  return (
    <div className="tmPart">
      <h4 id={nameId}>{props.t(PART_WORDS[props.part])}</h4>
      <Choices {...props} name={nameId} />
    </div>
  );
}

/** One of many: a single stop of the keyboard, whose arrows pick. `name`: the element with the name of the part. */
function Choices({ part, name, design, onPick, t, playClick }: PartOfEditor & { readonly name: string }) {
  const group = useId();
  const pick = (chosen: CrestDesign): void => {
    playClick();
    onPick(chosen);
  };
  return (
    <div className="tmChoices" data-part={part} role="radiogroup" aria-labelledby={name} onKeyDown={toOtherRow}>
      {choicesOf(part, design).map((choice) => {
        const words = t(choice.words);
        return (
          <label key={choice.id} title={words}>
            <input type="radio" className="srOnly" name={group} aria-label={words} checked={design[part] === choice.id} disabled={isWithoutUse(part, design)} onChange={() => pick(choice.design)} />
            <ChoicePicture part={part} choice={choice} />
          </label>
        );
      })}
    </div>
  );
}

/** Where there are several rows the keys up and down go from one to the other; by itself the browser takes them for left and right. */
function toOtherRow(event: KeyboardEvent<HTMLElement>): void {
  const rows = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (rows === undefined) return;
  const all = [...event.currentTarget.querySelectorAll("input")];
  const tops = all.map((one) => one.parentElement!.offsetTop);
  const inRow = tops.filter((top) => top === tops[0]).length;
  if (inRow === all.length) return;
  event.preventDefault();
  const next = all[all.indexOf(event.target as HTMLInputElement) + rows * inRow];
  next?.focus();
  next?.click();
}

/** Each figure is 160 points wide there: the row shows all of them at once, and the parts a crest is drawn from are far heavier. */
const figureAddress = (design: CrestDesign): string => `/assets/teams/crest/figures/${crestFiles(design).figure}.webp`;

/** What a choice looks like: only that of the crest which it changes. */
function ChoicePicture({ part, choice: { design } }: { readonly part: CrestPart; readonly choice: Choice }) {
  switch (part) {
    case "figure":
      return <img src={figureAddress(design)} alt="" draggable={false} />;
    case "ground":
    case "accent":
      // In a rim, or black and midnight would be lost on a dark ground.
      return <SmallCrest design={{ ...design, shield: "round", pattern: "plain", ground: design[part], frame: "gold" }} />;
    case "pattern":
      return <SmallCrest design={{ ...design, frame: ofMetal(design) }} />;
    case "shield":
      return <SmallCrest design={{ ...design, pattern: "plain", frame: ofMetal(design) }} />;
    case "frame":
      return <SmallCrest design={{ ...design, pattern: "plain" }} />;
  }
}

/** A laurel leaves too little room for the crest in it, where the crest is what one looks at. */
const ofMetal = ({ frame }: CrestDesign): CrestDesign["frame"] => (frame === "laurel" ? "gold" : frame);

/** A crest without its figure. What is not seen of it is always the same, or it would be drawn anew for nothing. */
function SmallCrest({ design }: { readonly design: CrestDesign }) {
  const shown: CrestDesign = { ...design, figure: "owl", accent: design.pattern === "plain" ? "black" : design.accent };
  return <Points image={useDrawnCrest(shown, { size: "small", without: "figure" })} />;
}
