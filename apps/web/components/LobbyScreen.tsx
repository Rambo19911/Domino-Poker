"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AudioControls } from "./AudioControls";
import { ContactForm } from "./ContactForm";
import { AuthDialog } from "./auth/AuthDialog";
import { LobbyProfile } from "./auth/LobbyProfile";
import { Dialog } from "./Dialog";
import { InstallPrompt } from "./InstallPrompt";
import { LeaderboardDialog, TrophyIcon } from "./LeaderboardDialog";
import { CoinGif } from "./CoinGif";
import { CompactLobbyPanel, LobbyWheel } from "./LobbyWheel";
import type { CupArenaState } from "../lib/cup/useCupArena";
import type { CupTableApi } from "../lib/cup/table/useCupTable";
import { inPlay } from "../lib/cup/useCup";
import { CupArena, type ArenaOrigin } from "./cup/CupArena";
import { CupCompactBranch, CupWheelBranch } from "./cup/CupBranch";
import { DailyTasksDialog, DailyTasksIcon } from "./DailyTasksDialog";
import { StoreDialog, StoreIcon } from "./StoreDialog";
import { SlotsDialog, SlotsIcon, useSlotsAvailable } from "./SlotsDialog";
import { HelpIcon, RulesDialog } from "./RulesDialog";
import { useDailyTasks } from "../lib/daily/useDailyTasks";
import { useWeeklyTasks } from "../lib/weekly/useWeeklyTasks";
import { Presence } from "./usePresence";
import { CloseIcon } from "./ui/CloseIcon";
import { IconButton } from "./ui/IconButton";

import { SP_REWARDS } from "@domino-poker/shared";
import type { BotDifficulty } from "../lib/bot/difficulty";
import { avatarUrl } from "../lib/auth/avatarUrl";
import type { UseAuthUser } from "../lib/auth/useAuthUser";
import { branchView } from "../lib/cup/branchView";
import { cupFormat } from "../lib/cup/format";
import { cupTexts } from "../lib/cup/texts";
import type { UseCup } from "../lib/cup/useCup";
import {
  getAppStrings,
  isLocale,
  locales,
  type AppStrings,
  type Locale
} from "../lib/i18n";
import { getPublicChrome } from "../lib/publicNav";
import { GlassSettingsPanel } from "./GlassSettingsPanel";
import { PUBLIC_PAGES, PUBLIC_ROUTES, publicLocaleFor } from "../lib/site";
import type { AudioSettings } from "../lib/useAudioSettings";

const minRoundCount = 1;
const maxRoundCount = 50;

/**
 * Lobby ekrānam vajadzīgā auth daļa. `getToken` ir iekļauts (Leaderboard dialogam
 * vajag bearer "manai vietai"), bet `token`/`refresh` NETIEK padoti — tie pieder
 * `AppShell` router/sesijas slānim.
 */
type LobbyAuth = Pick<
  UseAuthUser,
  | "status"
  | "user"
  | "stats"
  | "rankBadge"
  | "balance"
  | "register"
  | "login"
  | "logout"
  | "updateProfile"
  | "uploadAvatar"
  | "getToken"
  | "applyBalance"
>;

/**
 * SP galvenais lobby ekrāns: virsraksts + profila/riteņa saturs + iestatījumu/
 * noteikumu/auth dialogi. Dialogu atvērtības stāvoklis ir lokāls šim ekrānam
 * (`AppShell` paliek tikai router + sesijas persistence). Ekrāna pārslēgšana un
 * raundu skaits plūst no `AppShell` caur callback/props.
 */
export function LobbyScreen({
  audio,
  labels: t,
  locale,
  auth,
  cup,
  cupArena,
  cupTable,
  tasksRefreshSignal,
  selectedRoundCount,
  onRoundCountChange,
  difficulty,
  onDifficultyChange,
  onStartSinglePlayer,
  onStartMultiplayer,
  onPlayWeeklyBoss,
  onLocaleChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly auth: LobbyAuth;
  /** The Weekly Cup as the client knows it. Nothing of it is drawn while the server has none. */
  readonly cup: UseCup;
  /** Whether the cup's layer is open, and the two ways to change that. */
  readonly cupArena: CupArenaState;
  readonly cupTable: CupTableApi | null;
  /** Palielinās pēc katras SP spēles pabeigšanas → dienas + nedēļas uzdevumu progress atsvaidzinās. */
  readonly tasksRefreshSignal: number;
  readonly selectedRoundCount: number;
  readonly onRoundCountChange: (count: number) => void;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
  readonly onStartSinglePlayer: () => void;
  readonly onStartMultiplayer: () => void;
  /** Palaiž nedēļas boss uzdevuma speciālo istabu ar doto raundu skaitu (30/50). */
  readonly onPlayWeeklyBoss: (rounds: number) => void;
  readonly onLocaleChange: (locale: Locale) => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const isAuthed = auth.status === "authenticated";
  // Publiskā satura valoda: 21 UI valoda sašaurināta uz divām indeksējamām (sk. 8.3).
  const publicLocale = publicLocaleFor(locale);
  const publicChrome = getPublicChrome(publicLocale);
  // Slots ir darbvirsmas-tikai un tikai reģistrētiem. Ikonu jau paslēpj CSS/`isAuthed`,
  // bet JAU ATVĒRTS dialogs jāaizver arī tad, ja logs sarūk vai sesija beidzas — spēle
  // liek īstas monētas, tāpēc to nedrīkst atstāt lietojamu ārpus saviem vārtiem.
  const slotsAvailable = useSlotsAvailable();
  useEffect(() => {
    if (slotsOpen && (!slotsAvailable || !isAuthed)) setSlotsOpen(false);
  }, [slotsOpen, slotsAvailable, isAuthed]);
  // Dienas uzdevumi tikai ielogotiem. Fetch pie mount (lobija atgriešanās pēc SP spēles
  // remontē šo ekrānu → progress atsvaidzinās); ikona pulsē, kad kāda balva savācama.
  const daily = useDailyTasks(auth.getToken, isAuthed, tasksRefreshSignal);
  const weekly = useWeeklyTasks(auth.getToken, isAuthed, tasksRefreshSignal);
  // Ikona pulsē, ja KĀDA no dienas/nedēļas balvām ir savācama.
  const anyTaskClaimable = daily.anyClaimable || weekly.anyClaimable;

  const openAuth = () => {
    audio.play("uiClick");
    setAuthOpen(true);
  };

  // Weekly Cup: a branch on the wheel while there is a cup, and its layer over the lobby.
  const cupNow = cup.data.status === "ready" ? cup.data.cup : null;
  const cupBranch = useMemo(
    () => (cupNow === null ? null : { view: branchView(cupNow, cupTexts(locale), cupFormat(locale)), t: cupTexts(locale) }),
    [cupNow, locale]
  );
  // The layer is for a cup: a server without one has nothing to show in it.
  const cupArenaOpen = cupArena.open && cup.data.status !== "absent";
  const leaveCupArena = cupArena.leave;
  useEffect(() => {
    if (cupArena.open && cup.data.status === "absent") leaveCupArena();
  }, [cupArena.open, cup.data.status, leaveCupArena]);
  const [cupOrigin, setCupOrigin] = useState<ArenaOrigin>({ branch: null, wheel: null });
  // The page stops scrolling under the layer. Where it had a scrollbar, the
  // scrollbar's room is kept, so nothing jumps sideways as the layer opens.
  const [cupKeepsGutter, setCupKeepsGutter] = useState(false);
  const openCupArena = () => {
    audio.play("uiClick");
    setCupOrigin({ branch: rectOf("[data-cup-branch]"), wheel: rectOf(".modeWheel, .compactLobbyLogo") });
    setCupKeepsGutter(window.innerWidth > document.documentElement.clientWidth);
    cupArena.enter();
  };
  // Focus goes back to the branch the layer was opened from.
  const cupWasOpen = useRef(false);
  useEffect(() => {
    if (cupWasOpen.current && !cupArenaOpen) visibleElement("[data-cup-branch]")?.focus({ preventScroll: true });
    cupWasOpen.current = cupArenaOpen;
  }, [cupArenaOpen]);

  return (
    <main className="lobbyShell" data-cup-open={cupArenaOpen ? (cupKeepsGutter ? "gutter" : "plain") : undefined}>
      <header className="lobbyTopBar">
        {auth.status !== "authenticated" ? (
          <IconButton
            className="lobbyLoginButton"
            label={t.logIn}
            title={t.logIn}
            onClick={openAuth}
          >
            <LoginIcon />
          </IconButton>
        ) : null}
        <IconButton
          className="lobbyHelpButton"
          label={t.rules}
          title={t.rules}
          onClick={() => {
            audio.play("uiClick");
            setRulesOpen(true);
          }}
        >
          <HelpIcon />
        </IconButton>
        <IconButton
          className="lobbyLeaderboardButton"
          label={t.leaderboard}
          title={t.leaderboard}
          onClick={() => {
            audio.play("uiClick");
            setLeaderboardOpen(true);
          }}
        >
          <TrophyIcon />
        </IconButton>
        {isAuthed ? (
          <IconButton
            className={
              anyTaskClaimable ? "lobbyDailyButton dailyPulse" : "lobbyDailyButton"
            }
            label={t.tasks}
            title={t.tasks}
            data-claimable={anyTaskClaimable || undefined}
            onClick={() => {
              audio.play("uiClick");
              setDailyOpen(true);
            }}
          >
            <DailyTasksIcon />
          </IconButton>
        ) : null}
        <IconButton
          className="lobbyStoreButton"
          label={t.store}
          title={t.store}
          onClick={() => {
            audio.play("uiClick");
            setStoreOpen(true);
          }}
        >
          <StoreIcon />
        </IconButton>
        {isAuthed ? (
          <IconButton
            className="lobbySlotsButton"
            label={t.slots}
            title={t.slots}
            onClick={() => {
              audio.play("uiClick");
              setSlotsOpen(true);
            }}
          >
            <SlotsIcon />
          </IconButton>
        ) : null}
        <IconButton
          className="lobbySettingsButton"
          label={t.settings}
          onClick={() => {
            audio.play("uiClick");
            setSettingsOpen(true);
          }}
        >
          <SettingsIcon />
        </IconButton>
      </header>

      <section className="lobbyContent" aria-labelledby="lobby-title" inert={cupArenaOpen}>
        <h1 className="srOnly" id="lobby-title">{t.lobbyTitle}</h1>
        <LobbyProfile
          labels={t}
          status={auth.status}
          user={auth.user}
          {...(auth.stats ? { stats: { wins: auth.stats.wins, losses: auth.stats.losses } } : {})}
          rankBadge={auth.rankBadge}
          balance={auth.balance}
          onOpen={openAuth}
        />
        <LobbyWheel
          disabled={false}
          labels={t}
          maxRoundCount={maxRoundCount}
          minRoundCount={minRoundCount}
          onRoundCountChange={onRoundCountChange}
          onStartSinglePlayer={onStartSinglePlayer}
          onStartMultiplayer={onStartMultiplayer}
          selectedRoundCount={selectedRoundCount}
          branch={
            cupBranch === null ? null : (
              <CupWheelBranch view={cupBranch.view} t={cupBranch.t} now={cup.serverNow} onOpen={openCupArena} />
            )
          }
        />

        <CompactLobbyPanel
          disabled={false}
          labels={t}
          maxRoundCount={maxRoundCount}
          minRoundCount={minRoundCount}
          onRoundCountChange={onRoundCountChange}
          onStartSinglePlayer={onStartSinglePlayer}
          onStartMultiplayer={onStartMultiplayer}
          selectedRoundCount={selectedRoundCount}
          branch={
            cupBranch === null ? null : (
              <CupCompactBranch view={cupBranch.view} t={cupBranch.t} now={cup.serverNow} onOpen={openCupArena} />
            )
          }
        />

      </section>

      {/* Redzams apraksts + rāpojamas saites uz publisko sadaļu (plāna 8.3).
          Renderēts VIENU reizi — gan `LobbyWheel` (desktop), gan `CompactLobbyPanel`
          (mobilais) ir virs tā, un CSS izšķir, kurš no tiem ir redzams.

          Novietots ĀRPUS `.lobbyContent` un piestiprināts čaulas apakšā: `.lobbyShell`
          ir `overflow: hidden`, tāpēc bloks parastā plūsmā izstumtu centrēto saturu
          ārpus skata un tiktu nogriezts. Nogriezts teksts būtu slēpšana, ko plāna 8.3
          tieši aizliedz, un tas lauztu `layout-regression` testus.

          Publiskās lapas ir tikai EN/LV, tāpēc UI valoda tiek sašaurināta ar
          `publicLocaleFor`: `lv` → `/lv`, pārējās 19 → `/en`. Saišu etiķetes ir
          galamērķa valodā, jo tur arī saturs būs tajā valodā. */}
      <aside className="lobbyAbout" aria-labelledby="lobby-about-title" inert={cupArenaOpen}>
        {/* Virsraksts un saites ir galamērķa valodā, apraksts — lietotāja UI valodā,
            tāpēc `lang` ir tikai uz tiem, kas patiešām maina valodu. */}
        <h2 className="lobbyAboutTitle" id="lobby-about-title" lang={publicLocale}>
          {publicChrome.lobbyLinksLabel}
        </h2>
        <p className="lobbyAboutText">{t.aboutDescription}</p>
        <ul className="lobbyAboutLinks">
          {PUBLIC_PAGES.map((page) => (
            <li key={page}>
              <a href={PUBLIC_ROUTES[publicLocale][page]} lang={publicLocale}>
                {publicChrome.nav[page]}
              </a>
            </li>
          ))}
        </ul>
      </aside>

      <Presence open={settingsOpen}>
        <SettingsDialog
          audio={audio}
          labels={t}
          locale={locale}
          difficulty={difficulty}
          onDifficultyChange={onDifficultyChange}
          onClose={() => setSettingsOpen(false)}
          onLocaleChange={onLocaleChange}
        />
      </Presence>

      <Presence open={rulesOpen}>
        <RulesDialog
          audio={audio}
          labels={t}
          onClose={() => setRulesOpen(false)}
        />
      </Presence>

      <Presence open={leaderboardOpen}>
        <LeaderboardDialog
          audio={audio}
          labels={t}
          getToken={auth.getToken}
          onClose={() => setLeaderboardOpen(false)}
        />
      </Presence>

      <Presence open={dailyOpen}>
        <DailyTasksDialog
          audio={audio}
          labels={t}
          state={daily.state}
          claim={daily.claim}
          weeklyState={weekly.state}
          weeklyClaim={weekly.claim}
          onPlayWeekly={(rounds) => {
            setDailyOpen(false);
            onPlayWeeklyBoss(rounds);
          }}
          onBalanceChange={auth.applyBalance}
          onClose={() => setDailyOpen(false)}
        />
      </Presence>

      <Presence open={storeOpen}>
        <StoreDialog
          audio={audio}
          labels={t}
          onClose={() => setStoreOpen(false)}
          getToken={auth.getToken}
          balance={auth.balance}
          isAuthed={isAuthed}
          onBalanceChange={auth.applyBalance}
          onRequireLogin={() => {
            setStoreOpen(false);
            openAuth();
          }}
        />
      </Presence>

      <Presence open={slotsOpen}>
        <SlotsDialog
          audio={audio}
          labels={t}
          getToken={auth.getToken}
          balance={auth.balance}
          onBalanceChange={auth.applyBalance}
          onClose={() => setSlotsOpen(false)}
        />
      </Presence>

      {/* PWA instalēšanas piedāvājums — tikai galvenajā lobby, nekad spēles laikā.
          Paslēpts, kamēr atvērts kāds dialogs (banneris ir virs modālā fona slāņa
          un citādi paliktu klikšķināms ārpus modālā konteksta). */}
      {!settingsOpen && !rulesOpen && !leaderboardOpen && !dailyOpen && !storeOpen && !slotsOpen && !authOpen && !cupArenaOpen ? (
        <InstallPrompt labels={t} />
      ) : null}

      <Presence open={cupArenaOpen}>
        <CupArena
          cup={cup}
          locale={locale}
          cancelLabel={t.cancel}
          viewer={
            auth.status === "authenticated" && auth.user !== null
              ? { id: auth.user.id, name: auth.user.username, avatarSrc: avatarUrl(auth.user.avatar, auth.user.id, auth.user.avatarVersion) }
              : null
          }
          origin={cupOrigin}
          tab={cupArena.tab}
          onTab={cupArena.setTab}
          table={cupTable}
          onClose={leaveCupArena}
          onLogin={openAuth}
          onOpenStore={() => {
            audio.play("uiClick");
            setStoreOpen(true);
          }}
        />
      </Presence>

      <Presence open={authOpen}>
        <AuthDialog
          labels={t}
          locale={locale}
          status={auth.status}
          user={auth.user}
          register={auth.register}
          login={auth.login}
          logout={auth.logout}
          updateProfile={auth.updateProfile}
          uploadAvatar={auth.uploadAvatar}
          getToken={auth.getToken}
          balance={auth.balance}
          onBalanceChange={auth.applyBalance}
          usernameLocked={inPlay(cup.data) ? cupTexts(locale)("ttNameFrozen") : null}
          playClick={() => audio.play("uiClick")}
          onClose={() => setAuthOpen(false)}
        />
      </Presence>
    </main>
  );
}

/** The first element matching the selector that is drawn: the lobby has a desktop and a compact layout in the page at once. */
function visibleElement(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.getClientRects().length > 0) return element;
  }
  return null;
}

function rectOf(selector: string): DOMRect | null {
  return visibleElement(selector)?.getBoundingClientRect() ?? null;
}

function SettingsDialog({
  audio,
  labels,
  locale,
  difficulty,
  onDifficultyChange,
  onClose,
  onLocaleChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
  readonly onClose: () => void;
  readonly onLocaleChange: (locale: Locale) => void;
}) {
  const t = getAppStrings(locale);
  const [tab, setTab] = useState<"settings" | "about">("settings");
  const handleClose = useCallback(() => {
    audio.play("uiClick");
    onClose();
  }, [audio, onClose]);

  const selectTab = (next: "settings" | "about") => {
    if (next === tab) return;
    audio.play("uiClick");
    setTab(next);
  };

  return (
    <Dialog
      ariaLabelledBy="settings-title"
      className="alertDialog settingsDialog"
      onEscape={handleClose}
      resetScrollOnMount
    >
        <h2 id="settings-title" className="srOnly">{t.settings}</h2>
        <div className="settingsHeader">
          {/* Vienkāršs 2-skatu pārslēdzējs (Settings/About), NE pilns ARIA tabs widget:
              role="group" + aria-pressed pogas → tastatūras uzvedība (Tab + Enter/Space)
              atbilst semantikai bez roving tabindex / bultiņu navigācijas. */}
          <div className="settingsTabs" role="group" aria-label={t.settings}>
            <button
              className="settingsTab"
              type="button"
              aria-pressed={tab === "settings"}
              onClick={() => selectTab("settings")}
            >
              <SettingsIcon /> {t.settings}
            </button>
            <button
              className="settingsTab"
              type="button"
              aria-pressed={tab === "about"}
              onClick={() => selectTab("about")}
            >
              {t.about}
            </button>
          </div>
          <IconButton
            className="settingsCloseButton"
            label={t.close}
            onClick={handleClose}
          >
            <CloseIcon />
          </IconButton>
        </div>

        <div className="settingsBody">
        {tab === "settings" ? (
          <>
            <div className="settingsSectionTitle">{t.difficultySection}</div>
            <p className="settingsSectionNote">
              {t.difficultyScopeNote}{" "}
              <a
                href="https://github.com/Rambo19911/Domino_Poker_MAX_BOT"
                target="_blank"
                rel="noopener noreferrer"
                className="botRepoLink"
                aria-label={t.botRepoLinkText}
              >
                {t.botRepoLinkText} <BotIcon />
              </a>
            </p>
            <DifficultySelector
              audio={audio}
              labels={t}
              difficulty={difficulty}
              onDifficultyChange={onDifficultyChange}
            />

            <div className="settingsSectionTitle">{t.audioSection}</div>
            <AudioControls audio={audio} labels={labels} />

            <div className="settingsSectionTitle">{t.glassSectionTitle}</div>
            <GlassSettingsPanel labels={t} onClick={() => audio.play("uiClick")} />

            <div className="settingsSectionTitle">{t.languageSection}</div>
            <LanguageSelector
              audio={audio}
              labels={t}
              locale={locale}
              onLocaleChange={onLocaleChange}
            />
          </>
        ) : (
          <AboutPanel labels={t} locale={locale} />
        )}
        </div>
    </Dialog>
  );
}

function AboutPanel({
  labels: t,
  locale
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
}) {
  const version = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

  return (
    <div className="aboutPanel">
      <p className="settingsTabDescription">{t.aboutDescription}</p>

      <dl className="aboutMeta">
        <div className="aboutMetaRow">
          <dt>{t.versionLabel}</dt>
          <dd>{version}</dd>
        </div>
        <div className="aboutMetaRow">
          <dt>{t.authorLabel}</dt>
          <dd>Rihards Laškovs</dd>
        </div>
        <div className="aboutMetaRow">
          <dt>{t.licenseLabel}</dt>
          <dd>Apache License 2.0</dd>
        </div>
        <div className="aboutMetaRow aboutMetaRowSupport">
          <dt>Liberapay/Github</dt>
          <dd className="aboutMetaSupportActions">
            <a
              href="https://liberapay.com/Rihards/donate"
              target="_blank"
              rel="noopener noreferrer"
              className="liberapayDonateLink"
            >
              <img alt="Donate using Liberapay" src="https://liberapay.com/assets/widgets/donate.svg" />
            </a>
            <a
              href="https://github.com/Rambo19911/Domino-Poker"
              target="_blank"
              rel="noopener noreferrer"
              className="githubRepoLink"
              aria-label="GitHub Repository"
            >
              <img
                className="githubIconStatic"
                alt="GitHub"
                src="/assets/icons/square-github.svg"
              />
              <img
                className="githubIconAnimated"
                alt="GitHub"
                src="/assets/icons/square-github_brands_beat.svg"
              />
            </a>
          </dd>
        </div>
      </dl>

      <ContactForm labels={t} locale={locale} />
    </div>
  );
}

function LanguageSelector({
  audio,
  labels,
  locale,
  onLocaleChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onLocaleChange: (locale: Locale) => void;
}) {
  return (
    <div className="languageSelector">
      <select
        aria-label={labels.language}
        value={locale}
        onChange={(event) => {
          const nextLocale = event.currentTarget.value;
          if (!isLocale(nextLocale) || nextLocale === locale) return;
          audio.play("uiClick");
          onLocaleChange(nextLocale);
        }}
      >
        {locales.map((option) => (
          <option key={option.code} value={option.code}>
            {labels[option.labelKey]}
          </option>
        ))}
      </select>
    </div>
  );
}

const DIFFICULTY_ORDER: readonly BotDifficulty[] = ["medium", "hard", "epic"];

const DIFFICULTY_META: Record<
  BotDifficulty,
  { readonly labelKey: keyof AppStrings; readonly commentKey: keyof AppStrings }
> = {
  medium: { labelKey: "difficultyMedium", commentKey: "difficultyMediumComment" },
  hard: { labelKey: "difficultyHard", commentKey: "difficultyHardComment" },
  epic: { labelKey: "difficultyEpic", commentKey: "difficultyEpicComment" }
};

function DifficultySelector({
  audio,
  labels: t,
  difficulty,
  onDifficultyChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
}) {
  const select = (next: BotDifficulty) => {
    if (next === difficulty) return;
    audio.play("uiClick");
    onDifficultyChange(next);
  };

  return (
    <div className="difficultySelector">
      <div className="difficultyOptions" role="group" aria-label={t.difficultySection}>
        {DIFFICULTY_ORDER.map((level) => (
          <button
            key={level}
            className="difficultyOption"
            type="button"
            aria-pressed={difficulty === level}
            onClick={() => select(level)}
          >
            <span className="difficultyOptionLabel">{t[DIFFICULTY_META[level].labelKey]}</span>
            <span
              className="difficultyReward"
              aria-label={`${t.coinsEarned}: +${SP_REWARDS[level]}`}
            >
              <CoinGif className="difficultyRewardIcon" />+{SP_REWARDS[level]}
            </span>
          </button>
        ))}
      </div>
      <p className="difficultyComment">{t[DIFFICULTY_META[difficulty].commentKey]}</p>
    </div>
  );
}

function SettingsIcon() {
  return <span className="settingsAssetIcon" aria-hidden="true" />;
}

function LoginIcon() {
  return <span className="loginAssetIcon" aria-hidden="true" />;
}

function BotIcon() {
  return (
    <svg
      className="botRepoIcon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <path d="M15 13v2" />
      <path d="M9 13v2" />
    </svg>
  );
}
