"use client";

import { useState } from "react";

import { GAME_BRANDS } from "../../../lib/classic/brand";
import type { LobbyGame } from "../../../lib/classic/lobbyGame";

/**
 * The coin in the lobby's centre: Domino Poker on one face, Classic Domino on
 * the other. It turns only when the player flips it; a coin that arrives
 * already on Classic Domino is simply there.
 */
export function GameCoin({ game, flips }: { readonly game: LobbyGame; readonly flips: number }) {
  const [arrivedAt] = useState(flips);
  const moved = flips !== arrivedAt;
  return (
    <>
      <span className="gameCoin" data-game={game} data-moved={moved ? "" : undefined}>
        <span className="gameCoinFace">
          <img src={GAME_BRANDS.poker.emblem} alt="" draggable={false} />
        </span>
        <span className="gameCoinFace gameCoinBack">
          <img src={GAME_BRANDS.classic.emblem} alt="" draggable={false} />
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
