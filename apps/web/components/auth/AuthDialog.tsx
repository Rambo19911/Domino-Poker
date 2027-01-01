"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { AVATAR_IDS, avatarFilePath } from "@domino-poker/shared";

import { apiForgotPassword } from "../../lib/auth/authApi";
import type {
  AuthResult,
  AuthUser,
  LoginInput,
  ProfileInput,
  RegisterInput,
  TokenUser
} from "../../lib/auth/authApi";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import { prepareAvatar } from "../../lib/auth/avatarUpload";
import { cupTexts } from "../../lib/cup/texts";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { TextField } from "../ui/TextField";
import { NewPasswordField } from "./NewPasswordField";
import { PasswordField } from "./PasswordField";
import { StatisticsPanel } from "./StatisticsPanel";
import type { AuthStatus } from "../../lib/auth/useAuthUser";
import { emailLocale, type AppStrings, type Locale } from "../../lib/i18n";
import { PRIVACY_URL } from "../../lib/site";
import type { ShopTabId } from "../../lib/store/shopTabs";
import { shopTexts } from "../../lib/store/texts";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { DEFAULT_THEME, itemOfTheme, THEME_IDS, themeOfItem } from "../../lib/theme";
import { Dialog } from "../Dialog";
import { PlayerCardDialog } from "../profile/PlayerCardDialog";
import { RecentGames } from "../review/RecentGames";
import { GrandmasterLab } from "../stats/GrandmasterLab";

type Tab = "login" | "register" | "profile" | "personalization" | "statistics" | "forgot";

export interface AuthDialogProps {
  readonly labels: AppStrings;
  /** Pašreizējā valoda — padota paroles atjaunošanas e-pasta sūtīšanai (sašaurināta uz LV/EN). */
  readonly locale: Locale;
  readonly status: AuthStatus;
  readonly user: AuthUser | null;
  readonly register: (input: RegisterInput) => Promise<AuthResult<TokenUser>>;
  readonly login: (input: LoginInput) => Promise<AuthResult<TokenUser>>;
  readonly logout: () => Promise<void>;
  readonly updateProfile: (input: ProfileInput) => Promise<AuthResult<{ user: AuthUser }>>;
  readonly uploadAvatar: (blob: Blob) => Promise<AuthResult<{ user: AuthUser; avatarVersion: number }>>;
  readonly onClose: () => void;
  /** Where a guest begins: on Log in without it. */
  readonly initialTab?: "login" | "register";
  /** Why there has to be an account, one line over the fields to register. */
  readonly reason?: ReactNode;
  /** There is an account now, new or not: said once, before `onClose`. */
  readonly onSignedIn?: () => void;
  readonly playClick?: () => void;
  /** Pašreizējā auth tokena lasītājs — "Statistika" tabs to lieto. */
  readonly getToken: () => string | undefined;
  /** What the account has in the store, and wears. */
  readonly store: UsePlayerStore;
  readonly onOpenStore: (tab: ShopTabId) => void;
  /** Why the name cannot change now (the account plays in the cup); absent: it can. */
  readonly usernameLocked?: string | null;
  /** What stands under Domino Poker's statistics in the Statistics tab: another game's numbers, kept apart from them. */
  readonly moreStatistics?: ReactNode;
}

/** The Statistics tab, one scrolling column: Domino Poker's numbers, the advanced ones, and what another game adds. */
function StatisticsTab({ labels, locale, getToken, store, user, onOpenStore, moreStatistics }: Pick<AuthDialogProps, "labels" | "locale" | "getToken" | "store" | "user" | "onOpenStore" | "moreStatistics">) {
  return (
    <div className="statsStack">
      <StatisticsPanel labels={labels} getToken={getToken} />
      {user === null ? null : <RecentGames labels={labels} account={user.publicKey} owned={store.owned} getToken={getToken} onOpenAdvisor={() => onOpenStore("advisor")} />}
      <GrandmasterLab labels={labels} locale={locale} getToken={getToken} store={store} onOpenAdvisor={() => onOpenStore("advisor")} />
      {moreStatistics}
    </div>
  );
}

const ERROR_WORDS: ReadonlyMap<string, keyof AppStrings> = new Map([
  ["username_taken", "authErrorUsernameTaken"],
  ["email_taken", "authErrorEmailTaken"],
  ["invalid_credentials", "authErrorInvalidCredentials"],
  ["invalid_input", "authErrorInvalidInput"],
  ["rate_limited", "authErrorRateLimited"],
  ["banned", "authErrorBanned"],
  ["network_error", "authErrorNetwork"],
  ["unavailable", "authResetUnavailable"]
]);

/** Maršrutē servera kļūdas kodu uz lokalizētu ziņu (nekādu hardcoded tekstu). */
function errorMessage(t: AppStrings, code: string, locale: Locale): string {
  // The words the field shows while the cup holds the name frozen: one sentence in every language.
  if (code === "username_frozen") return cupTexts(locale)("ttNameFrozen");
  return t[ERROR_WORDS.get(code) ?? "authErrorGeneric"];
}

export function AuthDialog(props: AuthDialogProps) {
  const { labels: t, status, user, initialTab = "login", onClose, onSignedIn, playClick } = props;
  const authenticated = status === "authenticated" && user !== null;
  const [tab, setTab] = useState<Tab>(authenticated ? "profile" : initialTab);
  // Who logs in has an account: the line is for Register alone.
  const reason = tab === "register" ? props.reason : undefined;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The player's own card stands in the place of this dialog; `closed`: it did, and the focus goes back to its button. */
  const [card, setCard] = useState<"never" | "open" | "closed">("never");
  const cardButton = useRef<HTMLDivElement>(null);
  const registerTab = useRef<HTMLButtonElement>(null);
  // The dialog has given the focus to its first button, Log in: Enter there would turn away from what is shown.
  useEffect(() => {
    if (initialTab === "register") registerTab.current?.focus({ preventScroll: true });
  }, [initialTab]);
  useEffect(() => {
    if (card !== "closed") return undefined;
    // After this dialog, which is drawn anew, has given the focus to its first button.
    const timer = window.setTimeout(() => cardButton.current?.querySelector("button")?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(timer);
  }, [card]);

  const selectTab = (next: Tab) => {
    if (next === tab) return;
    playClick?.();
    setError(null);
    setTab(next);
  };
  /** Logs in or registers, and closes the window once there is an account. */
  const signIn = async (ask: () => Promise<AuthResult<TokenUser>>): Promise<void> => {
    playClick?.();
    setBusy(true);
    setError(null);
    const result = await ask();
    setBusy(false);
    if (result.ok) {
      onSignedIn?.();
      onClose();
    } else {
      setError(errorMessage(t, result.error, props.locale));
    }
  };

  if (authenticated && card === "open") {
    return (
      <PlayerCardDialog
        labels={t}
        locale={props.locale}
        playerKey={user.publicKey}
        known={{ name: user.username, avatarSrc: avatarUrl(user.avatar, user.publicKey, user.avatarVersion), loadout: props.store.worn?.public }}
        ownToken={props.getToken()}
        inPlace
        playClick={playClick}
        onClose={() => setCard("closed")}
      />
    );
  }

  return (
    <Dialog
      ariaLabelledBy={reason === undefined ? "auth-dialog-title" : "auth-dialog-title auth-dialog-reason"}
      className={`alertDialog authDialog ${authenticated ? "authDialogAuthenticated" : ""} ${card === "closed" ? "dialogInPlace" : ""}`}
      onEscape={onClose}
      resetScrollOnMount
    >
      <div className="settingsHeader">
        <div className="settingsTabs" role="tablist" aria-label={t.account}>
          {authenticated ? (
            <>
              <button
                className="settingsTab"
                type="button"
                role="tab"
                aria-selected={tab === "profile"}
                onClick={() => selectTab("profile")}
              >
                {t.profile}
              </button>
              <button
                className="settingsTab"
                type="button"
                role="tab"
                aria-selected={tab === "personalization"}
                onClick={() => selectTab("personalization")}
              >
                {t.personalization}
              </button>
              <button
                className="settingsTab"
                type="button"
                role="tab"
                aria-selected={tab === "statistics"}
                onClick={() => selectTab("statistics")}
              >
                {t.statistics}
              </button>
            </>
          ) : (
            <>
              <button
                className="settingsTab"
                type="button"
                role="tab"
                aria-selected={tab === "login"}
                onClick={() => selectTab("login")}
              >
                {t.logIn}
              </button>
              <button
                ref={registerTab}
                className="settingsTab"
                type="button"
                role="tab"
                aria-selected={tab === "register"}
                onClick={() => selectTab("register")}
              >
                {t.register}
              </button>
            </>
          )}
        </div>
        <IconButton
          className="settingsCloseButton"
          label={t.close}
          onClick={onClose}
        >
          <CloseIcon />
        </IconButton>
      </div>

      <div className="authDialogBody">
      <h2 id="auth-dialog-title" className="srOnly">
        {t.account}
      </h2>

      {error !== null ? (
        <p className="authError" role="alert">
          {error}
        </p>
      ) : null}

      {tab === "login" ? (
        <>
          <CredentialsForm
            labels={t}
            submitLabel={t.logIn}
            busy={busy}
            withEmail={false}
            onSubmit={({ username, password }) => void signIn(() => props.login({ username, password }))}
          />
          <button
            type="button"
            className="textButton authForgotLink"
            onClick={() => selectTab("forgot")}
          >
            {t.forgotPassword}
          </button>
        </>
      ) : null}

      {tab === "forgot" ? (
        <ForgotPasswordForm
          labels={t}
          locale={props.locale}
          playClick={playClick}
          onBack={() => selectTab("login")}
        />
      ) : null}

      {tab === "register" ? (
        <CredentialsForm
          labels={t}
          submitLabel={t.register}
          busy={busy}
          withEmail
          reason={reason}
          onSubmit={({ username, password, email = "" }) => void signIn(() => props.register({ username, password, email: email.trim() }))}
        />
      ) : null}

      {tab === "profile" && authenticated ? (
        <div className="authMyCard" ref={cardButton}>
          <Button
            variant="secondary"
            onClick={() => {
              playClick?.();
              setCard("open");
            }}
          >
            {shopTexts(props.locale)("myPlayerCard")}
          </Button>
        </div>
      ) : null}

      {tab === "profile" && authenticated ? (
        <ProfileForm
          labels={t}
          user={user}
          busy={busy}
          usernameLocked={props.usernameLocked ?? null}
          uploadAvatar={props.uploadAvatar}
          playClick={playClick}
          onSave={async (input) => {
            playClick?.();
            setBusy(true);
            setError(null);
            const result = await props.updateProfile(input);
            setBusy(false);
            if (!result.ok) {
              setError(errorMessage(t, result.error, props.locale));
            }
          }}
          onLogout={async () => {
            playClick?.();
            await props.logout();
            onClose();
          }}
        />
      ) : null}

      {tab === "personalization" && authenticated ? (
        <PersonalizationPanel
          labels={t}
          locale={props.locale}
          store={props.store}
          playClick={playClick}
          onOpenStore={() => props.onOpenStore("table")}
        />
      ) : null}

      {tab === "statistics" && authenticated ? (
        <StatisticsTab {...props} />
      ) : null}
      </div>
    </Dialog>
  );
}

/**
 * The themes the account owns, to change quickly; the store sells the others. The choice
 * is the account's: the shell draws the page in it (`useAccountTheme`).
 */
function PersonalizationPanel({
  labels: t,
  locale,
  store: { status, owned, worn, load, wear },
  playClick,
  onOpenStore
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly store: UsePlayerStore;
  readonly playClick?: (() => void) | undefined;
  readonly onOpenStore: () => void;
}) {
  const text = shopTexts(locale);
  const [unsaved, setUnsaved] = useState(false);
  useEffect(() => void load(), [load]);

  const theme = themeOfItem(worn?.loadout.theme);
  const themes = THEME_IDS.map((id) => ({ id, item: itemOfTheme(id) })).filter(({ id, item }) => id === DEFAULT_THEME || (item !== undefined && owned?.includes(item.id)));
  const choose = async (itemId: string | undefined): Promise<void> => {
    playClick?.();
    setUnsaved(false);
    setUnsaved(!(await wear("theme", itemId)));
  };

  return (
    <div className="personalizationPanel">
      <p className="settingsTabDescription">{t.personalizationDescription}</p>
      {status === "failed" ? (
        <div className="themesFailed" role="alert">
          <p>{text("loadFailed")}</p>
          <Button onClick={() => void load()}>{text("tryAgain")}</Button>
        </div>
      ) : (
        <fieldset className="themeOptions" disabled={status === "loading"}>
          <legend className="srOnly">{t.themeLabel}</legend>
          {themes.map(({ id, item }) => (
            <label className={`themeOption ${theme === id ? "selected" : ""}`} key={id}>
              <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => void choose(item?.id)} />
              <span className={`themeSwatch theme-${id}`} aria-hidden="true" />
              <span className="themeOptionName">{item?.name ?? text("defaultLook")}</span>
            </label>
          ))}
        </fieldset>
      )}
      {unsaved ? (
        <p className="authError" role="alert">
          {text("saveFailed")}
        </p>
      ) : null}
      <button type="button" className="textButton themesMore" onClick={onOpenStore}>
        {text("moreInStore")}
      </button>
    </div>
  );
}

function CredentialsForm({
  labels: t,
  submitLabel,
  withEmail,
  busy,
  reason,
  onSubmit
}: {
  readonly labels: AppStrings;
  readonly submitLabel: string;
  readonly withEmail: boolean;
  readonly busy: boolean;
  readonly reason?: ReactNode;
  readonly onSubmit: (values: { username: string; password: string; email?: string }) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");

  return (
    <form
      className="authForm"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ username, password, ...(withEmail ? { email } : {}) });
      }}
    >
      {reason === undefined ? null : (
        <p id="auth-dialog-reason" className="authNotice">
          {reason}
        </p>
      )}
      <TextField
        label={t.username}
        type="text"
        autoComplete="username"
        value={username}
        maxLength={20}
        onChange={(event) => setUsername(event.currentTarget.value)}
        required
        hint={withEmail ? t.usernameHint : undefined}
      />
      {withEmail ? (
        <NewPasswordField labels={t} label={t.password} value={password} onChange={setPassword} />
      ) : (
        <PasswordField labels={t} label={t.password} autoComplete="current-password" value={password} onChange={setPassword} />
      )}
      {withEmail ? (
        <TextField
          label={t.email}
          type="email"
          autoComplete="email"
          value={email}
          maxLength={254}
          onChange={(event) => setEmail(event.currentTarget.value)}
          required
        />
      ) : null}
      <button className="primaryButton authSubmit" type="submit" disabled={busy}>
        {submitLabel}
      </button>
      {withEmail ? (
        <a className="textButton authForgotLink" href={PRIVACY_URL} target="_blank" rel="noopener">
          {t.privacy}
        </a>
      ) : null}
    </form>
  );
}

function ProfileForm({
  labels: t,
  user,
  busy,
  usernameLocked,
  uploadAvatar,
  playClick,
  onSave,
  onLogout
}: {
  readonly labels: AppStrings;
  readonly user: AuthUser;
  readonly busy: boolean;
  readonly usernameLocked: string | null;
  readonly uploadAvatar: (blob: Blob) => Promise<AuthResult<{ user: AuthUser; avatarVersion: number }>>;
  readonly playClick?: (() => void) | undefined;
  readonly onSave: (input: ProfileInput) => void;
  readonly onLogout: () => void;
}) {
  const [username, setUsername] = useState(user.username);
  const [avatar, setAvatar] = useState(user.avatar);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    playClick?.();
    setUploadError(null);
    const prepared = await prepareAvatar(file);
    if (!prepared.ok) {
      setUploadError(avatarErrorMessage(t, prepared.error));
      return;
    }
    setUploadBusy(true);
    const result = await uploadAvatar(prepared.blob);
    setUploadBusy(false);
    if (result.ok) {
      setAvatar("custom"); // serveris iestatīja avatar='custom'
    } else {
      setUploadError(result.status === 429 ? t.authErrorRateLimited : t.avatarErrorUpload);
    }
  };

  return (
    <form
      className="authForm"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ username, avatar });
      }}
    >
      {/* Lauks + brīdinājums vienā ietinējā, lai brīdinājums paliek TIEŠI zem lauka
          (6px), nevis saņem `.authForm` 14px atstarpi kā atsevišķa rinda. */}
      <div className="authUsernameField">
        <TextField
          label={t.username}
          type="text"
          value={username}
          maxLength={20}
          onChange={(event) => setUsername(event.currentTarget.value)}
          required
          disabled={usernameLocked !== null}
          hint={usernameLocked ?? t.usernameHint}
        />
        {/* Brīdinājums TIKAI tad, kad vārds reāli mainīts: lietotājvārds ir arī
            ielogošanās identifikators, tāpēc maiņa maina ielogošanās datus.
            `role="status"` (pieklājīgs paziņojums, ne agresīvs alert — tā ir seku
            informācija, ne kļūda). */}
        {username.trim() !== user.username ? (
          <small className="authWarning" role="status">{t.usernameChangeWarning}</small>
        ) : null}
      </div>

      <fieldset className="avatarPicker">
        <legend>{t.chooseAvatar}</legend>
        {uploadError !== null ? (
          <p className="authError" role="alert">{uploadError}</p>
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png"
          className="srOnly"
          onChange={(event) => {
            void handleFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = ""; // ļauj atkārtoti izvēlēties to pašu failu
          }}
        />
        <div className="avatarGrid">
          {/* Custom avatara augšupielādes poga (apaļš lauks ar fotoaparāta ikonu). */}
          <button
            type="button"
            className="avatarOption avatarUploadButton"
            aria-label={t.avatarUpload}
            title={t.avatarUpload}
            disabled={uploadBusy || busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <CameraIcon />
          </button>
          {/* Pašreizējais augšupielādētais avatars (ja ir). */}
          {avatar === "custom" ? (
            <button
              type="button"
              className="avatarOption selected"
              aria-pressed
              aria-label={t.avatarUpload}
              onClick={() => fileInputRef.current?.click()}
            >
              <img src={avatarUrl("custom", user.publicKey, user.avatarVersion)} alt="" />
            </button>
          ) : null}
          {AVATAR_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={`avatarOption ${id === avatar ? "selected" : ""}`}
              aria-pressed={id === avatar}
              aria-label={id}
              onClick={() => setAvatar(id)}
            >
              <img src={avatarFilePath(id)} alt="" />
            </button>
          ))}
        </div>
      </fieldset>

      <div className="dialogActions authProfileActions">
        <button className="textButton" type="button" onClick={onLogout} disabled={busy}>
          {t.logOut}
        </button>
        <button className="mpPrimaryButton" type="submit" disabled={busy || uploadBusy}>
          {t.saveChanges}
        </button>
      </div>
    </form>
  );
}

/** TitleId → lokalizēta avatara augšupielādes kļūda. */
function avatarErrorMessage(t: AppStrings, error: "type" | "too_large" | "too_small" | "decode"): string {
  switch (error) {
    case "type":
      return t.avatarErrorType;
    case "too_large":
      return t.avatarErrorTooLarge;
    case "too_small":
      return t.avatarErrorTooSmall;
    default:
      return t.avatarErrorDecode;
  }
}

function CameraIcon() {
  return (
    <svg className="avatarCameraIcon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function ForgotPasswordForm({
  labels: t,
  locale,
  playClick,
  onBack
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly playClick?: (() => void) | undefined;
  readonly onBack: () => void;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // Ģeneriskā apstiprinājuma ekrāns (rādīts neatkarīgi no tā, vai konts pastāv).
  if (sent) {
    return (
      <div className="authForm">
        <p className="authNotice" role="status">{t.forgotPasswordSent}</p>
        <div className="dialogActions">
          <button className="mpPrimaryButton" type="button" onClick={onBack}>
            {t.backToLogin}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="authForm"
      onSubmit={async (event) => {
        event.preventDefault();
        playClick?.();
        setBusy(true);
        setError(null);
        const result = await apiForgotPassword(email.trim(), emailLocale(locale));
        setBusy(false);
        if (result.ok) {
          setSent(true); // ģeneriska atbilde — neatklājam konta esamību
        } else if (result.status === 503) {
          setError(t.authResetUnavailable);
        } else if (result.status === 429) {
          setError(t.authErrorRateLimited);
        } else {
          setError(errorMessage(t, result.error, locale));
        }
      }}
    >
      <p className="authNotice">{t.forgotPasswordIntro}</p>
      {error !== null ? (
        <p className="authError" role="alert">{error}</p>
      ) : null}
      <TextField
        label={t.email}
        type="email"
        autoComplete="email"
        value={email}
        maxLength={254}
        onChange={(event) => setEmail(event.currentTarget.value)}
        required
      />
      <div className="dialogActions authProfileActions">
        <button className="textButton" type="button" onClick={onBack} disabled={busy}>
          {t.backToLogin}
        </button>
        <button className="mpPrimaryButton" type="submit" disabled={busy}>
          {t.sendResetLink}
        </button>
      </div>
    </form>
  );
}
