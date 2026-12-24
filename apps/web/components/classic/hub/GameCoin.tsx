"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { GAME_BRANDS } from "../../../lib/classic/brand";
import { COIN_GOES_ROUND, LOBBY_GAMES, nextGame, type LobbyGame } from "../../../lib/classic/lobbyGame";

/** How the coin lies: the games on its front and its back, and the half turns it stands at or is turning to (even: the front). */
interface CoinPose {
  readonly faces: readonly [front: LobbyGame, back: LobbyGame];
  readonly halfTurns: number;
}

type UseCoinPose = (game: LobbyGame, flips: number, coin: RefObject<HTMLElement | null>) => CoinPose;

/** Two games: a face each, and the coin turns there and back. */
const useThereAndBack: UseCoinPose = (game) => ({ faces: ["poker", "classic"], halfTurns: LOBBY_GAMES.indexOf(game) });

/** The face the player sees at this moment, in the middle of a turn too: 0 the front, 1 the back. */
function faceSeen(coin: HTMLElement | null, { halfTurns }: CoinPose): number {
  // The matrix's first number is the cosine of the coin's angle. A coin that is not drawn has no matrix, and no turn.
  const across = coin === null ? null : /^matrix(?:3d)?\(([^,]+)/u.exec(getComputedStyle(coin).transform);
  return across === null ? halfTurns % 2 : Number(across[1]) < 0 ? 1 : 0;
}

const withFace = ({ faces: [front, back] }: CoinPose, face: number, game: LobbyGame): CoinPose["faces"] => (face === 0 ? [game, back] : [front, game]);

/** Half a turn on: the face the player does not see takes the game, and the coin turns to it, or goes on turning to it. */
function turnedOn(pose: CoinPose, game: LobbyGame, seen: number): CoinPose {
  const hidden = 1 - seen;
  const onItsWay = pose.halfTurns % 2 === hidden;
  return { faces: withFace(pose, hidden, game), halfTurns: onItsWay ? pose.halfTurns : pose.halfTurns + 1 };
}

/** More games than faces: the hidden face takes the next game before each turn, and the coin turns always the same way. */
const useRoundAndRound: UseCoinPose = (game, flips, coin) => {
  const [lies, setLies] = useState(() => ({ game, flips, pose: { faces: [game, nextGame(game)], halfTurns: 0 } as CoinPose }));
  // Before the browser paints: the turn begins with the right emblem on its other side.
  useLayoutEffect(() => {
    if (lies.game === game && lies.flips === flips) return;
    const { pose } = lies;
    // A game that came without a flip (the device's kept choice) is simply there.
    const next = lies.flips === flips ? { ...pose, faces: withFace(pose, pose.halfTurns % 2, game) } : turnedOn(pose, game, faceSeen(coin.current, pose));
    setLies({ game, flips, pose: next });
  }, [lies, game, flips, coin]);
  // Two quick flips show an emblem that no face and no branch has had yet: it is fetched before.
  useEffect(() => {
    for (const each of LOBBY_GAMES) new Image().src = GAME_BRANDS[each].emblem;
  }, []);
  return lies.pose;
};

const useCoinPose = COIN_GOES_ROUND ? useRoundAndRound : useThereAndBack;

/**
 * The coin in the lobby's centre, with the game it shows on the face turned to
 * the player. It turns only when the player flips it; a coin that arrives on
 * another game than the first is simply there.
 */
export function GameCoin({ game, flips }: { readonly game: LobbyGame; readonly flips: number }) {
  const [arrivedAt] = useState(flips);
  const moved = flips !== arrivedAt;
  const coin = useRef<HTMLSpanElement>(null);
  const { faces, halfTurns } = useCoinPose(game, flips, coin);
  return (
    <>
      <span ref={coin} className="gameCoin" data-game={game} data-moved={moved ? "" : undefined} style={{ "--coin-half-turns": halfTurns } as CSSProperties}>
        <span className="gameCoinFace">
          <img src={GAME_BRANDS[faces[0]].emblem} alt="" draggable={false} />
        </span>
        <span className="gameCoinFace gameCoinBack">
          <img src={GAME_BRANDS[faces[1]].emblem} alt="" draggable={false} />
        </span>
      </span>
      {/* A ring leaves the coin at each flip: a new one each time, so it plays again. */}
      {moved ? <span key={flips} className="gameCoinRing" /> : null}
      <span className="srOnly" role="status">
        {GAME_BRANDS[game].name}
      </span>
    </>
  );
}
