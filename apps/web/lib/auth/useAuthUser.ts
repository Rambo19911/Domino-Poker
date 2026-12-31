import { STARTING_COINS, type GameLanguage, type RankBadgeId } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { readLocalStorage } from "../safeStorage";
import {
  apiLogin,
  apiLogout,
  apiMe,
  apiRegister,
  apiSetLanguage,
  apiUpdateProfile,
  apiUploadAvatar,
  type AuthResult,
  type AuthUser,
  type LoginInput,
  type ProfileInput,
  type RegisterInput,
  type TokenUser,
  type UserStats
} from "./authApi";
import { retryUnanswered } from "./retryUnanswered";
import { AUTH_TOKEN_STORAGE_KEY, forgetToken, storedToken, storeToken } from "./tokenKey";
import { usePurse, type TellPurse } from "./usePurse";

export { AUTH_TOKEN_STORAGE_KEY };
/** Nobody has ever had an account in this browser: whoever logs out leaves an empty text. */
export const hasNeverSignedIn = (): boolean => readLocalStorage(AUTH_TOKEN_STORAGE_KEY) === null;

/** A page that goes on as a guest's only because nobody said who the player is asks again after so long, and when the network is back. */
export const ASK_AGAIN_MS = 30_000;

export type AuthStatus = "loading" | "anonymous" | "authenticated";

export interface UseAuthUser {
  readonly status: AuthStatus;
  readonly user: AuthUser | null;
  /** Konta MP statistika (Fāze 3); `null`, ja anonīms vai vēl nav ieskaitītu spēļu. */
  readonly stats: UserStats | null;
  /** Globālā ranga badge (Leaderboard fāze) main-lobby profilam; `null`, ja ārpus top-rangiem. */
  readonly rankBadge: RankBadgeId | null;
  /** Zelta monētu bilance (Fāze 1), as it is to be seen: without a prize that is still being shown; `null`, ja anonīms vai vēl neielādēta. */
  readonly balance: number | null;
  /** The same with that prize in it: for the slots, which keep the win of their own spin back themselves. */
  readonly wholeBalance: number | null;
  /**
   * Konta serverī saglabātā spēles valoda; `null`, ja anonīms vai vēl neielādēta.
   * Atjaunojas TIKAI sesijas iegūšanas brīžos (mount-ar-tokenu, login) un caur
   * `setLanguage` — NE parastā `refresh()`, lai atgriešanās lobby nepārslēgtu UI valodu.
   */
  readonly language: GameLanguage | null;
  /** Pašreizējais tokens (reconnect atkarībai); `null`, ja anonīms. */
  readonly token: string | null;
  register(input: RegisterInput): Promise<AuthResult<TokenUser>>;
  login(input: LoginInput): Promise<AuthResult<TokenUser>>;
  logout(): Promise<void>;
  updateProfile(input: ProfileInput): Promise<AuthResult<{ user: AuthUser }>>;
  /** Augšupielādē pielāgoto avataru (JAU klienta pusē samazinātu Blob). */
  uploadAvatar(blob: Blob): Promise<AuthResult<{ user: AuthUser; avatarVersion: number }>>;
  /** Pārlādē profilu + statistiku no `/auth/me` (piem. atgriežoties lobby pēc spēles). */
  refresh(): void;
  /** Atjauno bilanci lokāli (piem. pēc veikala pirkuma; serveris jau autoritatīvi debetēja). */
  readonly applyBalance: TellPurse;
  /** Saglabā spēles valodu serverī (tikai autentificēts; anonīmam no-op). Optimistisks. */
  setLanguage(next: GameLanguage): void;
  /** Stabils tokena lasītājs WS HELLO vajadzībām (lasa pašreizējo vērtību). */
  getToken(): string | undefined;
}

/**
 * Opcionālās autentifikācijas klienta stāvoklis (tikai React hooks, kā pārējais
 * projekts). Tokens glabājas `localStorage`; uz mount validē ar `/auth/me`.
 * Anonīms lietotājs paliek pilnībā darbspējīgs — auth ir aditīvs.
 */
export function useAuthUser(): UseAuthUser {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // getToken lasa ref, lai WS slānis vienmēr redz jaunāko tokenu bez re-render.
  const [stats, setStats] = useState<UserStats | null>(null);
  const [rankBadge, setRankBadge] = useState<RankBadgeId | null>(null);
  const [balance, setBalance, wholeBalance] = usePurse();
  const [language, setLanguageState] = useState<GameLanguage | null>(null);
  const tokenRef = useRef<string | null>(null);
  // Palielinās ar katru lietotāja valodas maiņu; novecojusi `/auth/me` atbilde
  // (kas startēja PIRMS maiņas) NEPĀRRAKSTA jaunāku user intent (race aizsardzība).
  const languageWriteSeq = useRef(0);

  // Tas pats race-aizsardzības paraugs bilancei: `applyBalance` (slotu norēķins, veikala
  // pirkums, dienas balva) raksta JAUNĀKU summu nekā `/auth/me` momentuzņēmums, kas
  // startēja agrāk. Bez šī novēlota `/auth/me` atbilde uzrakstītu veco skaitli pāri
  // svaigākajam norēķinam. Tokena pārbaude to nesedz — tokens abos gadījumos ir tas pats.
  const balanceWriteSeq = useRef(0);

  const applyToken = useCallback((next: string): void => {
    tokenRef.current = next;
    setToken(next);
    storeToken(next);
  }, []);

  // Atiestata uz anonīmu (logout / nederīgs tokens). Nesauc `apiLogout` — to dara `logout`.
  const clearAuth = useCallback((): void => {
    if (tokenRef.current !== null) forgetToken(tokenRef.current);
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setStats(null);
    setRankBadge(null);
    setBalance(null);
    setLanguageState(null);
    setStatus("anonymous");
  }, [setBalance]);

  // Privāts: ielādē profilu/statistiku/rangu no `/auth/me`.
  //  - `applyLanguage`: vai pielietot servera valodu (true: mount/login = sesijas
  //    iegūšana; false: lobby refresh).
  //  - `atMount`: the page has just come and does not know who the player is. While nobody
  //    answers (the server restarts) it asks again; when no answer says who it is, it goes on
  //    as a guest's, and asks now and then (`asGuestWith`). The token goes only with the server's own 401: a request that was cut
  //    off, by the next load of the page too, says nothing about it.
  const loadMe = useCallback(
    async (
      currentToken: string,
      options: { applyLanguage: boolean; atMount: boolean }
    ): Promise<void> => {
      const seqAtStart = languageWriteSeq.current;
      const balanceSeqAtStart = balanceWriteSeq.current;
      const result = await (options.atMount ? retryUnanswered(() => apiMe(currentToken)) : apiMe(currentToken));
      // Novecojusi atbilde pēc logout/login maiņas — ignorē.
      if (tokenRef.current !== currentToken) return;
      if (result.ok) {
        setUser(result.data.user);
        setStats(result.data.stats);
        setRankBadge(result.data.rankBadge ?? null);
        // Bilanci pieņem TIKAI tad, ja neviens jaunāks autoritatīvs raksts (norēķins,
        // pirkums, balva) nav noticis, kamēr šis `/auth/me` lidoja.
        if (balanceSeqAtStart === balanceWriteSeq.current) {
          setBalance(result.data.balance ?? null);
        }
        // Valodu pielieto TIKAI ja prasīts UN lietotājs to nav mainījis šī izsaukuma laikā.
        if (options.applyLanguage && result.data.language && seqAtStart === languageWriteSeq.current) {
          setLanguageState(result.data.language);
        }
        setStatus("authenticated");
      } else if (result.status === 401) {
        clearAuth();
      } else if (options.atMount) {
        setStatus("anonymous");
      }
    },
    [clearAuth, setBalance]
  );

  // Mount: hidratē no glabātā tokena (sesijas iegūšana → pielieto servera valodu).
  useEffect(() => {
    const stored = storedToken();
    if (stored === null) {
      setStatus("anonymous");
      return;
    }
    tokenRef.current = stored;
    setToken(stored);
    void loadMe(stored, { applyLanguage: true, atMount: true });
  }, [loadMe]);

  // Only a page that nobody has answered is a guest's and still has a token.
  const asGuestWith = status === "anonymous" ? token : null;
  useEffect(() => {
    if (asGuestWith === null) return undefined;
    const ask = (): void => void loadMe(asGuestWith, { applyLanguage: true, atMount: false });
    const again = setInterval(ask, ASK_AGAIN_MS);
    window.addEventListener("online", ask);
    return () => {
      clearInterval(again);
      window.removeEventListener("online", ask);
    };
  }, [asGuestWith, loadMe]);

  // Publisks: pārlādē profilu + statistiku (NEMaina UI valodu — applyLanguage:false;
  // pārejošu kļūmi NEizlogo — tikai 401, kā agrāk).
  const refresh = useCallback((): void => {
    const current = tokenRef.current;
    if (current === null) return;
    void loadMe(current, { applyLanguage: false, atMount: false });
  }, [loadMe]);

  const register = useCallback(
    async (input: RegisterInput): Promise<AuthResult<TokenUser>> => {
      const result = await apiRegister(input);
      if (result.ok) {
        applyToken(result.data.token);
        setUser(result.data.user);
        setStats(null); // jauns konts — vēl bez statistikas
        setRankBadge(null); // jauns konts — vēl bez ranga
        // Jauns konts saņem starta bonusu serverī (autoritatīvi); rādām to uzreiz
        // optimistiski (nākamais /auth/me apstiprina no servera).
        setBalance(STARTING_COINS);
        setLanguageState(null); // valodu serverī iestata izsaucējs (AppShell) ar pašreizējo locale
        setStatus("authenticated");
      }
      return result;
    },
    [applyToken, setBalance]
  );

  const login = useCallback(
    async (input: LoginInput): Promise<AuthResult<TokenUser>> => {
      const result = await apiLogin(input);
      if (result.ok) {
        applyToken(result.data.token);
        setUser(result.data.user);
        setStatus("authenticated");
        // Ielādē statistiku + saglabāto valodu (sesijas iegūšana → applyLanguage).
        // Login jau iestatīja "authenticated"; pārejošu /auth/me kļūmi NEizlogo (tikai 401).
        void loadMe(result.data.token, { applyLanguage: true, atMount: false });
      }
      return result;
    },
    [applyToken, loadMe]
  );

  const logout = useCallback(async (): Promise<void> => {
    const current = tokenRef.current;
    clearAuth();
    if (current) {
      await apiLogout(current);
    }
  }, [clearAuth]);

  const updateProfile = useCallback(
    async (input: ProfileInput): Promise<AuthResult<{ user: AuthUser }>> => {
      const current = tokenRef.current;
      if (current === null) {
        return { ok: false, status: 401, error: "unauthorized" };
      }
      const result = await apiUpdateProfile(current, input);
      if (result.ok) {
        setUser(result.data.user);
      }
      return result;
    },
    []
  );

  const uploadAvatar = useCallback(
    async (blob: Blob): Promise<AuthResult<{ user: AuthUser; avatarVersion: number }>> => {
      const current = tokenRef.current;
      if (current === null) {
        return { ok: false, status: 401, error: "unauthorized" };
      }
      const result = await apiUploadAvatar(current, blob);
      if (result.ok) {
        setUser(result.data.user);
      }
      return result;
    },
    []
  );

  // Saglabā valodu serverī. Optimistisks (lokālais state uzreiz); 401 → graciozs logout.
  // Anonīmam no-op (locale paliek tikai localStorage — to dara AppShell.changeLocale).
  const setLanguage = useCallback(
    (next: GameLanguage): void => {
      const current = tokenRef.current;
      if (current === null) return;
      languageWriteSeq.current += 1;
      setLanguageState(next);
      void apiSetLanguage(current, next).then((result) => {
        // Stale-token guard: novecojusi 401 (no JAU nomainīta tokena) NEDRĪKST izlogot
        // pa to laiku ielogotu CITU sesiju.
        if (!result.ok && result.status === 401 && tokenRef.current === current) {
          clearAuth();
        }
      });
    },
    [clearAuth]
  );

  const getToken = useCallback((): string | undefined => tokenRef.current ?? undefined, []);

  const applyBalance = useCallback<TellPurse>(
    (next, prize) => {
      balanceWriteSeq.current += 1;
      return setBalance(next, prize);
    },
    [setBalance]
  );

  return {
    status,
    user,
    stats,
    rankBadge,
    balance,
    wholeBalance,
    language,
    token,
    register,
    login,
    logout,
    updateProfile,
    uploadAvatar,
    refresh,
    setLanguage,
    getToken,
    applyBalance
  };
}
