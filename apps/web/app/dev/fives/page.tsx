"use client";

import { fives, FIVES_CONFIG, type BotLevel, type Tile } from "@domino-poker/core/classic";
import { chargedTile, tileEquals } from "@domino-poker/core";
import { avatarFilePath, type SoloGameStarted } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import { sortedHand } from "../../../components/classic/ClassicMySeat";
import { ClassicScreen } from "../../../components/classic/ClassicScreen";
import { ClassicSetupDialog } from "../../../components/classic/ClassicSetupDialog";
import { MatchResult, TableContent, TableShell, useTablePlaces } from "../../../components/classic/ClassicTable";
import { AUTH_TOKEN_STORAGE_KEY } from "../../../lib/auth/useAuthUser";
import { namesOf, placesOf } from "../../../lib/classic/scene";
import { askForMatch } from "../../../lib/classic/soloRecord";
import { spSeats } from "../../../lib/classic/spView";
import { FIVES_DESKTOP } from "../../../lib/classic/tableLayout";
import { fivesTapOutcome } from "../../../lib/classic/tap";
import { classicTexts } from "../../../lib/classic/texts";
import { FIVES_TABLE_EMBLEM_SRC, fivesVerdictOf, type FivesScene } from "../../../lib/fives/scene";
import { fivesTexts } from "../../../lib/fives/texts";
import { reachedWords } from "../../../lib/fives/words";
import { getAppStrings, locales, type Locale } from "../../../lib/i18n";
import { readLocalStorage } from "../../../lib/safeStorage";
import { PLAIN_BOTS } from "../../../lib/seatLooks";
import { tableEmblem } from "../../../lib/store/tableEmblem";
import { useAudioSettings } from "../../../lib/useAudioSettings";

// All Fives' table at a moment of a match: `?at=turn` the player's turn, `?at=choose` a tile picked that fits several
// ends, `?at=late` a long line with all four arms open, `?at=start` no tile yet, `?at=double` a double alone, `?at=first`
// the first of seven tiles picked, `?at=charged` the player's own Lightning tile can score. A round's end: `?at=round`
// somebody went out, `?at=blocked` nobody can play, `?at=shared` and the lowest hand is shared, `?at=target` a play
// reached the target; `?at=match` the match's result. `?seed=5` is another match, `?lang=lv` another language,
// `?wait=8` a round's end as in a room, which counts down 8 seconds in place of the button. The player can play on: the
// bots answer at once, and the table stands still again.
//
// `?play` is a whole match on the game's own screen, from its setup to its places. The server deals it to the account
// this browser is signed in to, and gets its record; `?play&seed=5` is dealt by the page and sent to nobody.
// `&slam=frost` puts on a slam of the store, `&victory=coin-rain` how a win is shown, `&lightning` gives Lightning.

type Asked = Partial<Record<"at" | "seed" | "lang" | "wait" | "play" | "slam" | "victory" | "lightning", string>>;

/** A match on the player's turn. */
interface Turn {
  readonly game: fives.FivesState;
  readonly phase: fives.FivesPlayingPhase;
  readonly plays: readonly fives.FivesPlay[];
}

const TARGET = FIVES_CONFIG.target.default;
const ME = { name: "Marta", avatarUrl: avatarFilePath("avatar-01"), title: "Strategist" } as const;
const noop = (): void => undefined;

const scores = ({ phase: { laid } }: Turn, play: fives.FivesPlay): boolean => fives.playPoints(fives.sumOf(fives.lay(laid, play, 0))) > 0;

const waysOf = ({ plays }: Turn, tile: Tile) => plays.filter((play) => tileEquals(play.tile, tile));
const tapOn = (turn: Turn, tile: Tile) => fivesTapOutcome(waysOf(turn, tile), turn.phase.laid);

/** The tile that has several ends to choose from and scores at one of them. */
function toChoose(turn: Turn): Tile | null {
  return turn.phase.hands[0].find((tile) => tapOn(turn, tile).kind === "choose" && waysOf(turn, tile).some((play) => scores(turn, play))) ?? null;
}

/** The hand's first tile, when all seven are there and it has several ends to choose from. */
function firstOfSeven(turn: Turn): Tile | null {
  const [first, ...others] = sortedHand(turn.phase.hands[0]);
  return first !== undefined && others.length === 6 && tapOn(turn, first).kind === "choose" ? first : null;
}

/** The player's tile that Lightning has charged. */
const chargedOf = ({ game: { lightning } }: Turn) => lightning && chargedTile(lightning, 0);

const MOMENTS = {
  turn: (turn) => turn.game.round === 2 && turn.phase.laid.length >= 11 && turn.plays.some((play) => scores(turn, play)),
  choose: (turn) => turn.phase.laid.length >= 8 && toChoose(turn) !== null,
  late: ({ phase: { laid } }) => laid.length >= 21 && Object.keys(fives.openEnds(laid)).length === 4,
  start: ({ phase: { laid } }) => laid.length === 0,
  double: ({ phase: { laid } }) => laid.length === 1 && laid[0]?.near === laid[0]?.far,
  first: (turn) => firstOfSeven(turn) !== null,
  charged: (turn) => {
    const charged = chargedOf(turn);
    return charged !== undefined && turn.phase.laid.length >= 4 && turn.plays.some((play) => tileEquals(play.tile, charged) && scores(turn, play));
  }
} as const satisfies Record<string, (turn: Turn) => boolean>;
type Moment = keyof typeof MOMENTS;
/** The tile picked at a moment that shows one. */
const PICKED: Partial<Record<string, (turn: Turn) => Tile | null>> = { choose: toChoose, first: firstOfSeven };

/** The hands' points of this round were rounded. */
const isRounded = (result: fives.FivesRoundResult): boolean => "gain" in result && fivesVerdictOf(result).pips.reduce((sum, pips) => sum + pips, 0) % 5 !== 0;

const ENDS = {
  round: ({ round }, result) => round >= 2 && result.kind === "out" && isRounded(result),
  blocked: (_, result) => result.kind === "blocked" && isRounded(result),
  shared: (_, result) => result.kind === "blockedTie",
  target: (_, result) => result.kind === "target",
  match: ({ phase }) => phase.kind === "matchOver"
} as const satisfies Record<string, (game: fives.FivesState, result: fives.FivesRoundResult) => boolean>;

type At = Moment | keyof typeof ENDS;
const isAt = (at: string | undefined): at is At => at !== undefined && (Object.hasOwn(MOMENTS, at) || Object.hasOwn(ENDS, at));

/** The match stands at this moment. */
function isThere(at: At, game: fives.FivesState): boolean {
  if (at in ENDS) return game.phase.kind !== "playing" && ENDS[at as keyof typeof ENDS](game, game.phase.result);
  const turn = turnOf(game);
  return turn !== null && MOMENTS[at as Moment](turn);
}

function turnOf(game: fives.FivesState): Turn | null {
  const { phase } = game;
  if (phase.kind !== "playing" || phase.turn !== 0) return null;
  return { game, phase, plays: fives.legalPlays(phase.hands[0], phase.laid) };
}

/** Whoever is to move plays as a bot does when its time is up. */
function goOn(game: fives.FivesState): fives.FivesState {
  const command: fives.FivesCommand = game.phase.kind === "playing" ? { type: "TIMEOUT", seat: game.phase.turn, turnId: game.turnId } : { type: "NEXT_ROUND" };
  return fives.applyFivesCommand(game, command).state;
}

/** Bots play this match, and the next ones if it has no such moment, until the moment comes. */
function gameAt(at: At, seed: string): fives.FivesState {
  for (let nth = 0; ; nth++) {
    const lightning = at === "charged" ? { seed: `${seed}-${nth}:lightning`, seats: [0] } : undefined;
    const started = fives.startFivesMatch({ seed: `${seed}-${nth}`, target: TARGET, lightning });
    if (!started.ok) throw new Error(started.errors[0]?.message);
    let game = started.state;
    while (!isThere(at, game) && game.phase.kind !== "matchOver") game = goOn(game);
    if (isThere(at, game)) return game;
  }
}

/** The match at the player's next turn, or at the end of the round if that comes first. */
function toPlayer(game: fives.FivesState): fives.FivesState {
  let next = game;
  while (next.phase.kind === "playing" && next.phase.turn !== 0) next = goOn(next);
  return next;
}

/** What the page shows: a match, the tile picked in it, and whether its places are on the screen. */
interface Shown {
  readonly game: fives.FivesState;
  readonly picked: Tile | null;
  readonly places: boolean;
}

function shownAt(at: At, seed: string): Shown {
  const game = gameAt(at, seed);
  const turn = turnOf(game);
  return { game, picked: (turn && PICKED[at]?.(turn)) ?? null, places: at === "match" };
}

/** The table's tiles and hands: the others' face down while the round is played. */
function viewOf({ phase }: fives.FivesState): FivesScene["view"] {
  if (phase.kind !== "playing") return { laid: phase.result.laid, hands: phase.result.hands, open: true, turn: null, passing: null };
  const [hand, left, across, right] = phase.hands;
  return { laid: phase.laid, hands: [hand, left.length, across.length, right.length], open: false, turn: 0, passing: null };
}

function sceneOf({ game, picked }: Shown, onward: FivesScene["onward"] = { kind: "button" }): FivesScene {
  const { phase } = game;
  const turn = turnOf(game);
  return {
    view: viewOf(game),
    seats: spSeats(ME, PLAIN_BOTS),
    self: true,
    round: game.round,
    target: game.target,
    totals: game.totals,
    verdict: phase.kind === "playing" ? null : fivesVerdictOf(phase.result),
    history: game.gains,
    hand: { playable: turn === null ? [] : turn.phase.hands[0].filter((tile) => waysOf(turn, tile).length > 0), myTurn: turn !== null, picked },
    lastRound: phase.kind === "matchOver",
    onward,
    clock: null,
    lightning: { revealed: game.lightning?.revealed ?? [], charged: turn === null ? undefined : chargedOf(turn) }
  };
}

/** The match's places, once they are asked for. */
function Result({ shown: { game, places }, locale, onPlayAgain, onLeave }: { readonly shown: Shown; readonly locale: Locale; readonly onPlayAgain: () => void; readonly onLeave: () => void }) {
  const { phase, target, totals } = game;
  if (!places || phase.kind !== "matchOver") return null;
  const who = { names: namesOf(sceneOf({ game, picked: null, places })), self: true };
  const standings = placesOf(phase.standings, totals);
  const winner = standings[0]?.seat ?? 0;
  return <MatchResult standings={standings} who={who} t={classicTexts(locale)} asking={false} reached={reachedWords(winner, target, locale, who)} onPlayAgain={onPlayAgain} onLeave={onLeave} />;
}

function Table({ at: moment, seed, locale, onward }: { readonly at: At; readonly seed: string; readonly locale: Locale; readonly onward: FivesScene["onward"] | undefined }) {
  const { viewport, at } = useTablePlaces(FIVES_DESKTOP);
  const [shown, setShown] = useState(() => shownAt(moment, seed));
  const { game, picked } = shown;
  const show = (next: fives.FivesState): void => setShown({ game: toPlayer(next), picked: null, places: false });
  const play = (one: fives.FivesPlay): void => show(fives.applyFivesCommand(game, { type: "PLAY", seat: 0, turnId: game.turnId, ...one }).state);
  const tap = (tile: Tile): void => {
    const turn = turnOf(game);
    if (turn === null) return;
    const outcome = tapOn(turn, tile);
    if (outcome.kind === "play") play(outcome.play);
    else setShown({ ...shown, picked: picked !== null && tileEquals(picked, tile) ? null : tile });
  };
  return (
    <TableShell
      viewport={viewport}
      at={at}
      label={fivesTexts(locale)("tableLabel")}
      room="sp"
      exitLabel={getAppStrings(locale).exit}
      onExit={noop}
      outside={<Result shown={shown} locale={locale} onPlayAgain={() => setShown(shownAt("start", seed))} onLeave={() => setShown({ ...shown, places: false })} />}
    >
      <TableContent
        scene={sceneOf(shown, onward)}
        at={at}
        t={classicTexts(locale)}
        locale={locale}
        phone={viewport.phone}
        emblem={tableEmblem(FIVES_TABLE_EMBLEM_SRC)}
        onTap={tap}
        onEnd={(end) => (picked === null ? undefined : play({ tile: picked, end }))}
        onNext={() => (game.phase.kind === "matchOver" ? setShown({ ...shown, places: true }) : show(goOn(game)))}
      />
    </TableShell>
  );
}

const BRAND = { name: "All Fives", emblem: FIVES_TABLE_EMBLEM_SRC };
/** The account this browser is signed in to on the site. */
const getToken = (): string | undefined => readLocalStorage(AUTH_TOKEN_STORAGE_KEY) || undefined;
const itemOf = (kind: "slam" | "victory", name: string | undefined) => (name === undefined ? {} : { [kind]: `${kind}.${name}` });

/** The setup, and then the match it asks for. */
function Match({ asked: { seed, slam, victory, lightning }, locale }: { readonly asked: Asked; readonly locale: Locale }) {
  const audio = useAudioSettings();
  const labels = getAppStrings(locale);
  const [target, setTarget] = useState<number>(TARGET);
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState<{ readonly level: BotLevel; readonly dealt: SoloGameStarted | null } | null>(null);
  const begin = async (level: BotLevel): Promise<void> => {
    setBusy(true);
    const dealt = seed === undefined ? await askForMatch(getToken(), { rules: "fives", target, level }) : null;
    setBusy(false);
    setMatch({ level, dealt });
  };
  if (match === null) {
    return <ClassicSetupDialog audio={audio} labels={labels} t={classicTexts(locale)} brand={BRAND} target={target} onTargetChange={setTarget} setup={{ busy, onPlay: (level) => void begin(level), onCancel: noop }} />;
  }
  return (
    <ClassicScreen
      {...match}
      rules="fives"
      me={{ ...ME, loadout: { ...itemOf("slam", slam), ...itemOf("victory", victory) } }}
      player={{ kind: "guest" }}
      labels={labels}
      locale={locale}
      audio={audio}
      target={target}
      seed={seed ?? null}
      getToken={getToken}
      ownsLightning={lightning !== undefined}
      onExit={() => setMatch(null)}
    />
  );
}

function Moments({ asked }: { readonly asked: Asked }) {
  const { at, seed = "77", lang, wait, play } = asked;
  // The table is laid out by the window, so it comes once there is one.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  const moment = isAt(at) ? at : "turn";
  const locale = locales.find(({ code }) => code === lang)?.code ?? "en";
  const onward = wait === undefined ? undefined : ({ kind: "auto", seconds: Number(wait) } as const);
  if (open && play !== undefined) return <Match asked={asked} locale={locale} />;
  return open ? <Table key={`${moment}-${seed}`} at={moment} seed={seed} locale={locale} onward={onward} /> : null;
}

export default function FivesPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  return <Moments asked={use(searchParams)} />;
}
