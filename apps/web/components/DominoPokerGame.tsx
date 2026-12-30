"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  completeTrick,
  getInvalidMoveReason as getCoreInvalidMoveReason,
  getStandings,
  getValidTiles,
  highestTrumpPriorityInTrick,
  isTrump,
  makeBid,
  playTile,
  startNextRound,
  tileKey
} from "@domino-poker/core";
import type { DominoTile, GameState, InvalidMoveReason } from "@domino-poker/core";
import { hintsPerRound, pauseAfterStrike, type PublicLoadout } from "@domino-poker/shared";
import { decideBid as botDecideBid, decideHint, decideMove as botDecideMove } from "../lib/bot/botBridge";
import { bossBehaviors, BOSS_FACES, BOSS_LOOKS, BOSS_SLAMS_FROM, bossNames, type BossMatch } from "../lib/boss/bosses";
import { useBossGameBack } from "../lib/boss/useBossArena";
import { useBossFaces } from "../lib/boss/useBossFaces";
import type { BotDifficulty } from "../lib/bot/difficulty";
import { resolveAiMove, tryAdvance, type SimpleMove } from "../lib/bot/liveness";
import { useCrestNews } from "../lib/profile/useCrestNews";
import { NO_FACES, pokerBotLooks, type SeatFaces, type SeatLooks } from "../lib/seatLooks";
import { EmblemPicture } from "../lib/store/EmblemPicture";
import { useLoadout } from "../lib/store/LoadoutContext";
import { spRoundSeen, tableEmblem, type TableEmblem } from "../lib/store/tableEmblem";
import { useSteadyEmblem } from "../lib/store/useSteadyEmblem";
import { apiFetchOwned } from "../lib/store/storeApi";
import { useSpReview } from "../lib/review/useSpReview";
import type { SpGameResult } from "../lib/sp/spReward";
import { BackgroundMotion } from "./background/BackgroundMotion";
import { Decor } from "./decor/Decor";
import { DominoTileView } from "./DominoTileView";
import { Entrances } from "./entrance/Entrances";
import { EyeControls, eyeAsks } from "./EyeButton";
import {
  BidDialog,
  ExitDialog,
  GameEndDialog,
  NumberDialog,
  RoundSummaryDialog
} from "./GameDialogs";
import { InfoPanel } from "./InfoPanel";
import { LiveFaces } from "./live/LiveFaces";
import { EndWindow, VictoryFirst } from "./mp/EndWindow";
import { EyeEffect } from "./mp/EyeEffect";
import { EyeNews } from "./mp/EyeTiles";
import { LightningNews } from "./mp/LightningTiles";
import { PlayerSeat } from "./PlayerSeat";
import { Atmosphere } from "./season/Atmosphere";
import { Presence } from "./usePresence";
import { RulesDialog } from "./RulesDialog";
import { SlamEffect } from "./SlamEffect";
import { SpMobileTable } from "./SpMobileTable";
import { TableControls } from "./ui/TableControls";
import { botsOpening } from "../lib/entrance/opening";
import { DESKTOP_EYE, PHONE_EYE } from "../lib/eye/buttonPlace";
import { useFreeHint } from "../lib/eye/useFreeHint";
import { useTableEye } from "../lib/eye/useTableEye";
import type { AppStrings } from "../lib/i18n";
import { frameTop } from "../lib/appFrame";
import { useIsPhonePortrait, useMobileStageLayout } from "../lib/mobileStage";
import { desktopTablePlace, phoneTablePlace } from "../lib/mp/tablePlace";
import { spMoment } from "../lib/audio/tableMoment";
import { useCueSounds } from "../lib/audio/useTableSounds";
import { spPlay } from "../lib/slam/tablePlay";
import { TileDown, useLanding } from "../lib/slam/useLanding";
import { useVictory, winnerFirst } from "../lib/victory/useVictory";
import { spWinner } from "../lib/victory/winner";
import { HUMAN_SEAT, spLightning, startSpTable, tilesInView, type SpPowers } from "../lib/sp/spTable";
import { useSpTable } from "../lib/sp/useSpTable";
import type { AudioSettings } from "../lib/useAudioSettings";
import { LOGO_SRC } from "../lib/site";
import { useCountedGame } from "../lib/visits/useCountedGame";

const CANVAS_WIDTH = 1920;
const CANVAS_HEIGHT = 1080;

// Precīzs lēmuma punkta identifikators (fāze + raunds + kārta + stiķu progress). Async
// rezultātu (bota gājiens VAI hint) pielieto TIKAI, ja dzīvais stāvoklis joprojām ir tieši
// šajā punktā — sargā pret jebkuru stale-pielietojumu (D11).
function turnKey(s: GameState): string {
  return `${s.phase}|${s.currentRound}|${s.currentPlayerIndex}|${s.completedTricks.length}|${s.currentTrick.length}`;
}

/** What a game's bots wear follows from this. It is drawn apart from the chance that deals the tiles. */
function newLookSeed(): string {
  return crypto.getRandomValues(new Uint32Array(2)).join("-");
}

type StageContainLayout = {
  readonly scale: number;
  readonly left: number;
  readonly top: number;
};

const NO_TOKEN = (): undefined => undefined;
const BOT_SEATS = [1, 2, 3] as const;

export function DominoPokerGame({
  audio,
  difficulty,
  bossMatch,
  outcome,
  exitWarning,
  humanProfile,
  labels,
  numberOfRounds,
  spAward,
  isAuthed = false,
  getToken,
  ownsLightning = false,
  hasEye = false,
  onGameEnd,
  onExitToLobby
}: {
  readonly audio: AudioSettings;
  /** Botu grūtība (Medium/Hard/Epic) — vada ISMCTS iterāciju/solījumu budžetu. */
  readonly difficulty: BotDifficulty;
  /** Against the three bosses, each in its own way. Missing: a plain game, whose bots all play for their own bids. */
  readonly bossMatch?: BossMatch;
  /** What the game brought where it is not played for coins: shown with its result. */
  readonly outcome?: ReactNode;
  /** What else is lost by leaving before the end. With it, closing the page asks first too. */
  readonly exitWarning?: string | undefined;
  readonly humanProfile: {
    readonly avatarUrl: string | null;
    readonly displayName: string;
    /** Lokalizēts win-tier tituls (ielogotam); `null` anonīmam. */
    readonly title: string | null;
  };
  readonly labels: AppStrings;
  readonly numberOfRounds: number;
  /** Fāze 2: SP balvā piešķirtās monētas (vai `null`); GameEndDialog rāda "+N". */
  readonly spAward?: number | null;
  /** A4: vai cilvēks ir reģistrēts+ielogots (supportHuman padoms pieejams tikai tādiem). */
  readonly isAuthed?: boolean;
  /** A4: bearer tokens ownership pārbaudei (`/store/owned`); anonīmam undefined. */
  readonly getToken?: () => string | undefined;
  /** The player owns Lightning, as far as it is known when a game begins: later changes nothing in that game. */
  readonly ownsLightning?: boolean;
  /** The same of Crystal Eye: who leaves the team or loses the connection in the middle of a game keeps it to its end. */
  readonly hasEye?: boolean;
  /** Fāze 2: izsaukts VIENREIZ pie spēles beigām ar cilvēka vietu (1..4). */
  readonly onGameEnd?: (result: SpGameResult) => void;
  readonly onExitToLobby: () => void;
}) {
  const humanLoadout = useLoadout();
  useCrestNews();
  const [lookSeed, setLookSeed] = useState(newLookSeed);
  const isBossGame = bossMatch !== undefined;
  const looks = useMemo<SeatLooks>(
    () => [humanLoadout, ...(isBossGame ? BOSS_LOOKS : pokerBotLooks(lookSeed, difficulty))],
    [humanLoadout, isBossGame, lookSeed, difficulty]
  );
  const faces: SeatFaces = [humanProfile.avatarUrl, ...(isBossGame ? BOSS_FACES : NO_FACES)];
  const botNames = useMemo(() => (isBossGame ? bossNames(labels.localeCode) : undefined), [isBossGame, labels.localeCode]);
  const behaviors = bossMatch === undefined ? undefined : bossBehaviors(bossMatch);
  const humanPlayerName = humanProfile.displayName.trim() || labels.you;
  const powers: SpPowers = { lightning: ownsLightning, eye: hasEye };
  const { table, setTable, setGameState, eye: ownView, openEye } = useSpTable(() => startSpTable({ numberOfRounds, playerName: humanPlayerName }, powers, botNames));
  const { game: gameState, hasJustStruck } = table;
  useCountedGame("poker", "the only one", gameState.phase === "gameEnd");
  const endedReview = useSpReview(table, isAuthed, getToken);
  const [isProcessingTrick, setIsProcessingTrick] = useState(false);
  const [pendingNumberTile, setPendingNumberTile] = useState<DominoTile | null>(null);
  const [invalidMessage, setInvalidMessage] = useState<string | null>(null);
  const [showRulesDialog, setShowRulesDialog] = useState(false);
  const [showExitDialog, setShowExitDialog] = useState(false);
  const [lastTrickWinner, setLastTrickWinner] = useState<number | null>(null);
  const [showWinnerGlow, setShowWinnerGlow] = useState(false);
  const [showParticleBurst, setShowParticleBurst] = useState(false);
  const [showRoundSummary, setShowRoundSummary] = useState(false);
  const [showGameEnd, setShowGameEnd] = useState(false);
  const completionTimerRef = useRef<number | null>(null);
  const glowTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const phaseDialogTimerRef = useRef<number | null>(null);
  // Fāze 2: nodrošina, ka `onGameEnd` izsaukts TIKAI VIENREIZ uz spēli (instance-līmenī).
  const gameEndFiredRef = useRef(false);
  // A new one from the parent does not begin the end of the game anew.
  const onGameEndRef = useRef(onGameEnd);
  onGameEndRef.current = onGameEnd;
  // Statistika: cilvēka (bid, tricksWon) PA RAUNDIEM, uzņemts katrā `roundEnd` PIRMS
  // nākamā raunda reseta (core resetē per-raunda laukus). Keyots pēc raunda → dedupē
  // efekta atkārtotu palaišanu. Svaigs katrai spēlei (komponente remontē uz "game").
  const roundResultsRef = useRef(new Map<number, { bid: number; tricksWon: number }>());
  const gameStateRef = useRef(gameState);
  const didInitializeGameRef = useRef(false);
  // Grūtību lasām async AI efektā caur ref, lai (a) tā nav efekta atkarība un (b) iespējama
  // izmaiņa nesatricina jau-darbā esošu bota lēmumu. UI to maina tikai lobby, ne spēles laikā.
  const difficultyRef = useRef(difficulty);
  // Per-seat botu uzvedības (speciālā istaba) — lasām async AI efektā caur ref, kā grūtību.
  // Parastā spēlē `undefined` → boti uzvedas kā šobrīd (inclusion). Nemainās spēles laikā.
  const behaviorsRef = useRef(behaviors);
  const powersRef = useRef(powers);
  powersRef.current = powers;
  const tableRef = useRef(table);
  tableRef.current = table;
  const stageLayout = useStageContainLayout();

  // A4: SupportHuman padoms. `hintsAllowed` — cik raundā dod konta līmenis (ledger-atvasināts,
  // svaigs uz spēles mount). `hintsUsed` — cik raundā izlietoti (React state, kodols paliek tīrs; D6).
  // `recommendedMove` — PILNS ieteiktais gājiens (kauliņš + pieteiktais pips vedumam; ne tikai
  // kauliņš, citādi vedumam ar jauktu ne-trumpja kauliņu trūktu pieteiktā pipa). `hintComputing`
  // — kamēr worker rēķina.
  /** Bought in the store; `null`: not known yet. */
  const [owned, setOwned] = useState<readonly string[] | null>([]);
  const hintsAllowed = hintsPerRound(owned ?? []);
  const [hintsUsed, setHintsUsed] = useState(0);
  const hintsRemaining = Math.max(0, hintsAllowed - hintsUsed);
  const [hintComputing, setHintComputing] = useState(false);
  const [recommendedMove, setRecommendedMove] = useState<
    { readonly key: string; readonly declaredNumber: number | undefined } | null
  >(null);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    difficultyRef.current = difficulty;
  }, [difficulty]);

  useEffect(() => {
    behaviorsRef.current = behaviors;
  }, [behaviors]);

  useEffect(() => {
    if (!didInitializeGameRef.current) {
      didInitializeGameRef.current = true;
      return;
    }

    setTable(startSpTable({ numberOfRounds, playerName: humanPlayerName }, powersRef.current, botNames));
    setLookSeed(newLookSeed());
  }, [humanPlayerName, numberOfRounds, botNames, setTable]);

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];
  const validHumanTiles = useMemo(() => {
    if (gameState.phase !== "playing" || isProcessingTrick || !currentPlayer || currentPlayer.isAI) {
      return [];
    }
    return getValidTiles(currentPlayer, gameState).map(tileKey);
  }, [currentPlayer, gameState, isProcessingTrick]);

  // Mobilais (portrēta telefons) renderē atsevišķu SpMobileTable izkārtojumu (kā MP).
  const isPhonePortrait = useIsPhonePortrait();
  const phoneLayout = useMobileStageLayout();
  const isViewerTurn =
    gameState.phase === "playing" && !!currentPlayer && !currentPlayer.isAI && !isProcessingTrick;
  const validTileKeySet = useMemo<ReadonlySet<string>>(
    () => new Set(validHumanTiles),
    [validHumanTiles]
  );
  const openExitDialog = useCallback(() => {
    audio.play("uiClick");
    setShowExitDialog(true);
  }, [audio]);

  // A4: ielādē īpašumtiesības uz spēles mount (svaigākais — ietver tikko nopirktu preci). Anonīmam
  // vai bez preces poga neparādās. Ledger-atvasināts, account-bound; serveris ir autoritatīvs.
  useEffect(() => {
    if (!isAuthed) {
      setOwned([]);
      return;
    }
    setOwned(null);
    const token = getToken?.();
    if (!token) return;
    let cancelled = false;
    void apiFetchOwned(token).then((result) => {
      if (cancelled || !result.ok) return;
      setOwned(result.data.owned);
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthed, getToken]);

  // A4: padomu kvota atjaunojas KATRĀ raundā + notīra ieteikumu.
  useEffect(() => {
    setHintsUsed(0);
    setRecommendedMove(null);
  }, [gameState.currentRound]);

  // A4: notīra ieteikto gājienu, tiklīdz pozīcija mainās (gājiens/kārta/fāze) — izgaismojums
  // ir derīgs tikai konkrētajā lēmuma punktā (D11).
  const decisionPoint = turnKey(gameState);
  useEffect(() => {
    setRecommendedMove(null);
  }, [decisionPoint]);
  const { isFree: isHintFree, paidIn, spend: spendFreeHint } = useFreeHint(ownView.eyeTiles?.length ?? 0, decisionPoint, () => setRecommendedMove(null));
  const mayAskHint = isViewerTurn && (hintsRemaining > 0 || isHintFree) && !hintComputing;

  // A4: izmanto vienu padomu — meklēšana uz cilvēka PAŠA skata (visvairāk punktu pret pārējiem)
  // atgriež PILNU gājienu (kauliņš + pieteiktais pips), ko izgaismo. Aprēķins iet
  // worker-ī (async). Kvotu atskaita TIKAI pēc DERĪGA (legāla, ne-stale) rezultāta — stale/kļūda/
  // nelegāls netērē padomu.
  const useHint = useCallback(async () => {
    const snapshot = gameStateRef.current;
    const active =
      snapshot.phase === "playing" &&
      snapshot.currentPlayerIndex === HUMAN_SEAT &&
      !snapshot.players[HUMAN_SEAT]?.isAI;
    if (!active || !mayAskHint) return;
    audio.play("uiClick");
    const key = turnKey(snapshot);
    const inView = tilesInView(tableRef.current);
    setHintComputing(true);
    let move: SimpleMove | null = null;
    try {
      move = await decideHint(snapshot, HUMAN_SEAT, inView);
    } catch (error) {
      console.error("SupportHuman hint failed.", error);
    }
    setHintComputing(false);
    const latest = gameStateRef.current;
    // Pielieto TIKAI, ja tas pats lēmuma punkts (D11) UN ieteiktais gājiens ir legāls pilns
    // gājiens (tryAdvance virza spēli) — citādi netērē padomu.
    if (!move || turnKey(latest) !== key || tilesInView(tableRef.current).length !== inView.length || !tryAdvance(latest, move)) return;
    setRecommendedMove({ key: tileKey(move.tile), declaredNumber: move.declaredNumber });
    if (isHintFree) return spendFreeHint();
    paidIn(key);
    setHintsUsed((used) => used + 1);
  }, [audio, mayAskHint, isHintFree, paidIn, spendFreeHint]);

  const clearTimer = (timerRef: React.MutableRefObject<number | null>) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const clearCompletionTimer = useCallback(() => clearTimer(completionTimerRef), []);
  const clearGlowTimer = useCallback(() => clearTimer(glowTimerRef), []);
  const clearBurstTimer = useCallback(() => clearTimer(burstTimerRef), []);

  const moment = spMoment(gameState, { summary: showRoundSummary, winner: showGameEnd });
  const winner = spWinner(gameState, faces, looks, isPhonePortrait);
  const emblem = useSteadyEmblem(tableEmblem(LOGO_SRC, looks[0]), lookSeed);
  const victory = useVictory(moment, looks.map((look) => look?.victory), winner, useCueSounds(audio, moment, looks, emblem.item));
  const frame = spLightning(table);
  const { down, play, lightning, onCue } = useLanding(moment, winnerFirst(spPlay(gameState, looks, isBossGame ? BOSS_SLAMS_FROM : undefined)), victory.onCue, frame);
  // The table knows by itself whether its game has the Eye: what the player wears would only tell of their team.
  const tableEye = useTableEye({
    eye: ownView,
    me: HUMAN_SEAT,
    revealed: frame.revealed,
    shown: lightning.revealed,
    looks: [],
    localeCode: labels.localeCode,
    others: BOT_SEATS.map((seat) => ({ seat, side: seat, name: gameState.players[seat]?.name ?? "", look: looks[seat], count: gameState.players[seat]?.hand.length ?? 0 })),
    turn: decisionPoint,
    onOpen: (press) => (openEye(press), true)
  });
  const { shown: eye } = tableEye;
  const nameOf = (seat: number): string | null => (seat === HUMAN_SEAT ? null : (gameState.players[seat]?.name ?? null));

  const scheduleCompleteTrick = useCallback(() => {
    if (completionTimerRef.current !== null) return;

    setIsProcessingTrick(true);
    completionTimerRef.current = window.setTimeout(() => {
      const latest = gameStateRef.current;
      if (latest.currentTrick.length === latest.players.length) {
        const completed = completeTrick(latest);
        gameStateRef.current = completed;
        setGameState(() => completed);
        setLastTrickWinner(completed.currentPlayerIndex);
        setShowWinnerGlow(true);
        setShowParticleBurst(true);

        clearGlowTimer();
        clearBurstTimer();
        glowTimerRef.current = window.setTimeout(() => setShowWinnerGlow(false), 2000);
        burstTimerRef.current = window.setTimeout(() => setShowParticleBurst(false), 1000);
      }
      setIsProcessingTrick(false);
      completionTimerRef.current = null;
    }, 2000);
  }, [clearBurstTimer, clearGlowTimer, setGameState]);

  const commitTile = useCallback(
    (tile: DominoTile, declaredNumber?: number) => {
      setGameState((latest) => {
        const result = playTile(latest, tile, declaredNumber);
        return result.state;
      });
    },
    [setGameState]
  );

  useEffect(() => {
    if (gameState.phase !== "playing" || isProcessingTrick) return;
    if (gameState.currentTrick.length !== gameState.players.length) return;
    scheduleCompleteTrick();
  }, [
    gameState.currentTrick.length,
    gameState.phase,
    gameState.players.length,
    isProcessingTrick,
    scheduleCompleteTrick
  ]);

  useEffect(() => {
    return () => {
      clearCompletionTimer();
      clearGlowTimer();
      clearBurstTimer();
      clearTimer(phaseDialogTimerRef);
    };
  }, [clearBurstTimer, clearCompletionTimer, clearGlowTimer]);

  useEffect(() => {
    clearTimer(phaseDialogTimerRef);
    setShowRoundSummary(false);
    setShowGameEnd(false);

    if (gameState.phase === "roundEnd") {
      // Statistika: uzņemam cilvēka šī raunda solījumu vs paņemtos stiķus PIRMS nākamā
      // raunda reseta. `roundEnd` stāvoklis vēl nes per-raunda laukus; keyots pēc raunda.
      const roundEndState = gameStateRef.current;
      const human = roundEndState.players.find((player) => !player.isAI);
      if (human && human.bid >= 0) {
        roundResultsRef.current.set(roundEndState.currentRound, {
          bid: human.bid,
          tricksWon: human.tricksWon
        });
      }
      phaseDialogTimerRef.current = window.setTimeout(() => setShowRoundSummary(true), 1500);
    }

    if (gameState.phase === "gameEnd") {
      // Fāze 2 + statistika: vienreiz paziņojam cilvēka vietu (1..4) + bid-accuracy
      // kopsavilkumu (no pa raundiem uzkrātā) balvas+statistikas pieprasījumam (AppShell).
      // Lasām no `gameStateRef` (sinhronizēts iepriekšējā efektā) — gala stāvoklis.
      if (!gameEndFiredRef.current) {
        gameEndFiredRef.current = true;
        const finalState = gameStateRef.current;
        const humanId = finalState.players.find((player) => !player.isAI)?.id;
        const placement = humanId ? getStandings(finalState).indexOf(humanId) + 1 : 0;
        let bidMet = 0;
        let bidExceeded = 0;
        let bidMissed = 0;
        for (const { bid, tricksWon } of roundResultsRef.current.values()) {
          if (tricksWon === bid) bidMet += 1;
          else if (tricksWon > bid) bidExceeded += 1;
          else bidMissed += 1;
        }
        const rounds = [...roundResultsRef.current.values()].map(({ bid, tricksWon }) => ({ bid, made: tricksWon === bid }));
        onGameEndRef.current?.({ placement, bidMet, bidExceeded, bidMissed, rounds });
      }
      phaseDialogTimerRef.current = window.setTimeout(() => setShowGameEnd(true), 1000);
    }
  }, [gameState.phase, gameState.currentRound]);

  useEffect(() => {
    if (!currentPlayer?.isAI || isProcessingTrick) return;
    if (gameState.phase !== "bidding" && gameState.phase !== "playing") return;

    // Apmācītais bots ir async + CPU-smags (anytime ISMCTS), tāpēc AI kārtu rēķinām ārpus
    // sinhronā setGameState ceļa un pielietojam pēc tam. `cancelled` sargā pret stale
    // rezultātu, kas pienāktu pēc šī efekta noārdīšanas (stāvoklis aizgājis tālāk / unmount).
    let cancelled = false;

    const runAiTurn = async () => {
      const snapshot = gameStateRef.current;
      const seat = snapshot.currentPlayerIndex;
      const actor = snapshot.players[seat];
      if (!actor?.isAI) return;
      const key = turnKey(snapshot);
      const level = difficultyRef.current;

      if (snapshot.phase === "bidding") {
        let bid: number;
        try {
          bid = await botDecideBid(snapshot, seat, level);
        } catch (error) {
          console.error("Bot bid failed; using safe default (0).", error);
          bid = 0;
        }
        // makeBid met kļūdu, ja bid nav vesels 0..7. Bota izejas klampēšana (legāls bid 0)
        // pasargā no izņēmuma setGameState updater'ī un nodrošina, ka solīšana virzās.
        if (!Number.isInteger(bid) || bid < 0 || bid > 7) {
          console.error(`Bot bid out of range 0..7 (${bid}); using 0.`);
          bid = 0;
        }
        if (cancelled) return;
        setGameState((latest) => {
          if (turnKey(latest) !== key) return latest;
          return makeBid(latest, bid);
        });
        return;
      }

      // playing
      let chosen: SimpleMove | null;
      try {
        chosen = await botDecideMove(snapshot, seat, level, behaviorsRef.current?.[seat]);
      } catch (error) {
        console.error("Bot move failed; using liveness safety move.", error);
        chosen = null; // resolveAiMove izvēlēsies drošības gājienu
      }
      if (cancelled) return;

      // Loud log arī klusi-nelegālam bota gājienam (core to noraidītu, atgriežot nemainītu stāvokli;
      // resolveAiMove citādi to klusi aizstātu ar drošības gājienu).
      if (chosen && !tryAdvance(snapshot, chosen)) {
        console.error("Bot move was illegal/rejected; using liveness safety move.");
      }

      const botMove = chosen;
      setGameState((latest) => {
        if (turnKey(latest) !== key) return latest;
        // resolveAiMove garantē progresu: bota gājiens, ja virza spēli; citādi liveness drošības
        // gājiens — kārta nekad neiestrēgst.
        return resolveAiMove(latest, botMove);
      });
    };

    const delay = pauseAfterStrike(gameState.phase === "bidding" ? 800 : 1000, hasJustStruck ? 0 : undefined);
    const timer = window.setTimeout(() => {
      void runAiTurn();
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentPlayer, gameState.phase, gameState.currentPlayerIndex, hasJustStruck, isProcessingTrick, setGameState]);

  const makeHumanBid = (bid: number) => {
    audio.play("bidClick");
    setGameState((latest) => makeBid(latest, bid));
  };

  const handleTileClick = (tile: DominoTile) => {
    if (!currentPlayer || currentPlayer.isAI || gameState.phase !== "playing") return;
    if (isProcessingTrick) return;

    const invalidReason = getCoreInvalidMoveReason(currentPlayer, tile, {
      leadTile: gameState.leadTile,
      requiredNumber: gameState.requiredNumber,
      isTrumpLead: gameState.isTrumpLead,
      isAceLead: gameState.isAceLead,
      highestTrumpPriorityInTrick: highestTrumpPriorityInTrick(gameState)
    });

    if (invalidReason) {
      setInvalidMessage(getInvalidMoveMessage(invalidReason, labels));
      window.setTimeout(() => setInvalidMessage(null), 2000);
      return;
    }

    if (gameState.currentTrick.length === 0 && !isTrump(tile) && tile.side1 !== tile.side2) {
      setPendingNumberTile(tile);
      return;
    }

    commitTile(tile);
  };

  const resetGameUiState = () => {
    clearCompletionTimer();
    clearGlowTimer();
    clearBurstTimer();
    clearTimer(phaseDialogTimerRef);
    setIsProcessingTrick(false);
    setPendingNumberTile(null);
    setInvalidMessage(null);
    setShowRulesDialog(false);
    setShowExitDialog(false);
    setShowRoundSummary(false);
    setShowGameEnd(false);
    setLastTrickWinner(null);
    setShowWinnerGlow(false);
    setShowParticleBurst(false);
  };

  const returnToLobby = () => {
    resetGameUiState();
    onExitToLobby();
  };

  // A long game is not lost to a phone's swipe.
  useBossGameBack(isBossGame, () => {
    if (gameState.phase === "gameEnd") {
      returnToLobby();
      return "leave";
    }
    setShowExitDialog(true);
    return "stay";
  });
  useCloseWarning(exitWarning !== undefined && gameState.phase !== "gameEnd");
  const liveFaces = useBossFaces(gameState, isBossGame);

  const screen = (
    <main className="gameShell spRoomBg">
      <BackgroundMotion screen="sp-room" />
      <Atmosphere place="table" />
      <Decor place="table" full={false} />
      <TileDown value={down}>
      {isPhonePortrait ? (
        <SpMobileTable
          labels={labels}
          gameState={gameState}
          lightning={lightning}
          eye={eye}
          faces={faces}
          humanTitle={humanProfile.title}
          looks={looks}
          emblem={emblem}
          eyeButton={<EyeControls eye={tableEye} place={PHONE_EYE.bots} />}
          asksAt={(seat) => eyeAsks(tableEye, seat)}
          validTileKeys={validTileKeySet}
          recommendedTileKey={recommendedMove?.key ?? null}
          recommendedDeclaredNumber={recommendedMove?.declaredNumber}
          isViewerTurn={isViewerTurn}
          onTileClick={handleTileClick}
          onLeave={openExitDialog}
          onUseHint={hintsAllowed > 0 && isAuthed ? useHint : undefined}
          hintsRemaining={hintsRemaining}
          hintEnabled={mayAskHint}
          hintComputing={hintComputing}
        />
      ) : (
      <div className="stageClip">
        <div
          className="fixedStage"
          style={{
            left: stageLayout.left,
            top: stageLayout.top,
            transform: `scale(${stageLayout.scale})`,
            transformOrigin: "top left"
          }}
          aria-label={labels.gameTableLabel}
        >
          <GameTable gameState={gameState} looks={looks} emblem={emblem} labels={labels} />

          <PlayerSeat
            gameState={gameState}
            labels={labels}
            player={gameState.players[1]}
            seatIndex={1}
            lightning={lightning}
            eye={eye}
            avatarUrl={faces[1]}
            loadout={looks[1]}
            isWinnerGlow={showWinnerGlow && lastTrickWinner === 1}
          />
          <PlayerSeat
            gameState={gameState}
            labels={labels}
            player={gameState.players[2]}
            seatIndex={2}
            lightning={lightning}
            eye={eye}
            avatarUrl={faces[2]}
            loadout={looks[2]}
            isWinnerGlow={showWinnerGlow && lastTrickWinner === 2}
          />
          <PlayerSeat
            gameState={gameState}
            labels={labels}
            player={gameState.players[3]}
            seatIndex={3}
            lightning={lightning}
            eye={eye}
            avatarUrl={faces[3]}
            loadout={looks[3]}
            isWinnerGlow={showWinnerGlow && lastTrickWinner === 3}
          />
          <PlayerSeat
            gameState={gameState}
            avatarUrl={faces[0]}
            humanTitle={humanProfile.title}
            loadout={looks[0]}
            labels={labels}
            player={gameState.players[0]}
            seatIndex={0}
            lightning={lightning}
            validTileKeys={validHumanTiles}
            recommendedTileKey={recommendedMove?.key ?? null}
            recommendedDeclaredNumber={recommendedMove?.declaredNumber}
            isWinnerGlow={showWinnerGlow && lastTrickWinner === 0}
            onTileClick={handleTileClick}
            onUseHint={hintsAllowed > 0 && isAuthed ? useHint : undefined}
            hintsRemaining={hintsRemaining}
            hintEnabled={mayAskHint}
            hintComputing={hintComputing}
          />

          <EyeControls eye={tableEye} place={DESKTOP_EYE} />
          <InfoPanel gameState={gameState} looks={looks} labels={labels} />
          {showParticleBurst ? <ParticleBurst /> : null}
          {invalidMessage ? (
            <div className="toast" role="status">
              {invalidMessage}
            </div>
          ) : null}
        </div>
      </div>
      )}

      <LightningNews labels={labels} revealed={lightning.revealed} nameOf={nameOf} />
      {eye.mayCome ? <EyeNews eye={eye} nameOf={nameOf} /> : null}
      <SlamEffect moment={moment} play={play} live roundWindow onCue={onCue} />
      {eye.mayCome ? <EyeEffect eye={eye} moment={moment} lightning={{ ...lightning, newest: frame.newest }} live /> : null}
      </TileDown>
      <Entrances opening={botsOpening(lookSeed, gameState, looks[0], isPhonePortrait)} seats={isPhonePortrait ? [0, 1, 2, 3] : [1, 2, 3, 0]} />

      {!isPhonePortrait ? (
        <TableControls
          audio={audio}
          labels={labels}
          onRules={() => {
            audio.play("uiClick");
            setShowRulesDialog(true);
          }}
          onExit={openExitDialog}
        />
      ) : null}

      <Presence open={gameState.phase === "bidding" && !!currentPlayer && !currentPlayer.isAI}>
        {/* In the middle of the window it would lie over tiles of the bots, and one of them may be open before the bid. */}
        <BidDialog labels={labels} place={eye.mayCome ? (isPhonePortrait ? phoneTablePlace(phoneLayout) : desktopTablePlace(stageLayout)) : undefined} eye={tableEye.use?.state} onBid={makeHumanBid} />
      </Presence>

      <Presence open={showRulesDialog}>
        <RulesDialog
          audio={audio}
          labels={labels}
          onClose={() => setShowRulesDialog(false)}
        />
      </Presence>

      <Presence open={!!pendingNumberTile}>
        <NumberDialog
          tile={pendingNumberTile!}
          audio={audio}
          labels={labels}
          onCancel={() => setPendingNumberTile(null)}
          onChoose={(number) => {
            const tile = pendingNumberTile;
            setPendingNumberTile(null);
            if (tile) commitTile(tile, number);
          }}
        />
      </Presence>

      <Presence open={showRoundSummary && gameState.phase === "roundEnd"}>
        <RoundSummaryDialog
          gameState={gameState}
          looks={looks}
          faces={isBossGame ? faces : undefined}
          audio={audio}
          labels={labels}
          onContinue={() => {
            setShowRoundSummary(false);
            setGameState((latest) => startNextRound(latest));
          }}
        />
      </Presence>

      <VictoryFirst victory={victory} winner={winner} labels={labels}>
        <EndWindow open={showGameEnd && gameState.phase === "gameEnd"}>
          <GameEndDialog
            gameState={gameState}
            looks={looks}
            faces={isBossGame ? faces : undefined}
            audio={audio}
            labels={labels}
            spAward={spAward ?? null}
            outcome={outcome}
            onClose={returnToLobby}
            review={endedReview === null ? undefined : { source: { from: "table", review: endedReview.review }, played: { ...endedReview, isLast: true }, owned, getToken: getToken ?? NO_TOKEN }}
          />
        </EndWindow>
      </VictoryFirst>

      <Presence open={showExitDialog}>
        <ExitDialog
          audio={audio}
          labels={labels}
          warning={exitWarning}
          onCancel={() => setShowExitDialog(false)}
          onExit={returnToLobby}
        />
      </Presence>
    </main>
  );
  return <LiveFaces faces={liveFaces}>{screen}</LiveFaces>;
}

/** While something would be lost with the game, closing or reloading the page asks first. */
function useCloseWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

function GameTable({
  gameState,
  looks,
  emblem,
  labels
}: {
  readonly gameState: GameState;
  readonly looks: SeatLooks;
  readonly emblem: TableEmblem;
  readonly labels: AppStrings;
}) {
  return (
    <section className="table" aria-label={labels.currentTrickLabel}>
      <EmblemPicture className="tableLogo" emblem={emblem} round={spRoundSeen(gameState)} />
      <div className="tableContent">
        {gameState.currentTrick.length === 0 ? (
          gameState.leadTile && gameState.phase === "playing" ? (
            <TrickInfo gameState={gameState} labels={labels} />
          ) : null
        ) : (
          <>
            {gameState.leadTile ? <TrickInfo gameState={gameState} labels={labels} /> : null}
            <div className="playedWrap">
              {gameState.currentTrick.map((play) => {
                const player = gameState.players[play.playerIndex];
                return (
                  <PlayedTileWithLabel
                    key={`${play.playerIndex}-${tileKey(play.tile)}`}
                    tile={play.tile}
                    look={looks[play.playerIndex]}
                    playerName={player?.name ?? labels.fallbackPlayerName}
                    declaredNumber={play.declaredNumber}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function TrickInfo({
  gameState,
  labels
}: {
  readonly gameState: GameState;
  readonly labels: AppStrings;
}) {
  let label = "";
  let className = "trickInfo";
  if (gameState.isTrumpLead) {
    label = ` ${labels.trump}`;
    className += " danger";
  } else if (gameState.isAceLead) {
    label = ` ${labels.ace}`;
    className += " gold";
  } else if (gameState.requiredNumber !== undefined) {
    label = ` ${labels.required}: ${gameState.requiredNumber}`;
    className += " green";
  }

  return label ? <div className={className}>{label}</div> : null;
}

function PlayedTileWithLabel({
  tile,
  look,
  playerName,
  declaredNumber
}: {
  readonly tile: DominoTile;
  /** What the player who put it down wears. */
  readonly look: PublicLoadout | undefined;
  readonly playerName: string;
  readonly declaredNumber?: number | undefined;
}) {
  return (
    <div className="playedTileWithLabel">
      <div className="playedName">{playerName}</div>
      <DominoTileView tile={tile} isPlayable look={look} />
      {declaredNumber !== undefined ? <div className="declaredNumber">{declaredNumber}</div> : null}
    </div>
  );
}

function ParticleBurst() {
  return (
    <div className="particleLayer" aria-hidden="true">
      {Array.from({ length: 30 }).map((_, index) => (
        <span
          className="particle"
          key={index}
          style={{
            "--angle": `${(index / 30) * 360 + seededNoise(index) * 28}deg`,
            "--distance": `${150 * (0.8 + seededNoise(index + 40) * 0.4)}px`,
            "--radius": `${3 + seededNoise(index + 80) * 5}px`
          } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

function useStageContainLayout(): StageContainLayout {
  const [layout, setLayout] = useState<StageContainLayout>(() => getStageContainLayout());

  useEffect(() => {
    const update = () => {
      setLayout(getStageContainLayout());
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return layout;
}

function getStageContainLayout(): StageContainLayout {
  if (typeof window === "undefined") {
    return { scale: 1, left: 0, top: 0 };
  }

  const height = window.innerHeight - frameTop();
  const scale = Math.min(window.innerWidth / CANVAS_WIDTH, height / CANVAS_HEIGHT);
  return {
    scale,
    left: (window.innerWidth - CANVAS_WIDTH * scale) / 2,
    top: (height - CANVAS_HEIGHT * scale) / 2
  };
}

function getInvalidMoveMessage(reason: InvalidMoveReason, labels: AppStrings): string {
  if (reason.code === "trump-required" || reason.code === "stronger-trump-required") {
    return labels.invalidTrumpMove;
  }

  if (
    (reason.code === "required-number-required" ||
      reason.code === "required-number-or-trump-required") &&
    reason.requiredNumber !== undefined
  ) {
    return formatTemplate(labels.invalidRequiredMove, { number: String(reason.requiredNumber) });
  }

  return labels.invalidMove;
}

function formatTemplate(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, value),
    template
  );
}

function seededNoise(seed: number): number {
  const value = Math.sin(seed * 12.9898 + 42) * 43758.5453;
  return value - Math.floor(value);
}
