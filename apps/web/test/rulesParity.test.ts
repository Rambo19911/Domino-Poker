// Divi neatkarīgi noteikumu dzinēji: spēle (`@domino-poker/core`) un bota dzinējs
// (`@domino-poker/engine`, uz kura bots ir trenēts un ar kuru tas meklē gājienus). Ja tie
// atšķiras, bots plāno pēc citiem noteikumiem nekā spēle, kurā tas spēlē. Šis tests izspēlē
// daudz nejaušu raundu caur ĪSTO tiltu (`lib/bot/playerView`) un katrā lēmuma punktā
// salīdzina abus dzinējus.
import {
  calculateRoundScore,
  completeTrick,
  createNewGame,
  determineTrickWinner,
  makeBid,
  playTile,
  type DominoTile,
  type GameState
} from "@domino-poker/core";
import {
  getTile,
  isTrump,
  legalMoves,
  moveKey,
  mulberry32,
  score,
  trickWinner,
  type Move
} from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { buildTrick, handToMask, toBotMove, toTileIndex } from "../lib/bot/playerView";

const ROUNDS = 400;

/** Gājieni, ko SPĒLE pieņem šajā stāvoklī, izteikti bota valodā (kauliņš + pieteiktais skaitlis). */
function movesTheGameAccepts(state: GameState): Set<string> {
  const player = state.players[state.currentPlayerIndex]!;
  const isLead = state.currentTrick.length === 0;
  const accepted = new Set<string>();
  for (const tile of player.hand) {
    for (const declaredNumber of [undefined, tile.side1, tile.side2]) {
      if (playTile(state, tile, declaredNumber).state === state) continue; // spēle noraidīja
      if (isLead && declaredNumber === undefined && needsDeclaredNumber(tile)) {
        // Botam šāda gājiena nav: parasts kauliņš bez pieteikta skaitļa. Ja spēle to pieņemtu,
        // tam jāparādās kā atšķirībai, nevis jāsaplūst ar "pieteikts side1".
        accepted.add(`${toTileIndex(tile)}:undeclared`);
        continue;
      }
      accepted.add(
        moveKey(
          toBotMove(
            { tile, playerIndex: state.currentPlayerIndex, ...(declaredNumber === undefined ? {} : { declaredNumber }) },
            isLead
          )
        )
      );
    }
  }
  return accepted;
}

function needsDeclaredNumber(tile: DominoTile): boolean {
  return tile.side1 !== tile.side2 && !isTrump(toTileIndex(tile));
}

/** Gājieni, ko BOTA dzinējs uzskata par atļautiem tajā pašā stāvoklī. */
function movesTheBotConsiders(state: GameState): Move[] {
  const player = state.players[state.currentPlayerIndex]!;
  return legalMoves(handToMask(player.hand), buildTrick(state));
}

/** Bota gājiens atpakaļ spēles valodā — tāpat kā to dara tilts pēc bota lēmuma. */
function playBotMove(state: GameState, move: Move): ReturnType<typeof playTile> {
  const { a, b } = getTile(move.tile);
  const tile: DominoTile = { side1: a, side2: b };
  return playTile(state, tile, move.calledPip >= 0 ? move.calledPip : undefined);
}

describe("rules parity: the game engine and the bot engine", () => {
  it("agree on legal moves and trick winners in every position of random rounds", () => {
    let positions = 0;
    let tricks = 0;

    for (let seed = 1; seed <= ROUNDS; seed += 1) {
      const rng = mulberry32(seed);
      let state = createNewGame({ rng, numberOfRounds: 1 });
      while (state.phase === "bidding") {
        state = makeBid(state, Math.floor(rng() * 8));
      }

      while (state.phase === "playing") {
        const botMoves = movesTheBotConsiders(state);
        const where = `seed ${seed}, trick ${state.completedTricks.length + 1}, play ${state.currentTrick.length + 1}`;
        expect([...botMoves.map(moveKey)].sort(), where).toEqual([...movesTheGameAccepts(state)].sort());
        positions += 1;

        const move = botMoves[Math.floor(rng() * botMoves.length)]!;
        const result = playBotMove(state, move);
        expect(result.state, `${where}: the game must accept the bot's move`).not.toBe(state);
        state = result.state;

        if (result.trickComplete) {
          expect(trickWinner(buildTrick(state)), `${where}: trick winner`).toBe(determineTrickWinner(state));
          tricks += 1;
          state = completeTrick(state);
        }
      }
    }

    // Sargs pret tukšu testu: katrā raundā ir 7 stiķi pa 4 gājieniem.
    expect(tricks).toBe(ROUNDS * 7);
    expect(positions).toBe(ROUNDS * 28);
  });

  it("score every bid and result the same way", () => {
    for (let bid = 0; bid <= 7; bid += 1) {
      for (let tricksWon = 0; tricksWon <= 7; tricksWon += 1) {
        expect(score(bid, tricksWon), `bid ${bid}, took ${tricksWon}`).toBe(
          calculateRoundScore({ bid, tricksWon })
        );
      }
    }
  });
});
