import { CRYSTAL_BONUSES, CRYSTAL_LEVELS, FIRST_BONUS_LEVEL, TEAM_CONFIG } from "@domino-poker/shared";
import { Fragment, useEffect, useEffectEvent, useRef, useState, type CSSProperties, type RefObject } from "react";

import { forgetClips, loadClip } from "../../lib/live/clips";
import { still } from "../../lib/still";
import { FILMS } from "../../lib/teams/films";
import type { PartProps } from "../../lib/teams/parts";
import type { TeamTexts } from "../../lib/teams/texts";
import { formatNumber } from "../../lib/text/format";
import { Film, useFilmsSeen } from "../live/Film";
import { filmsPlay } from "../live/filmsPlay";

/** A number that goes with what is seen. */
interface Tally {
  /** So many ms after the first picture. */
  readonly at: (ms: number) => number;
  readonly before?: (t: TeamTexts) => string;
  readonly after?: string;
}

/** One of the advantages of a team. */
export interface Scene {
  readonly film: string;
  /** The last picture of the film. */
  readonly poster: string;
  /**
   * Where the picture lies, in hundredths of the show's width, so that what is in it stands beside the words: it is clear
   * at its edges. `middle`: where the middle of its things is, in hundredths of its own width.
   */
  readonly place: { readonly left: number; readonly wide: number; readonly middle: number };
  /** How it comes and goes: never as the scene before or after it. */
  readonly way: "fall" | "depth" | "whip" | "rise";
  /** The large words, the white line and the gold one parted by "|", and under them what they mean. */
  readonly words: (t: TeamTexts) => readonly [lines: string, more: string];
  readonly tally: Tally;
  /** When the first of the large words comes down, if later than in other scenes: until then the film does not show what they say. */
  readonly wordsFrom?: number;
}

/** How much of the way from one moment to the other has passed. */
const passed = (ms: number, from: number, to: number): number => Math.max(0, Math.min(1, (ms - from) / (to - from)));

/** The team stands on the highest step of the podium, so many ms after the first picture. */
const ON_TOP = 2_050;

/** What is told, in this order. A scene promises only what the game has. */
export const SCENES: readonly Scene[] = [
  {
    ...FILMS.crest,
    place: { left: 29.8, wide: 84, middle: 50 },
    way: "fall",
    words: (t) => [t("showCrest"), t("showCrestMore")],
    // The first tile of the ten lands after 375 ms, each other one 150 ms after the one before.
    tally: { at: (ms) => Math.max(0, Math.min(TEAM_CONFIG.maxMembers, Math.floor((ms - 375) / 150) + 1)), after: ` / ${TEAM_CONFIG.maxMembers}` }
  },
  {
    ...FILMS.bank,
    place: { left: -10, wide: 81, middle: 47 },
    way: "depth",
    words: (t) => [t("showBank"), t("showBankMore")],
    // Coins fall from the first of these moments to the second.
    tally: { at: (ms) => Math.round((25e6 * passed(ms, 700, 3_300) ** 1.25) / 1e5) * 1e5 }
  },
  {
    ...FILMS.crystal,
    place: { left: 23.5, wide: 96, middle: 50 },
    way: "whip",
    words: (t) => [t("showCrystal"), t("showCrystalMore")],
    // It grows from the first of these moments to the second.
    tally: { at: (ms) => Math.round(1 + (CRYSTAL_LEVELS.length - 1) * passed(ms, 125, 3_330)), before: (t) => `${t("showCrystalLevel")} ` }
  },
  {
    ...FILMS.bonuses,
    place: { left: -8.5, wide: 74, middle: 50 },
    way: "rise",
    words: (t) => [t("showBonuses"), t("showWornMore", { first: FIRST_BONUS_LEVEL })],
    // The tile strikes at the first of these moments, and at the second all crystals stand.
    tally: { at: (ms) => Math.round(CRYSTAL_BONUSES.length * passed(ms, 1_030, 1_900)) }
  },
  {
    ...FILMS.rank,
    place: { left: 23.5, wide: 96, middle: 50 },
    way: "whip",
    words: (t) => [t("showRank"), t("showBonusesMore")],
    // From the first of these moments to the second the team climbs to the highest step.
    tally: { at: (ms) => 12 - Math.floor(11 * passed(ms, 350, ON_TOP)), before: () => "# " },
    wordsFrom: ON_TOP
  }
];

/** So many signs of a title have room in one row at the smallest size it may have (team-show.css). A longer line takes two. */
const ROW = 18;

/** The signs in the longer row of a line. */
function signsInRow(line: string): number {
  if (line.length <= ROW) return line.length;
  const ways = [...line.matchAll(/ /gu)].map(({ index }) => Math.max(index, line.length - index - 1));
  return Math.min(line.length, ...ways);
}

/** How long a scene is, and how long it takes to leave. */
const SCENE_MS = 3_900;
const LEAVING_MS = 420;

interface TeamShowProps extends Pick<PartProps<unknown>, "t" | "locale" | "playClick"> {
  /** The id for its title. */
  readonly titleId: string;
  readonly scenes?: readonly Scene[];
}

/** What it is to be in a team: a presentation for who is in none. Its scenes go round, each a film with words of the page's own. */
export function TeamShow({ titleId, scenes = SCENES, t, locale, playClick }: TeamShowProps) {
  const place = useRef<HTMLDivElement>(null);
  const isOpen = useIsOpen(place);
  const isSeen = useFilmsSeen();
  const { round, turnTo, begin, end, leave } = useRound(scenes, !isSeen || still());
  const newest = round.at(-1)!;
  const longest = Math.max(...scenes.flatMap(({ words }) => words(t)[0].split("|").map(signsInRow)));
  return (
    <div ref={place} className="tmPresents">
      <h3 id={titleId}>{t("noTeamTitle")}</h3>
      <div className="tmShow" style={{ "--longest": longest } as CSSProperties}>
        {isOpen
          ? round.map((one) => (
              <SceneView
                key={one.run}
                showing={one}
                scene={scenes[one.at]!}
                t={t}
                locale={locale}
                onBegin={(moves) => begin(one.run, moves)}
                onEnd={() => end(one.run)}
                onLeft={() => leave(one.run)}
              />
            ))
          : null}
        {newest.moves ? <Streaks key={newest.run} isBack={isOnLeft(newest.at)} /> : null}
      </div>
      <div className="tmShowBars">
        {scenes.map(({ film, words }, nth) => (
          <button
            key={film}
            type="button"
            aria-label={words(t)[0].replace("|", " ")}
            aria-current={nth === newest.at}
            data-bar={barOf(nth, newest)}
            onClick={() => {
              playClick();
              turnTo(nth);
            }}
          >
            <i key={nth === newest.at ? newest.run : undefined} style={{ animationDuration: `${SCENE_MS}ms` }} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** What the bar of a scene shows while this one is seen, or comes. */
function barOf(nth: number, { at, stage, stands }: Showing): "passed" | "runs" | "comes" {
  if (nth !== at) return nth < at ? "passed" : "comes";
  if (stage === "coming") return "comes";
  return stands ? "passed" : "runs";
}

/** Whether all it lies in has come in. A film that began before that would have been seen by nobody. */
function useIsOpen(place: RefObject<HTMLElement | null>): boolean {
  const [isOpen, setIsOpen] = useState(() => !filmsPlay());
  useEffect(() => {
    const comesIn: Promise<Animation>[] = [];
    for (let around = place.current?.parentElement; around; around = around.parentElement) comesIn.push(...(around.getAnimations?.() ?? []).map(({ finished }) => finished));
    void Promise.allSettled(comesIn).then(() => setIsOpen(true));
  }, [place]);
  return isOpen;
}

// ---- round and round ----

/** One showing of a scene. */
interface Showing {
  /** Of its own for each: a scene that is shown again begins anew. */
  readonly run: number;
  /** Which scene it is. */
  readonly at: number;
  /** Nobody can look now: it lies still, and none comes after it. */
  readonly stands: boolean;
  readonly stage: "coming" | "on" | "leaving";
  /** Its film plays; without one it stands there as its last picture. */
  readonly moves: boolean;
}
/** The newest is the last. */
type Round = readonly Showing[];

/** The scene is asked for. What is on stays until it can begin. */
function turned(round: Round, at: number, stands: boolean): Round {
  const run = (round.at(-1)?.run ?? 0) + 1;
  return [...round.filter(({ stage }) => stage !== "coming"), { run, at, stands, stage: "coming", moves: false }];
}

/** Its picture is there: it takes the place of the one before, which leaves if it moved, and does not make way for itself. */
function begun(round: Round, run: number, moves: boolean): Round {
  const at = round.find((one) => one.run === run)?.at;
  return round.flatMap((one): Round => {
    if (one.run === run) return [{ ...one, stage: "on", moves }];
    if (one.stage !== "on") return [one];
    return one.moves && one.at !== at ? [{ ...one, stage: "leaving" }] : [];
  });
}

function useRound(scenes: readonly Scene[], stands: boolean) {
  const [round, setRound] = useState<Round>(() => turned([], 0, stands));
  const newest = round.at(-1)!;
  if (newest.stands !== stands) setRound(turned(round, newest.at, stands));

  const next = (newest.at + 1) % scenes.length;
  // On its way: what comes next, while the one before is seen; and the first, while the place for it opens.
  const { film, poster } = scenes[newest.stage === "on" ? next : newest.at]!;
  useEffect(() => {
    if (filmsPlay()) void loadClip(film);
    else new Image().src = poster;
  }, [film, poster]);
  useEffect(() => forgetClips, []);

  return {
    round,
    turnTo: (at: number) => setRound((now) => turned(now, at, stands)),
    begin: (run: number, moves: boolean) => setRound((now) => begun(now, run, moves)),
    end: (run: number) => setRound((now) => (now.at(-1)!.run === run ? turned(now, next, stands) : now)),
    leave: (run: number) => setRound((now) => now.filter((one) => one.run !== run))
  };
}

// ---- a scene ----

/** The picture stands on the right with the words on its left, and in every second scene the other way round. */
const isOnLeft = (at: number): boolean => at % 2 === 1;

/** When what comes down on the scene comes down, in ms after its first picture; a word is in its place some time later, and the picture feels it. */
const TALLY_AT = 140;
const WORDS_FROM = 360;
const WORD_AFTER_WORD = 105;
const SECOND_LINE = 90;
const MORE_FROM = 760;
const WORD_FALLS = 185;

/** The words of each line, and when each comes down. */
function timed(title: string, from = WORDS_FROM): readonly (readonly { readonly word: string; readonly ms: number }[])[] {
  let ms = from;
  return title.split("|").map((line, row) =>
    line.split(" ").map((word) => {
      const at = ms + SECOND_LINE * row;
      ms += WORD_AFTER_WORD;
      return { word, ms: at };
    })
  );
}

interface SceneViewProps extends Pick<TeamShowProps, "t" | "locale"> {
  readonly showing: Showing;
  readonly scene: Scene;
  readonly onBegin: (moves: boolean) => void;
  readonly onEnd: () => void;
  readonly onLeft: () => void;
}

function SceneView({ showing, scene, t, locale, onBegin, onEnd, onLeft }: SceneViewProps) {
  const { at, stands, stage, moves } = showing;
  const { left: from, wide, middle } = scene.place;
  const left = useEffectEvent(onLeft);
  useEffect(() => {
    if (stage !== "leaving") return undefined;
    const gone = setTimeout(left, LEAVING_MS);
    return () => clearTimeout(gone);
  }, [stage]);

  const [title, more] = scene.words(t);
  const lines = timed(title, scene.wordsFrom);
  const falls = lines.flat();
  const knocks = falls.map(({ ms }) => `tmKnock 200ms linear ${ms + WORD_FALLS}ms`).join();
  return (
    <div className="tmScene" data-stage={stage} data-way={scene.way} data-side={isOnLeft(at) ? "left" : "right"} data-moves={moves || undefined} data-stands={stands || undefined}>
      <div className="tmScenePicture" style={{ "--left": `${from}%`, "--wide": `${wide}%`, "--middle": `${middle}%` } as CSSProperties}>
        <div style={moves ? { animation: knocks } : undefined}>
          <Film src={scene.film} poster={scene.poster} lasts={SCENE_MS} stands={stands} onBegin={onBegin} onEnd={onEnd} />
        </div>
      </div>
      <div className="tmSceneWords">
        <p className="tmTally" style={after(TALLY_AT)} aria-hidden="true">
          <Counted tally={scene.tally} runs={stage === "on" && moves} isWhole={!moves} t={t} locale={locale} />
        </p>
        <p className="tmSceneLines">
          {lines.map((words, row) => (
            <span key={row} data-gold={row === 1 || undefined}>
              {words.map(({ word, ms }) => (
                <Fragment key={ms}>
                  <i style={after(ms)}>{word}</i>{" "}
                </Fragment>
              ))}
            </span>
          ))}
        </p>
        <p className="tmSceneMore" style={after(MORE_FROM + WORD_AFTER_WORD * falls.length)}>
          {more}
        </p>
      </div>
    </div>
  );
}

const after = (ms: number): CSSProperties => ({ "--at": `${ms}ms` }) as CSSProperties;

/** The number counts along with the film from the moment it `runs`. `isWhole`: there is no film, and it is what it comes to. */
function Counted({ tally, runs, isWhole, t, locale }: Pick<SceneViewProps, "t" | "locale"> & { readonly tally: Tally; readonly runs: boolean; readonly isWhole: boolean }) {
  const [counted, setCounted] = useState(() => tally.at(0));
  const sum = tally.at(Infinity);
  useEffect(() => {
    if (!runs) return undefined;
    const from = performance.now();
    let frame = 0;
    const count = (): void => {
      const now = tally.at(performance.now() - from);
      setCounted(now);
      if (now !== sum) frame = requestAnimationFrame(count);
    };
    frame = requestAnimationFrame(count);
    return () => cancelAnimationFrame(frame);
  }, [runs, tally, sum]);
  return (
    <>
      {tally.before?.(t)}
      <b>{formatNumber(locale, isWhole ? sum : counted)}</b>
      {tally.after}
    </>
  );
}

/** Streaks of gold that pass with every cut: how high each lies, how thick and how bright it is, and how long and when it passes. */
const STREAKS = [
  ["12%", "0.5%", 0.75, 360, 0],
  ["27%", "1.3%", 0.9, 300, 50],
  ["41%", "0.35%", 0.6, 420, 20],
  ["58%", "0.9%", 0.85, 320, 70],
  ["73%", "0.45%", 0.7, 400, 10],
  ["86%", "1.1%", 0.8, 340, 45]
] as const;

function Streaks({ isBack }: { readonly isBack: boolean }) {
  return (
    <div className="tmStreaks" data-back={isBack || undefined} aria-hidden="true">
      {STREAKS.map(([top, height, bright, ms, delay]) => (
        <i key={top} style={{ top, height, "--bright": bright, animationDuration: `${ms}ms`, animationDelay: `${delay}ms` } as CSSProperties} />
      ))}
    </div>
  );
}
