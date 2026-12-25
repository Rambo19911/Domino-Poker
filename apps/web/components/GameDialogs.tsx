"use client";

import { useCallback, type ReactNode } from "react";
import { calculateRoundScore, getStandings, getWinner } from "@domino-poker/core";
import type { DominoTile, GameState } from "@domino-poker/core";
import type { AppStrings } from "../lib/i18n";
import type { TablePlace } from "../lib/mp/tablePlace";
import type { SeatFaces, SeatLooks } from "../lib/seatLooks";
import type { AudioSettings } from "../lib/useAudioSettings";
import { CoinGif } from "./CoinGif";
import { Dialog } from "./Dialog";
import { ResultActions, type ResultReview } from "./review/ResultActions";
import { PlayerAvatar } from "./PlayerAvatar";
import { PlayerName } from "./PlayerName";
import { WinnerGif } from "./WinnerGif";
import { numberFor } from "../lib/text/numberFor";

export function BidDialog({
  labels,
  place,
  onBid
}: {
  readonly labels: AppStrings;
  /** Over the table's centre (`lib/mp/tablePlace.ts`); centred in the window without it. */
  readonly place?: TablePlace | undefined;
  readonly onBid: (bid: number) => void;
}) {
  return (
    <Dialog
      ariaLabelledBy="bid-dialog-title"
      className="bidDialog"
      frame="off"
      transparent
      place={place}
    >
      <h2 id="bid-dialog-title">{labels.bidPrompt}</h2>
      <div className="bidGrid">
        {Array.from({ length: 8 }).map((_, bid) => (
          <button className={`bidButton ${bid === 0 ? "selected" : ""} ${bid === 7 ? "bidSeven" : ""}`} key={bid} type="button" onClick={() => onBid(bid)}>
            <strong>{bid}</strong>
            {bid === 7 ? <span>{labels.bidSevenBonus}</span> : null}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export function NumberDialog({
  tile,
  audio,
  labels,
  onCancel,
  onChoose
}: {
  readonly tile: DominoTile;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly onCancel: () => void;
  readonly onChoose: (number: number) => void;
}) {
  const options = tile.side1 === tile.side2 ? [tile.side1] : [tile.side1, tile.side2];
  const handleCancel = useCallback(() => {
    audio.play("uiClick");
    onCancel();
  }, [audio, onCancel]);

  return (
    <Dialog
      ariaLabelledBy="number-dialog-title"
      className="alertDialog numberDialog"
      onEscape={handleCancel}
    >
      <h2 id="number-dialog-title">{labels.selectSuit}</h2>
      <p>{labels.chooseNumber}</p>
      <div className="numberChoices">
        {options.map((number) => (
          <button
            key={number}
            type="button"
            onClick={() => {
              audio.play("uiClick");
              onChoose(number);
            }}
          >
            {number}
          </button>
        ))}
      </div>
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={handleCancel}>{labels.cancel}</button>
      </div>
    </Dialog>
  );
}

/** Of each seat, for a game whose results show them; missing: names alone. */
type ResultFaces = SeatFaces | undefined;

function ResultFace({ faces, looks, seat }: { readonly faces: ResultFaces; readonly looks: SeatLooks; readonly seat: number }) {
  return faces === undefined ? null : <PlayerAvatar place="results" src={faces[seat] ?? null} loadout={looks[seat]} />;
}

export function RoundSummaryDialog({
  gameState,
  looks,
  faces,
  audio,
  labels,
  onContinue
}: {
  readonly gameState: GameState;
  readonly looks: SeatLooks;
  readonly faces?: ResultFaces;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly onContinue: () => void;
}) {
  return (
    <Dialog
      ariaLabelledBy="round-summary-title"
      className="alertDialog summaryDialog"
    >
      <h2 id="round-summary-title"><TrophyIcon /> {labels.roundSummary}</h2>
      <strong className="summaryRound">{labels.roundLabel} {gameState.currentRound}/{gameState.totalRounds}</strong>
      <table>
        <thead>
          <tr>
            <th />
            <th>{labels.roundSummaryTricks}</th>
            <th>{labels.roundSummaryWon}</th>
            <th>+/-</th>
          </tr>
        </thead>
        <tbody>
          {gameState.players.map((player, seat) => {
            const score = calculateRoundScore(player);
            return (
              <tr key={player.id}>
                <td className={faces && "summaryFaced"}>
                  <ResultFace faces={faces} looks={looks} seat={seat} />
                  {player.name}
                </td>
                <td>{player.bid}</td>
                <td>{player.tricksWon}</td>
                <td className={score >= 0 ? "positive" : "negative"}>{score > 0 ? `+${score}` : score}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>{labels.totalScore}</h3>
      <dl className="summaryScores">
        {gameState.players.map((player) => (
          <div key={player.id}>
            <dt>{player.name}</dt>
            <dd>{player.totalScore}</dd>
          </div>
        ))}
      </dl>
      <button
        className="primaryButton"
        type="button"
        onClick={() => {
          audio.play("uiClick");
          onContinue();
        }}
      >
        {labels.continueGame}
      </button>
    </Dialog>
  );
}

export function GameEndDialog({
  gameState,
  looks,
  faces,
  audio,
  labels,
  spAward,
  outcome,
  review,
  onClose
}: {
  readonly gameState: GameState;
  readonly looks: SeatLooks;
  readonly faces?: ResultFaces;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  /** Fāze 2: SP balvā nopelnītās monētas (vai `null`); rāda "+N", ja > 0. */
  readonly spAward?: number | null;
  /** What a game that is not played for coins brought, in their place. */
  readonly outcome?: ReactNode;
  readonly review?: ResultReview;
  readonly onClose: () => void;
}) {
  const winner = getWinner(gameState);
  // Ranžē pēc AUTORITATĪVAJIEM standings (tas pats avots, ko `getWinner`: totalScore →
  // bid → tricksWon → dīlera secība), lai rindas vieta = beigu vieta priekš GIF un 1.
  // vietas GIF VIENMĒR sakrīt ar izcelto uzvarētāju arī neizšķirtā. Fallback uz spēlētāju
  // secību, ja standings tukšs (nav gameEnd fāze — praksē šis dialogs rādās tikai tad).
  const standings = getStandings(gameState);
  const ranked =
    standings.length > 0
      ? standings.map((id) => gameState.players.find((player) => player.id === id)!)
      : [...gameState.players];
  const handleClose = useCallback(() => {
    audio.play("uiClick");
    onClose();
  }, [audio, onClose]);

  return (
    <Dialog
      ariaLabelledBy="game-end-title"
      className="alertDialog summaryDialog"
      onEscape={handleClose}
    >
      <h2 id="game-end-title"><TrophyIcon /> {labels.gameOver}</h2>
      <div className="winnerBanner">{labels.winner}: {winner?.name ?? ""}</div>
      {typeof spAward === "number" && spAward > 0 ? (
        <div className="gameEndReward" aria-label={`${labels.coinsEarned}: ${spAward}`}>
          <CoinGif className="gameEndRewardIcon" />
          <span className="gameEndRewardValue">+{numberFor(labels, spAward)}</span>
        </div>
      ) : null}
      {outcome}
      <dl className="finalScores">
        {ranked.map((player, index) => {
          const seat = gameState.players.indexOf(player);
          return (
            <div className={player.id === winner?.id ? "winnerRow" : ""} key={player.id}>
              <WinnerGif place={index + 1} className="finalScorePlace" />
              <ResultFace faces={faces} looks={looks} seat={seat} />
              <PlayerName as="dt" variant="compact" loadout={looks[seat]}>{player.name}</PlayerName>
              <dd>{player.totalScore} {labels.pointsLabel}</dd>
            </div>
          );
        })}
      </dl>
      <ResultActions audio={audio} labels={labels} review={review} onClose={handleClose} />
    </Dialog>
  );
}

export function ExitDialog({
  audio,
  labels,
  warning,
  onCancel,
  onExit
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  /** What else is lost with the game. */
  readonly warning?: ReactNode;
  readonly onCancel: () => void;
  readonly onExit: () => void;
}) {
  const handleCancel = useCallback(() => {
    audio.play("uiClick");
    onCancel();
  }, [audio, onCancel]);

  return (
    <Dialog
      ariaLabelledBy="exit-dialog-title"
      className="alertDialog exitDialog"
      onEscape={handleCancel}
    >
      <h2 id="exit-dialog-title"><ExitIcon /> {labels.exit}</h2>
      <div className="exitContent">
        <p>{labels.exitGameConfirm}</p>
        <p className="negative">{labels.exitGameLoseWarning}</p>
        {warning === undefined ? null : <p>{warning}</p>}
      </div>
      <div className="dialogActions">
        <button
          className="textButton"
          type="button"
          onClick={handleCancel}
        >
          {labels.cancel}
        </button>
        <button
          className="dangerButton"
          type="button"
          onClick={() => {
            audio.play("uiClick");
            onExit();
          }}
        >
          {labels.exit}
        </button>
      </div>
    </Dialog>
  );
}

export function ExitIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 4H5v16h5" />
      <path d="M14 8l4 4-4 4" />
      <path d="M8 12h10" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 6H4v2a4 4 0 0 0 4 4" />
      <path d="M16 6h4v2a4 4 0 0 1-4 4" />
      <path d="M12 13v5" />
      <path d="M8 20h8" />
    </svg>
  );
}
