/**
 * Viens DDL avots (Fāze 3, 13. punkts). Iepriekš shēma bija dublēta divos
 * dialektos: `migrations.ts` (PostgreSQL, versionēts) un `SqliteStorage.migrate()`
 * (inline). Tas riskēja ar neviļus atšķirībām. Šeit katra tabula ir definēta
 * VIENREIZ; dialekta atšķirības ir tikai dažas kolonnu tipa "saites" (token).
 *
 * **Apzināti DUMJA abstrakcija (NE ORM):** tikai tipa-token aizvietošana, nekādu
 * izsecinātu ierobežojumu/indeksu, nekāda shēmas DSL. Migrāciju ID un robežas
 * (0001..0005) ir IDENTISKAS abiem dialektiem un STABILAS (prod identitāte) —
 * mainās tikai renderētie kolonnu tipi un PG-only tabulu klātbūtne.
 *
 * **Dialektu atšķirības (vienīgās):**
 *   - laiks/seq:   PG `BIGINT`  ↔ SQLite `INTEGER` (`t.bigint`)
 *   - JSON:        PG `JSONB`   ↔ SQLite `TEXT`    (`t.json`)
 *   - baiti:       PG `BYTEA`   ↔ SQLite `BLOB`    (`t.bytes`)
 *   - `INTEGER` skaitļi un `TEXT` ir identiski abos → literāli.
 *
 * **PG-only tabulas** (`player_sessions`, `room_leases`, `server_event_fanout`)
 * ir tikai daudz-instanču PostgreSQL izvietojumam; SQLite (lokāls, viena instance)
 * tās NErenderē.
 */

export type SchemaDialect = "pg" | "sqlite";

interface DialectTypes {
  /** Liels vesels skaitlis laikam/seq (PG BIGINT, SQLite INTEGER ir 64-bit). */
  readonly bigint: string;
  /** JSON dokuments (PG JSONB, SQLite TEXT — adapteris (de)serializē). */
  readonly json: string;
  /** Binārie baiti (PG BYTEA, SQLite BLOB). */
  readonly bytes: string;
}

const TYPES: Record<SchemaDialect, DialectTypes> = {
  pg: { bigint: "BIGINT", json: "JSONB", bytes: "BYTEA" },
  sqlite: { bigint: "INTEGER", json: "TEXT", bytes: "BLOB" }
};

/** Migrācija: sakārtots id + idempotents DDL (`CREATE ... IF NOT EXISTS`). */
export interface SchemaMigration {
  readonly id: string;
  readonly up: string;
  /**
   * SQLite: `up` PATS pārvalda savu transakciju (`BEGIN IMMEDIATE; ... COMMIT;`, piem.
   * tabulas pārbūve 0010/0013). Tad `migrate()` NEDRĪKST to ietīt vēlreiz (SQLite nav
   * ligzdotu tx). Nenorādīts/`false` → runner ietin `up` + `schema_migrations` ierakstu
   * VIENĀ tx, tā katra ne-paštransakcijas migrācija ir crash-rerun droša (piem. 0014
   * `ADD COLUMN`, kam nav `IF NOT EXISTS`). PG neietekmē (katrs `up` = implicītā tx).
   */
  readonly selfTransaction?: boolean;
}

/**
 * 0001 bāzlīnija. Visi `CREATE` ir `IF NOT EXISTS`, lai droši adoptētu jau
 * provizētas DB (kas tabulas ieguva no agrākā inline `migrate()`), neierakstot
 * tās dubultā. PG-only tabulas iekļautas tikai PostgreSQL renderī.
 */
function initialSchema(t: DialectTypes, includePgOnly: boolean): string {
  const shared = `
  CREATE TABLE IF NOT EXISTS matches (
    match_id         TEXT PRIMARY KEY,
    seed             TEXT NOT NULL,
    number_of_rounds INTEGER NOT NULL,
    players_json     ${t.json} NOT NULL,
    started_at       ${t.bigint} NOT NULL,
    finished_at      ${t.bigint},
    winner_player_id TEXT
  );

  CREATE TABLE IF NOT EXISTS match_events (
    match_id   TEXT NOT NULL,
    seq        ${t.bigint} NOT NULL,
    event_json ${t.json} NOT NULL,
    PRIMARY KEY (match_id, seq)
  );

  CREATE TABLE IF NOT EXISTS player_stats (
    player_id     TEXT PRIMARY KEY,
    games_played  INTEGER NOT NULL,
    games_won     INTEGER NOT NULL,
    updated_at    ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id                TEXT PRIMARY KEY,
    author_display_id TEXT NOT NULL,
    text              TEXT NOT NULL,
    server_now        ${t.bigint} NOT NULL
  );
`;

  // Daudz-instanču koordinācija (durable sesijas, istabu nomas, event fanout) —
  // tikai PostgreSQL. SQLite (lokāls, viena instance) tās neizmanto.
  const pgOnly = `
  CREATE TABLE IF NOT EXISTS player_sessions (
    player_id       TEXT PRIMARY KEY,
    reconnect_token TEXT NOT NULL,
    display_id      TEXT NOT NULL UNIQUE,
    created_at      ${t.bigint} NOT NULL,
    updated_at      ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_leases (
    room_id           TEXT PRIMARY KEY,
    owner_instance_id TEXT NOT NULL,
    expires_at        ${t.bigint} NOT NULL,
    updated_at        ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS server_event_fanout (
    event_id           TEXT PRIMARY KEY,
    origin_instance_id TEXT NOT NULL,
    message_json       ${t.json} NOT NULL,
    created_at         ${t.bigint} NOT NULL
  );
`;

  const sharedIndexes = `
  CREATE INDEX IF NOT EXISTS idx_matches_started_at ON matches (started_at);
`;

  const pgOnlyIndexes = `
  CREATE INDEX IF NOT EXISTS idx_player_sessions_updated_at ON player_sessions (updated_at);
  CREATE INDEX IF NOT EXISTS idx_room_leases_expires_at ON room_leases (expires_at);
  CREATE INDEX IF NOT EXISTS idx_server_event_fanout_created_at
    ON server_event_fanout (created_at);
`;

  return includePgOnly
    ? shared + pgOnly + sharedIndexes + pgOnlyIndexes
    : shared + sharedIndexes;
}

/**
 * 0002: opcionālo lietotāju kontu shēma (auth). `users.avatar` glabā avatar id.
 * `auth_tokens` glabā tikai `sha256(token)`. `email_norm` UNIQUE ir DAĻĒJS (tikai
 * ne-NULL), lai vairāki konti bez e-pasta nesaduras.
 */
function authSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL,
    username_norm TEXT NOT NULL UNIQUE,
    email         TEXT,
    email_norm    TEXT,
    password_hash TEXT NOT NULL,
    avatar        TEXT NOT NULL,
    created_at    ${t.bigint} NOT NULL,
    updated_at    ${t.bigint} NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_norm
    ON users (email_norm) WHERE email_norm IS NOT NULL;

  CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash   TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at   ${t.bigint} NOT NULL,
    last_used_at ${t.bigint} NOT NULL,
    expires_at   ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_id ON auth_tokens (user_id);
  CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires_at ON auth_tokens (expires_at);
`;
}

/**
 * 0003: kontu MP statistika. `user_stats` — agregēti W/L; `match_user_outcomes` —
 * idempotents reģistrs (PK `(match_id, user_id)`) = TIEŠI VIENS iznākums uz spēli
 * uz lietotāju (anti-cheat 5.7).
 */
function userStatsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS user_stats (
    user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    games_played INTEGER NOT NULL DEFAULT 0,
    wins         INTEGER NOT NULL DEFAULT 0,
    losses       INTEGER NOT NULL DEFAULT 0,
    updated_at   ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS match_user_outcomes (
    match_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    outcome     TEXT NOT NULL CHECK (outcome IN ('win', 'lose')),
    recorded_at ${t.bigint} NOT NULL,
    PRIMARY KEY (match_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_match_user_outcomes_user_id
    ON match_user_outcomes (user_id);
`;
}

/**
 * 0004: paroles atjaunošanas tokeni (Fāze 5). Glabā tikai `sha256(token)`. Īss
 * derīgums + vienreizēja lietošana (`used_at` NULL = neizmantots). FK CASCADE.
 */
function passwordResetSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at ${t.bigint} NOT NULL,
    expires_at ${t.bigint} NOT NULL,
    used_at    ${t.bigint}
  );

  CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
    ON password_reset_tokens (user_id);
  CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at
    ON password_reset_tokens (expires_at);
`;
}

/**
 * 0005: pielāgots (augšupielādēts) profila avatars. Glabā JAU klienta pusē
 * samazinātu attēlu kā baitus. `users.avatar = 'custom'` marķē, ka jāņem šī
 * augšupielāde. FK CASCADE. `updated_at` = cache-busting versija serve URL-ā.
 */
function customAvatarSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS user_avatars (
    user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    bytes        ${t.bytes} NOT NULL,
    updated_at   ${t.bigint} NOT NULL
  );
`;
}

/**
 * 0006: konta preferences (Leaderboard fāze). Pagaidām tikai `language` (spēles
 * valoda), ko leaderboard parāda blakus statistikai. Apzināti ATSEVIŠĶA tabula,
 * NE `ALTER TABLE users ADD COLUMN`: `node:sqlite` neatbalsta
 * `ADD COLUMN IF NOT EXISTS`, tāpēc ALTER nebūtu idempotents pie crash-rerun
 * (runner palaiž `up` PIRMS ieraksta `schema_migrations`). `CREATE TABLE IF NOT
 * EXISTS` ir idempotents abos dialektos un neaiztiek `users` lasīšanas ceļu.
 * `CHECK` ierobežo valodu (kā `match_user_outcomes.outcome`). FK CASCADE.
 */
function userPreferencesSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS user_preferences (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    language   TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'lv')),
    updated_at ${t.bigint} NOT NULL DEFAULT 0
  );
`;
}

/**
 * 0007: zelta monētu maku (virtuālā valūta). `coin_balances` = autoritatīvā bilance
 * uz kontu; `coin_ledger` = append-only audita žurnāls + idempotences sargs. Apzināti
 * ATSEVIŠĶAS tabulas (kā `user_preferences`, NE `ALTER TABLE users`): `node:sqlite`
 * neatbalsta `ADD COLUMN IF NOT EXISTS` → ALTER nebūtu idempotents pie crash-rerun.
 *
 * Idempotence: `UNIQUE (user_id, reason, ref)` garantē TIEŠI VIENU kustību uz
 * (lietotājs, iemesls, konteksts). `ref` = per-darbības konteksts: signup→userId,
 * sp_reward→gameToken, mp_entry/mp_refund→entryId (per-sēdvietas-ieņemšana, NE roomId,
 * citādi refund→rejoin tai pašai istabai būtu no-op = bezmaksas sēdvieta), mp_payout→matchId.
 * `CHECK`: bilance nedrīkst kļūt negatīva, `delta != 0`, `reason` ierobežots enum. FK CASCADE.
 */
function coinWalletSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS coin_balances (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    updated_at ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS coin_ledger (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delta      INTEGER NOT NULL CHECK (delta <> 0),
    reason     TEXT NOT NULL CHECK (reason IN ('signup', 'sp_reward', 'mp_entry', 'mp_refund', 'mp_payout')),
    ref        TEXT NOT NULL,
    created_at ${t.bigint} NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_coin_ledger_idem
    ON coin_ledger (user_id, reason, ref);
  CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_id ON coin_ledger (user_id);
`;
}

/**
 * 0008: padziļinātā spēlētāja statistika (sk. `docs/TODO/player-stats-plan.md`).
 * VIENA `player_game_results` tabula ar per-spēli rindām GAN SP, GAN MP (`mode`
 * diskriminators). `id` = idempotences atslēga (`sp:{token}` / `mp:{matchId}:{userId}`),
 * tāpēc atkārtots ieraksts ir no-op. `difficulty` ir tikai SP rindām (MP = NULL).
 * `CHECK` atspoguļo `PlayerStatsStore.assertValidGameResult` (otrā aizsardzības līnija):
 * derīgs `mode`/`placement`/`round_count`/negatīvums, solījumu summa = raundu skaits,
 * un mode↔difficulty saderība. Visas formas (CHECK IN/BETWEEN/IS NULL, tabulas-līmeņa
 * CHECK) jau lietotas 0003/0006/0007 → identiskas SQLite un PostgreSQL. FK CASCADE.
 * Index `(user_id, mode, difficulty)` agregātlasīšanai pēc režīma/grūtības.
 */
function playerGameResultsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS player_game_results (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    mode         TEXT NOT NULL CHECK (mode IN ('sp', 'mp')),
    difficulty   TEXT CHECK (difficulty IN ('medium', 'hard', 'epic')),
    placement    INTEGER NOT NULL CHECK (placement BETWEEN 1 AND 4),
    round_count  INTEGER NOT NULL CHECK (round_count > 0),
    bid_met      INTEGER NOT NULL CHECK (bid_met >= 0),
    bid_exceeded INTEGER NOT NULL CHECK (bid_exceeded >= 0),
    bid_missed   INTEGER NOT NULL CHECK (bid_missed >= 0),
    completed_at ${t.bigint} NOT NULL,
    CHECK (bid_met + bid_exceeded + bid_missed = round_count),
    CHECK (
      (mode = 'sp' AND difficulty IS NOT NULL) OR
      (mode = 'mp' AND difficulty IS NULL)
    )
  );

  CREATE INDEX IF NOT EXISTS idx_player_game_results_user
    ON player_game_results (user_id, mode, difficulty);
`;
}

/**
 * 0009: admin paneļa drošības mugurkauls (sk. `docs/TODO/admin-panel-plan.md`, Fāze 0).
 * Pilnīgi ATSEVIŠĶA no spēlētāju auth: cits tokenu veids, citas tabulas, obligāts 2FA.
 *   - `admin_sessions`: admin sesijas tokeni — glabā TIKAI `sha256(token)` (kā `auth_tokens`),
 *     + `expires_at`/`last_used_at`/`revoked_at` (vienreizēja atsaukšana) + `ip`/`user_agent` audita.
 *   - `admin_login_codes`: e-pasta OTP 2FA kods — glabā TIKAI `sha256(code)`, vienreizējs
 *     (`consumed_at`), ar `attempts` griestiem un īsu TTL (`expires_at`). SINGLETON rinda
 *     (`id` fiksēts, viens admins → viens aktīvs izaicinājums) — jauns kods atomiski (upsert
 *     `ON CONFLICT(id)`) aizvieto iepriekšējo, tāpēc nav race ar paralēliem login (Codex).
 *   - `admin_audit_log`: katras mutējošas admin darbības append-only žurnāls (laiks, darbība,
 *     mērķis, kopsavilkums, pilns JSON diff, IP).
 *   - `login_attempts`: spēlētāju login mēģinājumi (veiksme + neveiksme) — admin drošības audita
 *     pamatdats UN last-login avots spēlētāju kārtošanai. `user_id` NULL neveiksmīgam mēģinājumam
 *     (nezināms/nepareizs lietotājs). `success` kā INTEGER 0/1 (identiski SQLite+PG, kā citi enum).
 *     `user_agent` (D4) = platformas segmentācijai; valsti atvasina no `ip` ar GeoIP lasīšanas laikā.
 * Visas formas (CHECK IN, IF NOT EXISTS, t.json, FK CASCADE) jau lietotas 0001..0008 → identiskas
 * abiem dialektiem. `login_attempts.user_id` FK ir `ON DELETE SET NULL` (mēģinājuma vēsture
 * pārdzīvo konta dzēšanu, bet vairs nesaista uz noņemto rindu).
 */
function adminSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash   TEXT PRIMARY KEY,
    created_at   ${t.bigint} NOT NULL,
    last_used_at ${t.bigint} NOT NULL,
    expires_at   ${t.bigint} NOT NULL,
    revoked_at   ${t.bigint},
    ip           TEXT,
    user_agent   TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions (expires_at);

  CREATE TABLE IF NOT EXISTS admin_login_codes (
    id          TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL,
    created_at  ${t.bigint} NOT NULL,
    expires_at  ${t.bigint} NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    consumed_at ${t.bigint}
  );

  CREATE TABLE IF NOT EXISTS admin_audit_log (
    id          TEXT PRIMARY KEY,
    action      TEXT NOT NULL,
    target_type TEXT,
    target_id   TEXT,
    summary     TEXT NOT NULL,
    diff_json   ${t.json},
    ip          TEXT,
    created_at  ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created_at ON admin_audit_log (created_at);

  CREATE TABLE IF NOT EXISTS login_attempts (
    id             TEXT PRIMARY KEY,
    user_id        TEXT REFERENCES users (id) ON DELETE SET NULL,
    username_tried TEXT NOT NULL,
    ip             TEXT,
    user_agent     TEXT,
    source         TEXT NOT NULL,
    success        INTEGER NOT NULL CHECK (success IN (0, 1)),
    created_at     ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_login_attempts_user_id ON login_attempts (user_id);
  CREATE INDEX IF NOT EXISTS idx_login_attempts_created_at ON login_attempts (created_at);
`;
}

/**
 * 0010: atver `coin_ledger.reason` ceļu admin korekcijām (sk. `docs/TODO/admin-panel-plan.md`,
 * D6 + Fāze 2.3). NOŅEM `coin_ledger.reason` rigid CHECK enum; iemesls turpmāk tiek validēts
 * DOMĒNA slānī ar autoritatīvu TS union (`CoinStore.LedgerReason`), ko `WalletService` enforcē —
 * viens avots, tīrāks turpmākiem iemesliem (`admin_adjust` u.c.) bez shēmas migrācijas katram.
 *
 * **Dialekta atšķirība (vienīgā vieta shēmā, kur tehnika atšķiras, NE tikai tips):**
 *   - PG: `ALTER TABLE ... DROP CONSTRAINT` viena statement (= viena implicītā transakcija).
 *     Inline kolonnas CHECK nosaukumu PG ģenerē pati; NEpaļaujamies uz auto-nosaukumu —
 *     atrodam to dinamiski `pg_constraint` (contype='c', def satur `reason`; PG pārraksta
 *     `IN (...)` → `= ANY (ARRAY[...])`, tāpēc meklējam pēc `%reason%`, NE pēc `IN`). Idempotents
 *     (nav → no-op), atomisks.
 *   - SQLite: `node:sqlite` nav `DROP CONSTRAINT` → tabulas PĀRBŪVE. `migrate()` `exec` NAV
 *     auto-transakcionāls, tāpēc pārbūve ir IETĪTA `BEGIN IMMEDIATE; ... COMMIT;` — tā ir
 *     ATOMISKA (nav crash-redzama pusstāvokļa) un idempotenta (pēc pilnas veiksmes atkārtota
 *     palaišana pārbūvē vēlreiz, saglabājot datus; `coin_ledger_rebuild` nekad nepaliek).
 *     Saglabā `delta <> 0` CHECK + FK CASCADE + abus indeksus; noņem TIKAI `reason` CHECK.
 *     `coin_ledger` ir bērns (referencē `users`); neviena tabula nereferencē `coin_ledger`,
 *     tāpēc DROP+RENAME ar `foreign_keys=ON` ir drošs (nav parent-rename ref-rewrite — Codex).
 * Loģiskais rezultāts IDENTISKS abiem dialektiem: `coin_ledger` bez `reason` CHECK.
 */
function coinLedgerOpenReasonSchema(t: DialectTypes, dialect: SchemaDialect): string {
  if (dialect === "pg") {
    return `
  DO $$
  DECLARE
    cname text;
  BEGIN
    SELECT con.conname INTO cname
    FROM pg_constraint con
    WHERE con.conrelid = 'coin_ledger'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%reason%';
    IF cname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE coin_ledger DROP CONSTRAINT %I', cname);
    END IF;
  END $$;
`;
  }
  return `
  BEGIN IMMEDIATE;
  DROP TABLE IF EXISTS coin_ledger_rebuild;
  CREATE TABLE coin_ledger_rebuild (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delta      INTEGER NOT NULL CHECK (delta <> 0),
    reason     TEXT NOT NULL,
    ref        TEXT NOT NULL,
    created_at ${t.bigint} NOT NULL
  );
  INSERT INTO coin_ledger_rebuild (id, user_id, delta, reason, ref, created_at)
    SELECT id, user_id, delta, reason, ref, created_at FROM coin_ledger;
  DROP TABLE coin_ledger;
  ALTER TABLE coin_ledger_rebuild RENAME TO coin_ledger;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_coin_ledger_idem
    ON coin_ledger (user_id, reason, ref);
  CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_id ON coin_ledger (user_id);
  COMMIT;
`;
}

/**
 * 0011: bani (sk. `docs/TODO/admin-panel-plan.md`, Fāze 3.1, D1). Viens ieraksts uz banu;
 * `user_id` (konta bans) UN/VAI `ip` (IP bans = papildsignāls). Tabulas-līmeņa CHECK
 * `(user_id IS NOT NULL OR ip IS NOT NULL)` ir enforcement robežas invariants (Codex) — bans
 * VIENMĒR mērķē vismaz vienu. `kind` permanent/temporary; `expires_at` NULL = permanent (D1 +
 * īpašnieks: temporary auto-beidzas). `duration_label` = cilvēklasāms ilgums (UI + e-pasts).
 * `revoked_at` NULL = aktīvs. AKTĪVS bans = `isActiveBan`. `user_id` FK CASCADE (dzēsta konta bans līdz ar to nav vajadzīgs).
 * Visas formas (CHECK IN, tabulas-līmeņa CHECK, FK CASCADE, t.bigint) jau lietotas 0001..0010 →
 * identiskas abiem dialektiem.
 */
function bansSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS bans (
    id             TEXT PRIMARY KEY,
    user_id        TEXT REFERENCES users (id) ON DELETE CASCADE,
    ip             TEXT,
    reason         TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('permanent', 'temporary')),
    duration_label TEXT NOT NULL,
    expires_at     ${t.bigint},
    created_at     ${t.bigint} NOT NULL,
    revoked_at     ${t.bigint},
    created_by     TEXT NOT NULL,
    CHECK (user_id IS NOT NULL OR ip IS NOT NULL)
  );

  CREATE INDEX IF NOT EXISTS idx_bans_user_id ON bans (user_id);
  CREATE INDEX IF NOT EXISTS idx_bans_ip ON bans (ip);
`;
}

/** True of a row of `bans` that is in force. `now`: the parameter with the time, as the dialect writes it. */
export const isActiveBan = (now: string): string => `revoked_at IS NULL AND (kind = 'permanent' OR expires_at > ${now})`;

/**
 * 0012: čata moderācija (sk. `docs/TODO/admin-panel-plan.md`, Fāze 3.2). Admin-rediģējams
 * bloķēto vārdu saraksts; `word` glabā NORMALIZĒTU (lowercase) kā PK (idempotents add). Serveris
 * filtrē tos uz `****` `LobbyChat.submit`. Minimāls (Codex: nepārbūvēt visu moderāciju).
 */
function chatModerationSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS chat_blocked_words (
    word       TEXT PRIMARY KEY,
    created_at ${t.bigint} NOT NULL
  );
`;
}

/**
 * 0013: atver `user_preferences.language` ceļu daudzvalodu atbalstam (no 2 → 21 valodai).
 * NOŅEM rigid `CHECK (language IN ('en','lv'))` (0006); valodu turpmāk validē DOMĒNA slānī
 * ar autoritatīvo Zod enum (`GAME_LANGUAGES` no `@domino-poker/shared`), ko `authRoutes`
 * `languageSchema` enforcē — viens avots, jaunu valodu pievieno bez shēmas migrācijas (tieši
 * tāpat kā `coin_ledger.reason`, 0010). Tehnika identiska 0010 (vienīgā cita vieta ar
 * dialekta atšķirību, NE tikai tipu):
 *   - PG: `ALTER TABLE ... DROP CONSTRAINT` viena statement. Inline kolonnas CHECK nosaukumu
 *     PG ģenerē pati; NEpaļaujamies uz auto-nosaukumu — atrodam dinamiski `pg_constraint`
 *     (contype='c', def satur `language`; PG pārraksta `IN (...)` → `= ANY (ARRAY[...])`,
 *     tāpēc meklējam pēc `%language%`). Idempotents (nav → no-op), atomisks.
 *   - SQLite: `node:sqlite` nav `DROP CONSTRAINT` → tabulas PĀRBŪVE, IETĪTA
 *     `BEGIN IMMEDIATE; ... COMMIT;` (atomiska, idempotenta). Saglabā PK + FK CASCADE +
 *     DEFAULT 'en'; noņem TIKAI `language` CHECK. `user_preferences` ir bērns (referencē
 *     `users`); neviena tabula nereferencē to, tāpēc DROP+RENAME ar `foreign_keys=ON` ir drošs.
 * Loģiskais rezultāts IDENTISKS abiem dialektiem: `user_preferences` bez `language` CHECK.
 */
function userPreferencesLanguageOpenSchema(t: DialectTypes, dialect: SchemaDialect): string {
  if (dialect === "pg") {
    return `
  DO $$
  DECLARE
    cname text;
  BEGIN
    SELECT con.conname INTO cname
    FROM pg_constraint con
    WHERE con.conrelid = 'user_preferences'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%language%';
    IF cname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE user_preferences DROP CONSTRAINT %I', cname);
    END IF;
  END $$;
`;
  }
  return `
  BEGIN IMMEDIATE;
  DROP TABLE IF EXISTS user_preferences_rebuild;
  CREATE TABLE user_preferences_rebuild (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    language   TEXT NOT NULL DEFAULT 'en',
    updated_at ${t.bigint} NOT NULL DEFAULT 0
  );
  INSERT INTO user_preferences_rebuild (user_id, language, updated_at)
    SELECT user_id, language, updated_at FROM user_preferences;
  DROP TABLE user_preferences;
  ALTER TABLE user_preferences_rebuild RENAME TO user_preferences;
  COMMIT;
`;
}

/**
 * 0014: dienas uzdevumiem (sk. `docs/TODO/daily-tasks-plan.md`) pievieno per-spēli
 * ILGUMU `player_game_results` tabulai + indeksu dienas logu skaitīšanai. TIKAI
 * ADDITĪVS (bez tabulas pārbūves): jauna NULLABLE kolonna + jauns indekss.
 *   - `duration_ms` (nullable) = `now - token.issuedAt` no `/sp/complete`, saglabāts
 *     ar to PAŠU idempotento INSERT (viens raksts, exactly-once). Vecām rindām NULL →
 *     tās dabiski izslēdz dienas skaits (`duration_ms >= min`) — anti-abuse UN "skaita
 *     no palaišanas" bez maksas. MP rindas nesūta ilgumu (NULL; skaita tikai `mode='sp'`).
 *   - Indekss `(user_id, mode, difficulty, completed_at)` dienas loga COUNT vaicājumam.
 * Abi dialekti ir vienkārši, self-contained (BEZ savas tx):
 *   - PG: `ADD COLUMN IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS` (viena implicītā tx;
 *     jau pilnībā crash-rerun droša — atkārtota palaišana ir no-op).
 *   - SQLite: `ADD COLUMN` (nav `IF NOT EXISTS`) + `CREATE INDEX IF NOT EXISTS`. Crash-rerun
 *     drošību nodrošina RUNNER (`SqliteStorage.migrate()`): migrācijas BEZ `selfTransaction`
 *     karoga tiek ietītas `BEGIN IMMEDIATE`, un `schema_migrations` ieraksts notiek tajā
 *     PAŠĀ tx → `up` un ieraksts ir atomiski (crash atstāj vai nu abus, vai nevienu).
 */
function playerGameResultsDurationSchema(t: DialectTypes, dialect: SchemaDialect): string {
  if (dialect === "pg") {
    return `
  ALTER TABLE player_game_results ADD COLUMN IF NOT EXISTS duration_ms ${t.bigint};
  CREATE INDEX IF NOT EXISTS idx_player_game_results_user_completed
    ON player_game_results (user_id, mode, difficulty, completed_at);
`;
  }
  return `
  ALTER TABLE player_game_results ADD COLUMN duration_ms ${t.bigint};
  CREATE INDEX IF NOT EXISTS idx_player_game_results_user_completed
    ON player_game_results (user_id, mode, difficulty, completed_at);
`;
}

/**
 * 0015: nedēļas uzdevumiem (sk. `docs/TODO/weekly-tasks-plan.md`) pievieno SP spēles
 * VARIANTA marķieri `player_game_results` tabulai + divus indeksus atvasinātajiem
 * skaitītājiem. TIKAI ADDITĪVS (bez tabulas pārbūves): jauna NULLABLE kolonna + 2 indeksi.
 *   - `variant` (nullable TEXT) = SP spēles variants no `/sp/start` tokena (servera-
 *     autoritatīvs snapshot). NULL = parasta (standard) istaba; `'weekly_bosses'` = nedēļas
 *     speciālā istaba (jauktie boti). Vecām rindām + MP = NULL. BEZ DB CHECK: derīgās vērtības
 *     piespiež TS `SpVariant` union (kā `reason`/`language` pēc 0010/0013).
 *   - Indekss `idx_pgr_sp_weekly (user_id, mode, difficulty, variant, round_count, completed_at)`
 *     SP exact-round + variant COUNT vaicājumam (uzd. 2/3/4). `difficulty` prefiksā, jo skaita epic.
 *   - Indekss `idx_pgr_mp_completed (user_id, mode, completed_at)` MP finish COUNT vaicājumam (uzd. 1).
 * Abi dialekti ir vienkārši, self-contained (BEZ savas tx). PG idempotence prasa
 * `ADD COLUMN IF NOT EXISTS` (runner izpilda `up` un `schema_migrations` ATSEVIŠĶĀS tx —
 * bez `IF NOT EXISTS` crash pēc DDL salauztu rerun); SQLite crash-rerun drošību dod runner
 * (BEGIN IMMEDIATE ietin `up` + ierakstu vienā tx), tāpēc tur `IF NOT EXISTS` nav vajadzīgs.
 */
function playerGameResultsVariantSchema(dialect: SchemaDialect): string {
  const addColumn =
    dialect === "pg"
      ? `ALTER TABLE player_game_results ADD COLUMN IF NOT EXISTS variant TEXT;`
      : `ALTER TABLE player_game_results ADD COLUMN variant TEXT;`;
  return `
  ${addColumn}
  CREATE INDEX IF NOT EXISTS idx_pgr_sp_weekly
    ON player_game_results (user_id, mode, difficulty, variant, round_count, completed_at);
  CREATE INDEX IF NOT EXISTS idx_pgr_mp_completed
    ON player_game_results (user_id, mode, completed_at);
`;
}

/**
 * 0016: Domino Slots griezienu audita žurnāls (sk. `docs/TODO/domino-slots-integration-plan.md`).
 *
 * Šī tabula ir grieziena DURABLE ieraksts UN idempotences atslēga. To raksta TĀ PATI
 * transakcija, kas ieraksta `slot_bet` + `slot_payout` ledger rindas un atjauno bilanci
 * (`SlotStore.settleSlotSpin`), tāpēc avārija nevar atstāt paņemtu likmi bez izmaksas.
 * Atkārtots pieprasījums ar to pašu `spin_id` atgriež ŠO ierakstīto rezultātu, nevis
 * ģenerē jaunu griezienu — klients nevar pārmest kauliņus, atkārtojot pieprasījumu.
 *
 * `PRIMARY KEY (user_id, spin_id)`, NE `spin_id` viens pats: `spin_id` nāk no klienta,
 * tāpēc globāla PK ļautu lietotājam B trāpīt lietotāja A ierakstā un saņemt sveša
 * grieziena rezultātu. Salikta atslēga to padara strukturāli neiespējamu un sakrīt ar
 * ledger `UNIQUE (user_id, reason, ref)` lietotāja-tvēruma idempotenci.
 *
 * `grid_json`/`wins_json` ir TEXT, NE `t.json`: tie ir necaurspīdīga atkārtošanas krava,
 * ko atdodam verbatim. TEXT izvairās no PG JSONB vs SQLite TEXT lasīšanas asimetrijas
 * (JSONB atgriež parsētu objektu) un padara DDL identisku abiem dialektiem.
 *
 * Tikai `CREATE TABLE IF NOT EXISTS` + indekss → viena DDL virkne bez dialekta zarošanas
 * un bez savas transakcijas (šablons: 0007). FK CASCADE.
 */
function slotSpinsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS slot_spins (
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    spin_id      TEXT NOT NULL,
    line_bet     INTEGER NOT NULL CHECK (line_bet > 0),
    total_bet    INTEGER NOT NULL CHECK (total_bet > 0),
    payout       INTEGER NOT NULL CHECK (payout >= 0),
    grid_json    TEXT NOT NULL,
    wins_json    TEXT NOT NULL,
    math_version TEXT NOT NULL,
    created_at   ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, spin_id)
  );

  CREATE INDEX IF NOT EXISTS idx_slot_spins_user_created
    ON slot_spins (user_id, created_at);
`;
}

/**
 * 0018: SP balvas spēles tokeni — sk. `SpTokenStore`.
 *
 * Rinda eksistē no SP spēles sākuma līdz balvas atprasīšanai vai derīguma beigām. Līdz šim
 * tokeni dzīvoja procesa atmiņā, tāpēc restarts atņēma balvu visām notiekošajām spēlēm.
 * Tukša sākumā. Indekss pēc `user_id`, jo limits uz lietotāju lasa viņa tokenus pie katras
 * izsniegšanas. Tikai `CREATE ... IF NOT EXISTS` → identisks abos dialektos (šablons: 0017).
 */
function spRewardTokensSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS sp_reward_tokens (
    token       TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    difficulty  TEXT NOT NULL,
    round_count INTEGER NOT NULL,
    variant     TEXT,
    issued_at   ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sp_reward_tokens_user ON sp_reward_tokens (user_id, issued_at);
`;
}

/**
 * 0017: turētās MP dalības maksas (escrow) — sk. `EntryHoldStore`.
 *
 * Rinda eksistē, kamēr iemaksa ir atskaitīta, bet nav ne atmaksāta, ne noslēgta ar
 * mača beigām. Istabu stāvoklis dzīvo tikai atmiņā, tāpēc šī tabula ir vienīgais,
 * kas pēc restarta/kraha zina, kam jāatdod nauda. Tukša sākumā: vēsturiskās
 * `mp_entry` rindas netiek aiztiktas (tām turējuma nav, tātad tās nekad neatmaksā).
 *
 * `entry_id` PK = ledger `mp_entry`/`mp_refund` ref, tāpēc atmaksa paliek idempotenta.
 * Indekss pēc `room_id`, jo mača noslēgšana atbrīvo visus istabas turējumus uzreiz.
 * Tikai `CREATE ... IF NOT EXISTS` → identisks abos dialektos (šablons: 0007/0016).
 */
function mpEntryHoldsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS mp_entry_holds (
    entry_id   TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_id    TEXT NOT NULL,
    fee        INTEGER NOT NULL CHECK (fee > 0),
    created_at ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_mp_entry_holds_room ON mp_entry_holds (room_id);
`;
}

/**
 * 0019: Weekly Cup (design: docs/backend/weekly-cup/02-architecture.md, "Datu forma").
 *
 * Six tables. The keys carry the rules, so these states cannot be written at all:
 *   - two cups for one week          (`cups.id` is derived from the ISO week);
 *   - two entries of one account     (PK `cup_entries (cup_id, user_id)`);
 *   - an account at two tables of one stage (`UNIQUE (cup_id, stage_idx, user_id)`);
 *   - a table without a stage, a seat or a checkpoint without a table (composite FKs);
 *   - a seat for an account that has no entry in that cup (FK to `cup_entries`);
 *   - a bot outside stage 0, a bot with a place, a bot that advanced.
 *
 * State columns are closed sets with a CHECK: they are the states of the state
 * machines in `packages/shared/src/cup`, not an open list like `coin_ledger.reason`.
 * `cups.game` is an open list (a second game may get a cup), so it has no CHECK.
 *
 * `cup_entries.state` has `pending` in addition to the design: an attempt whose fee
 * is being taken. The row is written before the fee, so every `cup_entry` ledger row
 * can be found from a cup row and no scan of `coin_ledger` is ever needed.
 *
 * `cups.seed` is the MasterSeed (hex). No query of this slice selects it.
 *
 * `cup_seats.user_id` NULL is a bot. A NULL in a composite FK or in a UNIQUE is not
 * checked in either dialect, which is what a bot needs. `advanced` is INTEGER 0/1
 * like every other flag in this schema.
 *
 * Deleting an account removes its entries and seats (CASCADE), like its ledger rows.
 * The account store refuses to delete an account whose cup has started and is not
 * settled yet (`hardDeleteUser`), so a cup in play never loses a seat or a fee.
 * A cup with entries cannot be deleted.
 *
 * `cups.halted`: why the conductor stopped the cup (numbers that did not fit), for
 * whoever looks; while it is set the cup is not conducted, across restarts too.
 *
 * `cup_conductor` is one row: the process that conducts the cups (`owner`), until
 * when its lease runs (`expires_at`), and the last instant it wrote that it was
 * alive (`alive_at`). Only the owner opens tables and moves cups on; another
 * process takes the row over once the lease has run out. `alive_at` is how long a
 * cup was down is measured from.
 *
 * Only `CREATE ... IF NOT EXISTS`: identical in both dialects, safe to run again.
 */
function weeklyCupSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS cups (
    id            TEXT PRIMARY KEY,
    game          TEXT NOT NULL,
    local_start   TEXT NOT NULL,
    tz            TEXT NOT NULL,
    starts_at     ${t.bigint} NOT NULL,
    state         TEXT NOT NULL CHECK (state IN (
                    'registration', 'check_in', 'running', 'finished', 'paid', 'cancelled', 'refunded')),
    rev           INTEGER NOT NULL DEFAULT 0 CHECK (rev >= 0),
    stage_idx     INTEGER CHECK (stage_idx >= 0),
    entry_fee     INTEGER NOT NULL CHECK (entry_fee > 0),
    guarantee     INTEGER NOT NULL CHECK (guarantee >= 0),
    field_size    INTEGER CHECK (field_size >= 0),
    seed_commit   TEXT,
    seed          TEXT,
    cancel_reason TEXT,
    halted        TEXT,
    CHECK ((stage_idx IS NOT NULL) = (state = 'running')),
    CHECK ((seed IS NULL) = (seed_commit IS NULL)),
    CHECK (state <> 'registration' OR seed IS NULL),
    CHECK (state NOT IN ('check_in', 'running', 'finished', 'paid') OR seed IS NOT NULL),
    CHECK ((cancel_reason IS NOT NULL) = (state IN ('cancelled', 'refunded')))
  );

  CREATE TABLE IF NOT EXISTS cup_entries (
    cup_id       TEXT NOT NULL REFERENCES cups (id),
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    attempt      INTEGER NOT NULL CHECK (attempt >= 1),
    state        TEXT NOT NULL CHECK (state IN (
                   'pending', 'registered', 'withdrawn', 'checked_in', 'no_show', 'playing',
                   'eliminated', 'finalist')),
    display_name TEXT,
    out_stage    INTEGER CHECK (out_stage >= 0),
    final_place  INTEGER CHECK (final_place BETWEEN 1 AND 4),
    prize        INTEGER CHECK (prize >= 0),
    PRIMARY KEY (cup_id, user_id),
    CHECK ((out_stage IS NOT NULL) = (state = 'eliminated')),
    CHECK (final_place IS NULL OR state = 'finalist'),
    CHECK (prize IS NULL OR state = 'finalist')
  );

  CREATE INDEX IF NOT EXISTS idx_cup_entries_user ON cup_entries (user_id);

  CREATE TABLE IF NOT EXISTS cup_stages (
    cup_id       TEXT NOT NULL REFERENCES cups (id),
    idx          INTEGER NOT NULL CHECK (idx >= 0),
    rule         TEXT NOT NULL CHECK (rule IN ('heats', 'top2', 'win', 'final')),
    players      INTEGER NOT NULL CHECK (players > 0),
    tables       INTEGER NOT NULL CHECK (tables > 0),
    lucky        INTEGER NOT NULL DEFAULT 0 CHECK (lucky >= 0),
    rounds       INTEGER NOT NULL CHECK (rounds > 0),
    state        TEXT NOT NULL CHECK (state IN ('pending', 'running', 'complete')),
    started_at   ${t.bigint},
    completed_at ${t.bigint},
    PRIMARY KEY (cup_id, idx),
    CHECK (lucky = 0 OR rule = 'heats'),
    CHECK ((completed_at IS NOT NULL) = (state = 'complete'))
  );

  CREATE TABLE IF NOT EXISTS cup_tables (
    cup_id       TEXT NOT NULL,
    stage_idx    INTEGER NOT NULL,
    table_no     INTEGER NOT NULL CHECK (table_no >= 1),
    state        TEXT NOT NULL CHECK (state IN ('seated', 'running', 'complete')),
    round_no     INTEGER NOT NULL DEFAULT 0 CHECK (round_no >= 0),
    deal_attempt INTEGER NOT NULL DEFAULT 0 CHECK (deal_attempt >= 0),
    completed_at ${t.bigint},
    PRIMARY KEY (cup_id, stage_idx, table_no),
    FOREIGN KEY (cup_id, stage_idx) REFERENCES cup_stages (cup_id, idx),
    CHECK ((completed_at IS NOT NULL) = (state = 'complete'))
  );

  CREATE TABLE IF NOT EXISTS cup_seats (
    cup_id            TEXT NOT NULL,
    stage_idx         INTEGER NOT NULL,
    table_no          INTEGER NOT NULL,
    seat              INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
    user_id           TEXT,
    points            INTEGER NOT NULL DEFAULT 0,
    exact_bids        INTEGER NOT NULL DEFAULT 0 CHECK (exact_bids >= 0),
    last_round_points INTEGER NOT NULL DEFAULT 0,
    place             INTEGER CHECK (place BETWEEN 1 AND 4),
    advanced          INTEGER CHECK (advanced IN (0, 1)),
    PRIMARY KEY (cup_id, stage_idx, table_no, seat),
    UNIQUE (cup_id, stage_idx, user_id),
    FOREIGN KEY (cup_id, stage_idx, table_no) REFERENCES cup_tables (cup_id, stage_idx, table_no),
    FOREIGN KEY (cup_id, user_id) REFERENCES cup_entries (cup_id, user_id) ON DELETE CASCADE,
    CHECK (user_id IS NOT NULL OR stage_idx = 0),
    CHECK (user_id IS NOT NULL OR place IS NULL),
    CHECK (user_id IS NOT NULL OR advanced IS NULL OR advanced = 0)
  );

  CREATE TABLE IF NOT EXISTS cup_checkpoints (
    cup_id     TEXT NOT NULL,
    stage_idx  INTEGER NOT NULL,
    table_no   INTEGER NOT NULL,
    round_no   INTEGER NOT NULL CHECK (round_no >= 0),
    state_json TEXT NOT NULL,
    PRIMARY KEY (cup_id, stage_idx, table_no),
    FOREIGN KEY (cup_id, stage_idx, table_no) REFERENCES cup_tables (cup_id, stage_idx, table_no)
  );

  CREATE TABLE IF NOT EXISTS cup_conductor (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    owner      TEXT NOT NULL,
    expires_at ${t.bigint} NOT NULL,
    alive_at   ${t.bigint} NOT NULL,
    CHECK (alive_at <= expires_at)
  );
`;
}

/**
 * 0020: Classic Domino (design: docs/backend/classic-domino/02-architecture.md,
 * "Datubāze"; 07-money-failures-security.md, "Turēšana").
 *
 * `classic_entry_holds`: one row per seat taking of a paid room, keyed by its
 * `entryId`. The ledger is the truth about coins; this row is the room's book of
 * where a fee is. `pending` is not in the design: the row is written before the
 * fee is taken, as the cup's entries are, so a fee the ledger took can always be
 * found from a row of a room and no scan of `coin_ledger` is ever needed.
 *   pending → held (taken) or deleted (not taken) → banked (the match started)
 *   → paid / forfeited (the match ended or the seat left it); held, banked and a
 *   pending whose fee was taken → refunded.
 * A fee that went into a match names it, so these cannot be written: a banked,
 * forfeited or paid fee without a match, or with a match that does not exist.
 *
 * `classic_matches`: one row per match. `burned`: the coins nobody got, so that
 * for every room fees = payouts + burned + refunds. `payouts`: the prizes as
 * decided when the match ended, written with the fees' new states in one
 * transaction before any coin moves; `paid_out` once every one is in the ledger.
 * A server that stops in between pays the rest when it starts again.
 * `ended_normally` is 1 only for a match that ended at its table (not cancelled,
 * not cut by a restart). `moves` is the match's moves for disputes (slice 6c).
 *
 * The match's results, statistics and rating are 0021's tables.
 * Only `CREATE ... IF NOT EXISTS`: identical in both dialects, safe to run again.
 */
function classicDominoSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS classic_matches (
    id             TEXT PRIMARY KEY,
    room_id        TEXT NOT NULL,
    seed           TEXT NOT NULL,
    target         INTEGER NOT NULL CHECK (target > 0),
    fee            INTEGER NOT NULL CHECK (fee >= 0),
    pot            INTEGER NOT NULL CHECK (pot >= 0),
    started_at     ${t.bigint} NOT NULL,
    ended_at       ${t.bigint},
    ended_normally INTEGER NOT NULL DEFAULT 0 CHECK (ended_normally IN (0, 1)),
    moves          ${t.json} NOT NULL DEFAULT '[]',
    burned         INTEGER NOT NULL DEFAULT 0 CHECK (burned >= 0 AND burned <= pot),
    payouts        ${t.json},
    paid_out       INTEGER NOT NULL DEFAULT 0 CHECK (paid_out IN (0, 1)),
    CHECK (ended_normally = 0 OR ended_at IS NOT NULL)
  );

  CREATE INDEX IF NOT EXISTS idx_classic_matches_room ON classic_matches (room_id);

  CREATE TABLE IF NOT EXISTS classic_entry_holds (
    entry_id   TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_id    TEXT NOT NULL,
    seat       INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
    fee        INTEGER NOT NULL CHECK (fee > 0),
    state      TEXT NOT NULL CHECK (state IN ('pending', 'held', 'banked', 'refunded', 'forfeited', 'paid')),
    match_id   TEXT REFERENCES classic_matches (id),
    created_at ${t.bigint} NOT NULL,
    updated_at ${t.bigint} NOT NULL,
    CHECK (state IN ('pending', 'held', 'refunded') OR match_id IS NOT NULL)
  );

  CREATE INDEX IF NOT EXISTS idx_classic_entry_holds_state ON classic_entry_holds (state);
  CREATE INDEX IF NOT EXISTS idx_classic_entry_holds_room ON classic_entry_holds (room_id);
`;
}

/**
 * 0021: Classic Domino's results and statistics (design 02, "Datubāze" and
 * "reitings"; owner decisions 6 and 7; J21). Written once per match that ended
 * at its table, in the transaction that settles its money and sets
 * `ended_normally`, so a match cut short or cancelled never counts.
 *
 * `classic_results`: one row per seat. Only a person's seat has an account
 * (`user_id`, NULL once the account is deleted) and a prize; a guest has
 * neither; a bot sat to the end. A leaver's seat has the place its bot reached
 * and `outcome = 'left'`; one away at the end is `absent` (J15).
 *
 * `classic_user_stats`: one row per account that played, never mixed with MP's
 * `user_stats`. Every game has a place or was left (a leaver's game is a loss
 * with no place: 02); wins are `place1`. The rated columns count only matches
 * of four registered accounts (decision 6) for the leaderboard: win rate,
 * shown after 10 games (J21), ties by more games, then the earlier last win.
 * Only `CREATE ... IF NOT EXISTS`: identical in both dialects, safe to run again.
 */
function classicResultsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS classic_results (
    match_id   TEXT NOT NULL REFERENCES classic_matches (id),
    seat       INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
    player     TEXT NOT NULL CHECK (player IN ('human', 'guest', 'bot')),
    user_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
    place      INTEGER NOT NULL CHECK (place BETWEEN 1 AND 4),
    points     INTEGER NOT NULL CHECK (points >= 0),
    rounds_won INTEGER NOT NULL CHECK (rounds_won >= 0),
    outcome    TEXT NOT NULL CHECK (outcome IN ('finished', 'left', 'absent')),
    payout     INTEGER NOT NULL DEFAULT 0 CHECK (payout >= 0),
    PRIMARY KEY (match_id, seat),
    UNIQUE (match_id, place),
    CHECK (player = 'human' OR (user_id IS NULL AND payout = 0)),
    CHECK (player <> 'bot' OR outcome = 'finished')
  );

  CREATE INDEX IF NOT EXISTS idx_classic_results_user ON classic_results (user_id);

${classicStatsTable(t, "classic_user_stats")}`;
}

/** An account's statistics in one of the games of Classic's rooms, as 0021 describes them. */
function classicStatsTable(t: DialectTypes, table: "classic_user_stats" | "fives_user_stats"): string {
  return `  CREATE TABLE IF NOT EXISTS ${table} (
    user_id           TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    games             INTEGER NOT NULL DEFAULT 0 CHECK (games >= 0),
    place1            INTEGER NOT NULL DEFAULT 0 CHECK (place1 >= 0),
    place2            INTEGER NOT NULL DEFAULT 0 CHECK (place2 >= 0),
    place3            INTEGER NOT NULL DEFAULT 0 CHECK (place3 >= 0),
    place4            INTEGER NOT NULL DEFAULT 0 CHECK (place4 >= 0),
    left_games        INTEGER NOT NULL DEFAULT 0 CHECK (left_games >= 0),
    points            INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
    rounds_won        INTEGER NOT NULL DEFAULT 0 CHECK (rounds_won >= 0),
    rated_games       INTEGER NOT NULL DEFAULT 0 CHECK (rated_games >= 0),
    rated_wins        INTEGER NOT NULL DEFAULT 0 CHECK (rated_wins >= 0),
    last_rated_win_at ${t.bigint},
    updated_at        ${t.bigint} NOT NULL,
    CHECK (place1 + place2 + place3 + place4 + left_games = games),
    CHECK (rated_games <= games AND rated_wins <= rated_games AND rated_wins <= place1),
    CHECK ((rated_wins = 0 AND last_rated_win_at IS NULL) OR (rated_wins > 0 AND last_rated_win_at IS NOT NULL))
  );

  CREATE INDEX IF NOT EXISTS idx_${table}_rated ON ${table} (rated_games);
`;
}

/**
 * 0022: the release notes of the update service (design: docs/backend/update-service,
 * 03-patch-notes.md). The English notes are files of the release; here is only what a
 * release's files cannot know.
 *
 * `applied_releases`: when players got a version. `applied_with` names the version it
 * came with when it never ran by itself. Written once, by the server when it starts.
 *
 * `release_note_translations`: a version's sections in one language, made when it is
 * first asked for. `source_hash` is of the English text it was made from.
 *
 * `users.last_seen_release`: the newest version whose notes the account has opened.
 *
 * Only adds, so the release before this one still runs after a rollback.
 */
function releaseNotesSchema(t: DialectTypes, dialect: SchemaDialect): string {
  // SQLite has no `ADD COLUMN IF NOT EXISTS`; its runner makes the migration atomic instead (0014).
  const addColumn = dialect === "pg" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
  return `
  CREATE TABLE IF NOT EXISTS applied_releases (
    version      TEXT PRIMARY KEY,
    applied_at   ${t.bigint} NOT NULL,
    applied_with TEXT
  );

  CREATE TABLE IF NOT EXISTS release_note_translations (
    version     TEXT NOT NULL,
    lang        TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    sections    ${t.json} NOT NULL,
    PRIMARY KEY (version, lang)
  );

  ALTER TABLE users ${addColumn} last_seen_release TEXT;
`;
}

/**
 * 0023: what each account chose to wear, as JSON. A row means the player has chosen, even
 * when the choice is empty. The vault's engravings are not in it: they follow from what is owned.
 *
 * Not a column of `user_preferences`: a new row there would also set the language of an
 * account that never chose one.
 */
function userLoadoutSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS user_loadout (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    loadout    TEXT NOT NULL,
    updated_at ${t.bigint} NOT NULL
  );
`;
}

/**
 * 0024: how often each account bid each number, and how often it then took exactly that
 * many tricks. Counted up with the game's row in `player_game_results`, so it starts
 * empty: the games before it kept no bids.
 */
function playerBidStatsSchema(): string {
  return `
  CREATE TABLE IF NOT EXISTS player_bid_stats (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    mode    TEXT NOT NULL CHECK (mode IN ('sp', 'mp')),
    bid     INTEGER NOT NULL CHECK (bid BETWEEN 0 AND 7),
    played  INTEGER NOT NULL CHECK (played > 0),
    made    INTEGER NOT NULL CHECK (made BETWEEN 0 AND played),
    PRIMARY KEY (user_id, mode, bid)
  );
`;
}

/**
 * 0025: the seats that play with Lightning, as a JSON list of seat numbers in order, decided as
 * a game is made: a Domino Poker match, for its replay, and a cup table, for a restart before
 * its first checkpoint. NULL: from before Lightning. Only adds.
 */
function lightningSeatsSchema(t: DialectTypes, dialect: SchemaDialect): string {
  const add = dialect === "pg" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
  return `
  ALTER TABLE matches ${add} lightning_seats ${t.json};
  ALTER TABLE cup_tables ${add} lightning_seats ${t.json};
`;
}

/**
 * 0026: what others may know an account by, instead of its id (`PublicKey` in shared): 32 random
 * hex digits. Every account there is gets one here, a new one as it is made.
 *
 * The column may be empty: the release before this one, back after a rollback, makes accounts
 * without it. The next read of such an account fills it in (`publicKeyOf` in both storages).
 *
 * Only adds. Run again it changes no key that is there.
 */
function publicKeySchema(dialect: SchemaDialect): string {
  const [add, random] =
    dialect === "pg"
      ? ["ADD COLUMN IF NOT EXISTS", "replace(gen_random_uuid()::text, '-', '')"]
      : ["ADD COLUMN", "lower(hex(randomblob(16)))"];
  return `
  ALTER TABLE users ${add} public_key TEXT;
  UPDATE users SET public_key = ${random} WHERE public_key IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_key ON users (public_key) WHERE public_key IS NOT NULL;
`;
}

/**
 * 0027: what each account shows on its profile: whether its stats are for others, and which
 * trophies, a JSON list of ids in order, which may be empty. `showcase` NULL, like no row at all:
 * the player has not chosen. The trophies themselves are not stored: they follow from what the player has done.
 */
function userProfileSchema(): string {
  return `
  CREATE TABLE IF NOT EXISTS user_profile (
    user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    public_stats BOOLEAN NOT NULL DEFAULT true,
    showcase     TEXT
  );
`;
}

/**
 * 0028: the donations to a cup's prize money, one row each (the states: `cup/donation.ts` in shared).
 * The row is written before the coins are taken, as an entry's is, so every `cup_donation` row of
 * the ledger is found from here. `id` is the giver's own, so a donation asked for twice is one.
 * An amount is even: half of it goes into the fund.
 *
 * `user_id` has no reference to `users`: the fund of a cup stays what it was when a giver deletes
 * the account. Only adds.
 */
function cupDonationsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS cup_donations (
    user_id      TEXT NOT NULL,
    id           TEXT NOT NULL,
    cup_id       TEXT NOT NULL REFERENCES cups (id),
    display_name TEXT NOT NULL,
    amount       INTEGER NOT NULL CHECK (amount > 0 AND amount % 2 = 0),
    state        TEXT NOT NULL CHECK (state IN ('pending', 'confirmed', 'refunded')),
    created_at   ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, id)
  );

  CREATE INDEX IF NOT EXISTS idx_cup_donations_cup ON cup_donations (cup_id);
`;
}

/**
 * 0029: what each `store_spend` of the ledger was for (`CoinStore.spend`): written with it, in one
 * transaction. `uuid` is the payer's own, so a request sent again is one spend; whether it is the
 * same request is told by the rest of the row. `kind` is checked by the code, as the ledger's
 * reasons are, so a new kind needs no migration. Goes with its account. Only adds.
 */
function storeSpendsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS store_spends (
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    uuid       TEXT NOT NULL,
    kind       TEXT NOT NULL,
    item       TEXT NOT NULL,
    price      INTEGER NOT NULL CHECK (price > 0),
    target     TEXT NOT NULL,
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, uuid)
  );
`;
}

/**
 * 0030: each account's boss tickets, one row for its whole life (the rules: `sp/bossTicket.ts`).
 * `id` is the uuid of the purchase, so a row of `store_spends` names its ticket and a purchase asked
 * for twice is one. The checks leave no state that means nothing, and no account has two open at once.
 * Points are not stored: they follow from the tickets won. Goes with its account. Only adds.
 */
function bossTicketsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS boss_tickets (
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    tier       TEXT NOT NULL CHECK (tier IN ('silver', 'obsidian')),
    status     TEXT NOT NULL CHECK (status IN ('open', 'won', 'lost')),
    starts     INTEGER NOT NULL CHECK (starts BETWEEN 0 AND 2),
    created_at ${t.bigint} NOT NULL,
    started_at ${t.bigint},
    settled_at ${t.bigint},
    PRIMARY KEY (user_id, id),
    CHECK ((starts = 0) = (started_at IS NULL)),
    CHECK ((status = 'open') = (settled_at IS NULL)),
    CHECK (status = 'open' OR starts > 0)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_boss_tickets_open ON boss_tickets (user_id) WHERE status = 'open';
`;
}

/**
 * 0031: what tells a game that was played to its end from one that only ended (`finishedGames.ts`).
 * `player_game_results.away` is 1 when the game played the seat at the end instead of its person;
 * empty counts as played. `boss_tickets.finished_at` is when the ticket's game was played to its end;
 * it stays empty for one lost by giving up, which `settled_at` does not tell apart.
 *
 * Only adds. Both are empty in every row from before, and in those the release before this one writes after a rollback.
 */
function finishedGamesSchema(t: DialectTypes, dialect: SchemaDialect): string {
  const add = dialect === "pg" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
  return `
  ALTER TABLE player_game_results ${add} away INTEGER;
  ALTER TABLE boss_tickets ${add} finished_at ${t.bigint};
`;
}

/**
 * 0032: matches against bots, from their start to the player's place (`SoloGameStore.ts`).
 * `seed` gives the deals, so the server can play the match again from the plays the page sends.
 * Open while it has neither a place nor an end; the checks let no row have only one of them.
 * Goes with its account. Only adds.
 */
function soloGamesSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS solo_games (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    rules       TEXT NOT NULL,
    seed        TEXT NOT NULL,
    target      INTEGER NOT NULL CHECK (target > 0),
    level       TEXT NOT NULL,
    started_at  ${t.bigint} NOT NULL,
    finished_at ${t.bigint} CHECK (finished_at >= started_at),
    place       INTEGER CHECK (place BETWEEN 1 AND 4),
    CHECK ((finished_at IS NULL) = (place IS NULL))
  );

  CREATE INDEX IF NOT EXISTS idx_solo_games_user ON solo_games (user_id, started_at);
`;
}

/**
 * 0033: the Daily Pyramid (`PyramidStore.ts`). A day has one deal for everyone, and its `seed`
 * never leaves the server. An account has one run of a day, open until `finished_at`: that is
 * when it was cleared, and there is no other end. A run goes with its account. Only adds.
 */
function dailyPyramidSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS pyramid_days (
    day        TEXT PRIMARY KEY,
    seed       TEXT NOT NULL,
    deal       TEXT NOT NULL,
    par        INTEGER NOT NULL CHECK (par BETWEEN 3 AND 6),
    created_at ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pyramid_runs (
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day         TEXT NOT NULL REFERENCES pyramid_days (day),
    started_at  ${t.bigint} NOT NULL,
    finished_at ${t.bigint},
    parks       INTEGER,
    undos       INTEGER,
    moves       TEXT,
    PRIMARY KEY (user_id, day),
    CHECK ((finished_at IS NULL) = (parks IS NULL))
  );

  CREATE INDEX IF NOT EXISTS idx_pyramid_runs_list ON pyramid_runs (day, parks);
`;
}

/**
 * 0034: the Daily Wheel's spins (`WheelStore.ts`), each with what it paid. `ref` is one per
 * account: `wheel:<yyyymmdd>:<1-3>`, or `wheel:gold:<n>` for a golden spin, whose `day` is NULL.
 * Goes with its account. Only adds.
 */
function dailyWheelSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS wheel_spins (
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    ref        TEXT NOT NULL,
    day        TEXT,
    stops      TEXT NOT NULL,
    coins      INTEGER NOT NULL CHECK (coins > 0),
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, ref)
  );
`;
}

/**
 * 0035: All Fives in Classic's rooms. `classic_matches.rules` says which game a match was; the ones
 * there are, and any the release before writes, are Classic's. Its results stay in `classic_results`,
 * its statistics have a table of their own, so no number of Classic's ever counts one. Only adds.
 * The column has no CHECK: PostgreSQL would read every match to prove it while nobody can write one.
 */
function allFivesSchema(t: DialectTypes, dialect: SchemaDialect): string {
  const addColumn = dialect === "pg" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
  return `
${classicStatsTable(t, "fives_user_stats")}
  ALTER TABLE classic_matches ${addColumn} rules TEXT NOT NULL DEFAULT 'classic';
`;
}

/**
 * 0036: the small copies of an uploaded avatar, beside it in its row, so that they go when it goes.
 * `small_of` is the `updated_at` of the picture they were made of: the release before replaces a
 * picture without knowing of its copies, and they must not outlive it. Only adds, all nullable.
 */
function avatarSizesSchema(t: DialectTypes, dialect: SchemaDialect): string {
  const addColumn = dialect === "pg" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
  return `
  ALTER TABLE user_avatars ${addColumn} bytes_48 ${t.bytes};
  ALTER TABLE user_avatars ${addColumn} bytes_96 ${t.bytes};
  ALTER TABLE user_avatars ${addColumn} small_of ${t.bigint};
`;
}

/**
 * 0037: visits as numbers (`VisitStore.ts`). A row is a day and what the visits have in common,
 * and `total` how many reports there were: no address, no account, no row of one person.
 * `game` is empty for a step that is no game; `first` is 1 for a step that counts the visit
 * and 0 for its later games. Only adds.
 */
function visitCountsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS visit_counts (
    day      TEXT NOT NULL,
    country  TEXT NOT NULL,
    language TEXT NOT NULL,
    platform TEXT NOT NULL,
    source   TEXT NOT NULL,
    landing  TEXT NOT NULL,
    step     TEXT NOT NULL,
    game     TEXT NOT NULL,
    first    INTEGER NOT NULL CHECK (first IN (0, 1)),
    total    ${t.bigint} NOT NULL CHECK (total > 0),
    PRIMARY KEY (day, country, language, platform, source, landing, step, game, first)
  );
`;
}

/** A column for a table that is there already. SQLite cannot be told "if it is not there"; its runner takes a step once. */
function addColumn(dialect: SchemaDialect, table: string, column: string): string {
  return `ALTER TABLE ${table} ADD COLUMN ${dialect === "pg" ? "IF NOT EXISTS " : ""}${column};`;
}

/**
 * 0038: when an account was last here (`AuthStore.seen`). NULL: not since this column is there.
 * Only adds.
 */
function lastSeenSchema(t: DialectTypes, dialect: SchemaDialect): string {
  return `
  ${addColumn(dialect, "users", `last_seen_at ${t.bigint}`)}
`;
}

/** 0039: the last change of each switch of a part of the game (`SwitchStore.ts`). No row: the part is on. Only adds. */
function siteSwitchesSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS site_switches (
    key        TEXT PRIMARY KEY,
    is_on      INTEGER NOT NULL CHECK (is_on IN (0, 1)),
    reason     TEXT NOT NULL,
    changed_by TEXT NOT NULL,
    changed_at ${t.bigint} NOT NULL
  );
`;
}

/**
 * 0040: friends and blocks (`FriendStore.ts`). A pair of accounts has one row, whoever asked, in the
 * order `pairOf` puts them: no CHECK of it, for each database compares text in its own way. A block is
 * one account's own. The row of a pair may stand beside a block: then the blocked one asked, and only
 * they see it. Both go with either account. Only adds.
 */
function friendsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS friendships (
    user_a      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    user_b      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    asked_by    TEXT NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('asked', 'friends')),
    created_at  ${t.bigint} NOT NULL,
    accepted_at ${t.bigint},
    PRIMARY KEY (user_a, user_b),
    CHECK (user_a <> user_b),
    CHECK (asked_by IN (user_a, user_b)),
    CHECK ((state = 'friends') = (accepted_at IS NOT NULL))
  );

  CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships (user_b);

  CREATE TABLE IF NOT EXISTS user_blocks (
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, blocked_id),
    CHECK (user_id <> blocked_id)
  );

  CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);
`;
}

/**
 * 0041: who invited whom, and what waits to be opened.
 *
 * `invite_codes`: the code of an account's own link, one for each account. `referrals`: who invited an
 * account, one row for each invited one and for good; `played_at` is when it had played enough,
 * `paid_at` when the inviter was paid for it, NULL while they wait for a free place. The row outlives
 * both accounts: what an inviter has earned by friends must not go with a friend's account, so
 * `invited_id` has no reference, and a friend still gets their own coins when the inviter is gone, so
 * `inviter_id` is emptied and the row stays. `parcels`: what an account has earned and not opened yet;
 * its coins are paid when it is opened, under the same `ref`. Only adds.
 */
function invitesSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS invite_codes (
    code       TEXT NOT NULL PRIMARY KEY,
    user_id    TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
    created_at ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS referrals (
    invited_id TEXT NOT NULL PRIMARY KEY,
    inviter_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at ${t.bigint} NOT NULL,
    played_at  ${t.bigint},
    paid_at    ${t.bigint},
    CHECK (invited_id <> inviter_id),
    CHECK (paid_at IS NULL OR played_at IS NOT NULL)
  );

  CREATE INDEX IF NOT EXISTS idx_referrals_inviter ON referrals (inviter_id, paid_at);

  CREATE TABLE IF NOT EXISTS parcels (
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    ref        TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('small', 'club', 'casket', 'egg')),
    coins      ${t.bigint} NOT NULL DEFAULT 0 CHECK (coins >= 0),
    reason     TEXT,
    item       TEXT,
    params     ${t.json} NOT NULL,
    created_at ${t.bigint} NOT NULL,
    opened_at  ${t.bigint},
    PRIMARY KEY (user_id, ref)
  );

  CREATE INDEX IF NOT EXISTS idx_parcels_waiting ON parcels (user_id) WHERE opened_at IS NULL;
`;
}

/**
 * 0042: teams, their bank, their crystal and their chat.
 *
 * `teams`: one row for each, also for a closed one, whose name and tag are free again; by their keys two of them count as
 * the same. `leader_id` has no reference: an account that is gone leaves the team in need of a leader, not without its row.
 * `closed_through` is the last day whose books are closed, `last_seq` the last line of the chat. `disbands_at`: when the team
 * closes, if `disbands_by` has disbanded it. A member who saves it puts that day into `payouts_from`: until then its bank
 * gives nothing out.
 * `team_members`: one row for an account, so it is in one team.
 * `team_departures`: how an account's last team ended, until it is in another. `team_applications` and `team_requests`:
 * who wants to come in, and who wants coins, one open request for each account. `team_ledger`: every movement of the bank,
 * with what was in it afterwards. `team_days`: the days on which somebody played, each paid once; NULL in `income` is not
 * paid yet, 0 is paid with nothing. `team_messages`: what is said, and what happened; `keep` holds a line when old ones go.
 * `crystal_investments`: who put how much into the crystal; what it holds in all is `teams.invested`.
 *
 * An account takes along what is its own. The books, the chat and the crystal belong to the team: there only the name goes.
 * `team_messages.kind` and `team_ledger.reason` have no CHECK: the release before must be able to stand on what a later one
 * has written. Only adds.
 */
function teamsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS teams (
    id              TEXT NOT NULL PRIMARY KEY,
    name            TEXT NOT NULL,
    name_key        TEXT NOT NULL,
    tag             TEXT NOT NULL,
    tag_key         TEXT NOT NULL,
    crest           TEXT NOT NULL,
    leader_id       TEXT NOT NULL,
    invite_code     TEXT NOT NULL UNIQUE,
    bank            ${t.bigint} NOT NULL DEFAULT 0 CHECK (bank >= 0),
    invested        ${t.bigint} NOT NULL DEFAULT 0 CHECK (invested >= 0),
    level           INTEGER NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 30),
    played_days     INTEGER NOT NULL DEFAULT 0,
    closed_through  TEXT NOT NULL,
    last_seq        INTEGER NOT NULL DEFAULT 0,
    leader_mail_for ${t.bigint},
    disbands_at     ${t.bigint},
    disbands_by     TEXT,
    payouts_from    ${t.bigint},
    created_at      ${t.bigint} NOT NULL,
    closed_at       ${t.bigint}
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_name ON teams (name_key) WHERE closed_at IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_tag ON teams (tag_key) WHERE closed_at IS NULL;

  CREATE TABLE IF NOT EXISTS team_members (
    user_id     TEXT NOT NULL PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id     TEXT NOT NULL REFERENCES teams (id),
    joined_at   ${t.bigint} NOT NULL,
    read_seq    INTEGER NOT NULL DEFAULT 0,
    shown_day   TEXT,
    shown_level INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members (team_id);

  CREATE TABLE IF NOT EXISTS team_departures (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL,
    left_at ${t.bigint} NOT NULL,
    how     TEXT NOT NULL CHECK (how IN ('left', 'removed', 'closed')),
    share   ${t.bigint},
    reason  TEXT,
    seen    INTEGER NOT NULL DEFAULT 0 CHECK (seen IN (0, 1))
  );

  CREATE TABLE IF NOT EXISTS team_applications (
    team_id    TEXT NOT NULL REFERENCES teams (id),
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at ${t.bigint} NOT NULL,
    refused_at ${t.bigint},
    PRIMARY KEY (team_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_team_applications_user ON team_applications (user_id);

  CREATE TABLE IF NOT EXISTS team_requests (
    id         TEXT NOT NULL PRIMARY KEY,
    team_id    TEXT NOT NULL REFERENCES teams (id),
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    amount     ${t.bigint} NOT NULL CHECK (amount > 0),
    reason     TEXT NOT NULL,
    state      TEXT NOT NULL CHECK (state IN ('open', 'approved', 'declined', 'cancelled', 'expired')),
    granted    ${t.bigint},
    answer     TEXT,
    created_at ${t.bigint} NOT NULL,
    decided_at ${t.bigint},
    CHECK ((state = 'approved') = (granted IS NOT NULL)),
    CHECK ((state = 'open') = (decided_at IS NULL))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_team_requests_open ON team_requests (user_id) WHERE state = 'open';
  CREATE INDEX IF NOT EXISTS idx_team_requests_team ON team_requests (team_id, state);

  CREATE TABLE IF NOT EXISTS team_ledger (
    id         TEXT NOT NULL PRIMARY KEY,
    team_id    TEXT NOT NULL REFERENCES teams (id),
    delta      ${t.bigint} NOT NULL CHECK (delta <> 0),
    balance    ${t.bigint} NOT NULL CHECK (balance >= 0),
    reason     TEXT NOT NULL,
    ref        TEXT NOT NULL,
    member_id  TEXT REFERENCES users (id) ON DELETE SET NULL,
    by_id      TEXT REFERENCES users (id) ON DELETE SET NULL,
    created_at ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_team_ledger_team ON team_ledger (team_id, created_at);

  CREATE TABLE IF NOT EXISTS team_days (
    team_id TEXT NOT NULL REFERENCES teams (id),
    day     TEXT NOT NULL,
    active  INTEGER NOT NULL CHECK (active BETWEEN 1 AND 10),
    level   INTEGER NOT NULL,
    income  ${t.bigint} CHECK (income >= 0),
    PRIMARY KEY (team_id, day)
  );

  CREATE TABLE IF NOT EXISTS team_messages (
    team_id    TEXT NOT NULL REFERENCES teams (id),
    seq        INTEGER NOT NULL CHECK (seq > 0),
    kind       TEXT NOT NULL,
    author_id  TEXT REFERENCES users (id) ON DELETE SET NULL,
    text       TEXT,
    data       ${t.json},
    request_id TEXT,
    sent_id    TEXT,
    keep       INTEGER NOT NULL DEFAULT 0 CHECK (keep IN (0, 1)),
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (team_id, seq),
    CHECK ((kind = 'text') = (text IS NOT NULL))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_team_messages_sent ON team_messages (team_id, author_id, sent_id) WHERE sent_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_team_messages_created ON team_messages (created_at);

  CREATE TABLE IF NOT EXISTS crystal_investments (
    id         TEXT NOT NULL PRIMARY KEY,
    team_id    TEXT NOT NULL REFERENCES teams (id),
    user_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
    amount     INTEGER NOT NULL CHECK (amount > 0),
    created_at ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_crystal_investments_member ON crystal_investments (team_id, user_id, created_at);
`;
}

/**
 * 0043: `cup_seats.away` is 1 when the autopilot played the seat at the end of its match instead of its person, as
 * `player_game_results.away` says it of a room's. Empty counts as played: so are the seats from before, those the
 * release before writes after a rollback, and a bot's. The index is for the count of one account's games. Only adds.
 */
function cupSeatAwaySchema(dialect: SchemaDialect): string {
  return `
  ${addColumn(dialect, "cup_seats", "away INTEGER")}
  CREATE INDEX IF NOT EXISTS idx_cup_seats_user ON cup_seats (user_id);
`;
}

/**
 * 0044: the pictures of crests (`CrestStore`, `teams/crestImage.ts`), WebP in three widths, one row for each crest however many
 * teams have it. No reference to a team: a picture stays when the last team that had it is closed or has another. The index
 * tells a crest no team has from one that is not drawn yet, without looking through the teams. Only adds.
 */
function teamCrestsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS team_crests (
    code       TEXT NOT NULL PRIMARY KEY,
    bytes_96   ${t.bytes} NOT NULL,
    bytes_256  ${t.bytes} NOT NULL,
    bytes_1024 ${t.bytes} NOT NULL,
    created_at ${t.bigint} NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_teams_crest ON teams (crest);
`;
}

/**
 * 0045: what the crystal of a team gives its members back. `teams.back_level` is the last of the levels that bring it which was
 * paid for: one the release before reaches after a rollback is above it, and is paid for later. `team_members.back_until` counts
 * coins, not time: a tenth of so many of those the member has put in since they joined has come back. `crystal_keepers` is who
 * keeps the trophy of a level, also when they have left the team it only names. Only adds.
 */
function crystalBackSchema(t: DialectTypes, dialect: SchemaDialect): string {
  return `
  ${addColumn(dialect, "teams", "back_level INTEGER NOT NULL DEFAULT 0")}
  ${addColumn(dialect, "team_members", `back_until ${t.bigint} NOT NULL DEFAULT 0`)}
  CREATE TABLE IF NOT EXISTS crystal_keepers (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level      INTEGER NOT NULL,
    team_id    TEXT NOT NULL,
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, level)
  );
`;
}

/**
 * 0046: Crystal Eye (`teams/eyeTeams.ts`), a secret in every column: who may read one while its game runs is told what others
 * must not know. `eye_teams`: a JSON list with a number or null for each seat, seat 0 first: with which of the teams at this table it
 * has the Eye. Decided as a game is made: of a cup table for a restart, of a match for its replay. NULL: nobody has it, or the game
 * was made by the release before. `match_eyes`: the tile a player opened in a round of a match, and the last event before that,
 * so a replay knows from which decision on it was seen. Only adds.
 */
function crystalEyeSchema(t: DialectTypes, dialect: SchemaDialect): string {
  return `
  ${addColumn(dialect, "cup_tables", `eye_teams ${t.json}`)}
  ${addColumn(dialect, "matches", `eye_teams ${t.json}`)}
  CREATE TABLE IF NOT EXISTS match_eyes (
    match_id    TEXT NOT NULL,
    round       INTEGER NOT NULL,
    seat        INTEGER NOT NULL,
    target_seat INTEGER NOT NULL,
    side1       INTEGER NOT NULL,
    side2       INTEGER NOT NULL,
    event_seq   ${t.bigint} NOT NULL,
    PRIMARY KEY (match_id, round, seat)
  );
`;
}

/**
 * 0047: `player_sessions.updated_at` says from now on when a session was last used, and one unused for thirty days ends
 * (`SessionManager.endUnused`). Until now it only said when the session began, so those there are count from this update on.
 * A release before this one writes the column as a session begins and never reads it. With SQLite there is no such table.
 */
function sessionUseSchema(dialect: SchemaDialect): string {
  return dialect === "pg" ? `UPDATE player_sessions SET updated_at = GREATEST(updated_at, (EXTRACT(EPOCH FROM now()) * 1000)::bigint);` : "";
}

/**
 * 0048: how much of `player_bid_stats` is from rated multiplayer games (`isRatedMatch`), the only ones the statistics count.
 * The sums do not say which games they are from, so for the games there are the matches are read again: each round's end is kept
 * with what every seat bid and took, and `match_user_outcomes` has a row for each player of a rated match. Games from before the
 * bids were counted (0024) stay out, as they are out of the sums. A game without its events adds nothing.
 *
 * Only adds: `played` and `made` go on as they were. The release before knows neither column, so the bids of a rated game that
 * ends while it runs again after a rollback are missing here.
 */
function ratedBidsSchema(dialect: SchemaDialect): string {
  const each = (json: string, path: string, name: string): string =>
    dialect === "pg" ? `jsonb_path_query(${json}, '${path}[*]') AS ${name} (value)` : `json_each(${json}, '${path}') AS ${name}`;
  return `
  ${addColumn(dialect, "player_bid_stats", "rated_played INTEGER NOT NULL DEFAULT 0")}
  ${addColumn(dialect, "player_bid_stats", "rated_made INTEGER NOT NULL DEFAULT 0")}
  UPDATE player_bid_stats SET rated_played = rated.played, rated_made = rated.made
    FROM (
      SELECT o.user_id, CAST(result.value ->> 'bid' AS INTEGER) AS bid, COUNT(*) AS played,
             SUM(CASE WHEN result.value ->> 'tricksWon' = result.value ->> 'bid' THEN 1 ELSE 0 END) AS made
        FROM match_user_outcomes o
        JOIN player_game_results r ON r.id = 'mp:' || o.match_id || ':' || o.user_id
        JOIN matches m ON m.match_id = o.match_id
        JOIN match_events e ON e.match_id = o.match_id
        CROSS JOIN ${each("m.players_json", "$", "seat")}
        CROSS JOIN ${each("e.event_json", "$.playerResults", "result")}
       WHERE r.completed_at >= (SELECT applied_at FROM schema_migrations WHERE id = '0024_player_bid_stats')
         AND e.event_json ->> 'type' = 'ROUND_RESULT'
         AND seat.value ->> 'userId' = o.user_id
         AND result.value ->> 'playerId' = seat.value ->> 'corePlayerId'
       GROUP BY 1, 2
    ) AS rated
   WHERE player_bid_stats.mode = 'mp' AND player_bid_stats.user_id = rated.user_id AND player_bid_stats.bid = rated.bid;
`;
}

/**
 * 0049: the weekly league and the personal rating (`LeagueStore`, `packages/shared/src/league`). Played on PostgreSQL only; SQLite
 * has the tables too, for what counts the games of an account is one text for both. Days and weeks by the names of `dayOf` and `weekOf`.
 *
 * `league_weeks.bands`: which levels share groups. `absent_fall` is 0 when the week could not be played: then nobody falls.
 * `league_groups.seed`, `league_days.seed`, `league_days.dealers`: secrets. Who has a group's seed knows its tiles of all seven days.
 * `league_days.bots`: what the bots had on the same tiles (`DayBots`), a secret for everybody whose own game of the day is not over.
 * `league_entries`: somebody's place in a week; `days` to `reward` are written when it is closed, `paid_at` when the prize is given.
 * `league_runs`: the one game of an account on a day. `actions` is all that was done at the table and `hints` the help used, both as
 * lists; `lightning` and `eye` are what the person plays with. `rev` lets one server at a time go on with it. `points` are the game's
 * own: what a day brings is worked out when it is read (`dayScore`).
 * `league_players`: where an account stands. `away`: weeks in a row without a finished game. `shown_week`: the last closed week it has seen.
 * `rating_weeks`: a `RatingWeek`. `rating_games`: each online game that has counted, once for each player, with `delta` in thousandths of
 * a point and the whole ratings that were seen before and after it.
 *
 * Only adds.
 */
function leagueSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS league_weeks (
    week        TEXT NOT NULL PRIMARY KEY,
    state       TEXT NOT NULL CHECK (state IN ('open', 'closed')),
    bands       TEXT NOT NULL,
    absent_fall INTEGER NOT NULL DEFAULT 1 CHECK (absent_fall IN (0, 1)),
    closed_at   ${t.bigint},
    CHECK ((closed_at IS NOT NULL) = (state = 'closed'))
  );

  CREATE TABLE IF NOT EXISTS league_groups (
    id   TEXT NOT NULL PRIMARY KEY,
    week TEXT NOT NULL REFERENCES league_weeks (week),
    band INTEGER NOT NULL,
    nr   INTEGER NOT NULL,
    seed TEXT NOT NULL,
    UNIQUE (week, band, nr)
  );

  CREATE TABLE IF NOT EXISTS league_entries (
    week      TEXT NOT NULL REFERENCES league_weeks (week),
    user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    group_id  TEXT NOT NULL REFERENCES league_groups (id),
    level     INTEGER NOT NULL CHECK (level BETWEEN 1 AND 10),
    joined_at ${t.bigint} NOT NULL,
    days      INTEGER,
    points    INTEGER,
    place     INTEGER,
    new_level INTEGER,
    reward    INTEGER,
    paid_at   ${t.bigint},
    PRIMARY KEY (week, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_league_entries_group ON league_entries (group_id);
  CREATE INDEX IF NOT EXISTS idx_league_entries_user ON league_entries (user_id);

  CREATE TABLE IF NOT EXISTS league_days (
    group_id TEXT NOT NULL REFERENCES league_groups (id),
    day      TEXT NOT NULL,
    seed     TEXT NOT NULL,
    dealers  TEXT NOT NULL,
    bots     TEXT,
    PRIMARY KEY (group_id, day)
  );

  CREATE TABLE IF NOT EXISTS league_runs (
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day         TEXT NOT NULL,
    group_id    TEXT NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('playing', 'finished', 'expired')),
    lightning   INTEGER NOT NULL DEFAULT 0 CHECK (lightning IN (0, 1)),
    eye         INTEGER NOT NULL DEFAULT 0 CHECK (eye IN (0, 1)),
    actions     TEXT NOT NULL,
    hints       TEXT NOT NULL,
    rev         INTEGER NOT NULL DEFAULT 0,
    started_at  ${t.bigint} NOT NULL,
    finished_at ${t.bigint},
    points      INTEGER,
    PRIMARY KEY (user_id, day),
    FOREIGN KEY (group_id, day) REFERENCES league_days (group_id, day),
    CHECK ((state = 'finished') = (points IS NOT NULL)),
    CHECK ((state = 'finished') = (finished_at IS NOT NULL))
  );

  CREATE INDEX IF NOT EXISTS idx_league_runs_day ON league_runs (group_id, day);
  CREATE INDEX IF NOT EXISTS idx_league_runs_state ON league_runs (state, day);

  CREATE TABLE IF NOT EXISTS league_players (
    user_id    TEXT NOT NULL PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    level      INTEGER NOT NULL CHECK (level BETWEEN 1 AND 10),
    best_level INTEGER NOT NULL CHECK (best_level BETWEEN 1 AND 10),
    away       INTEGER NOT NULL DEFAULT 0,
    shown_week TEXT,
    updated_at ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rating_weeks (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    week    TEXT NOT NULL,
    before  INTEGER NOT NULL,
    online  INTEGER NOT NULL DEFAULT 0,
    league  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, week)
  );

  CREATE TABLE IF NOT EXISTS rating_games (
    match_id      TEXT NOT NULL,
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    week          TEXT NOT NULL,
    delta         INTEGER NOT NULL,
    rating_before INTEGER NOT NULL,
    rating_after  INTEGER NOT NULL,
    PRIMARY KEY (match_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_rating_games_user ON rating_games (user_id);
`;
}

/**
 * 0050: what the Analyst found in a finished game, one row for each player of it (`VerdictStore`). A game that waits for it has
 * no row, so nothing is lost between the end of a game and a queue: not in a crash, and not while the release before runs again.
 *
 * `match_id`: of a room its match, of the league `league:<day>`. `week`: by the name of `weekOf`, the one the game was finished in.
 * `engine`: the version of the engine that looked last, `attempts` how often it did. `rounds` and `lost` count for the week also
 * while a newer engine has only failed. `findings` is empty after a failure, and once the game is old.
 * `idx_pgr_mp_ended` finds the games of a week among all there ever were. The account leads the key, so that its deletion finds its rows.
 *
 * Goes with its account. Only adds.
 */
function matchVerdictsSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS match_verdicts (
    match_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    week        TEXT NOT NULL,
    finished_at ${t.bigint} NOT NULL,
    engine      INTEGER NOT NULL,
    state       TEXT NOT NULL,
    attempts    INTEGER NOT NULL,
    rounds      INTEGER NOT NULL CHECK (rounds >= 0),
    lost        INTEGER NOT NULL CHECK (lost >= 0),
    findings    ${t.json},
    made_at     ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, match_id)
  );

  CREATE INDEX IF NOT EXISTS idx_match_verdicts_week ON match_verdicts (week, user_id);
  CREATE INDEX IF NOT EXISTS idx_pgr_mp_ended ON player_game_results (completed_at) WHERE mode = 'mp';
`;
}

/**
 * 0051: the table of the teams, by weeks (`teams/teamWeek.ts`), named as `weekOf` does.
 *
 * `team_weeks`: a team that was there on Monday 00:00 UTC, with the level its crystal had; `is_awake` is 0 if it slept: its place
 * in the table of that Monday lasts for the week, whatever becomes of either. `team_week_members`: who was in it then. An account is in
 * one team a week, and goes out of all weeks when it is deleted.
 *
 * Only adds.
 */
function teamWeeksSchema(): string {
  return `
  CREATE TABLE IF NOT EXISTS team_weeks (
    team_id  TEXT NOT NULL REFERENCES teams (id),
    week     TEXT NOT NULL,
    level    INTEGER NOT NULL,
    is_awake INTEGER NOT NULL CHECK (is_awake IN (0, 1)),
    PRIMARY KEY (week, team_id)
  );

  CREATE TABLE IF NOT EXISTS team_week_members (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    week    TEXT NOT NULL,
    team_id TEXT NOT NULL,
    PRIMARY KEY (user_id, week),
    FOREIGN KEY (week, team_id) REFERENCES team_weeks (week, team_id)
  );

  CREATE INDEX IF NOT EXISTS idx_team_week_members_team ON team_week_members (week, team_id);
`;
}

/**
 * 0052: the puzzles of the day (`PuzzleStore`).
 *
 * `puzzles`: the stock, as `puzzleSchema` reads each. The days take them by `place`, but none that is only for practice.
 * `engine`: the version that worked the answer out. `puzzle_days`: the three of each day somebody asked for; once the stock has
 * run out a puzzle has more than one day. `puzzle_answers`: an account's first answer to each of a day's three; `choice` is the
 * place of the move among the `legal` ones. They go with their account.
 *
 * Only adds.
 */
function puzzlesSchema(t: DialectTypes): string {
  return `
  CREATE TABLE IF NOT EXISTS puzzles (
    id       TEXT PRIMARY KEY,
    engine   INTEGER NOT NULL,
    puzzle   ${t.json} NOT NULL,
    practice INTEGER NOT NULL CHECK (practice IN (0, 1)),
    place    INTEGER NOT NULL,
    added_at ${t.bigint} NOT NULL
  );

  CREATE TABLE IF NOT EXISTS puzzle_days (
    day       TEXT NOT NULL,
    nth       INTEGER NOT NULL CHECK (nth BETWEEN 1 AND 3),
    puzzle_id TEXT NOT NULL REFERENCES puzzles (id),
    PRIMARY KEY (day, nth)
  );

  CREATE INDEX IF NOT EXISTS idx_puzzle_days_puzzle ON puzzle_days (puzzle_id, day);

  CREATE TABLE IF NOT EXISTS puzzle_answers (
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day         TEXT NOT NULL,
    nth         INTEGER NOT NULL,
    choice      INTEGER NOT NULL CHECK (choice >= 0),
    is_right    INTEGER NOT NULL CHECK (is_right IN (0, 1)),
    answered_at ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, day, nth),
    FOREIGN KEY (day, nth) REFERENCES puzzle_days (day, nth)
  );

  CREATE INDEX IF NOT EXISTS idx_puzzle_answers_day ON puzzle_answers (day, nth);
`;
}

/**
 * 0053: letters between two accounts (`LetterStore`).
 *
 * `letter_threads`: the talk of two accounts, one row for a pair, whoever began it, in the order `pairOf` puts them: no CHECK of
 * it, for each database compares text in its own way. `state`: `request`, a stranger's first letter that waits for an answer;
 * `declined`, the answer was no, which the one who began is never told. `low_read`, `high_read`: up to which letter each has
 * read. `letters`: its letters, numbered from 1 in each talk; `sent_id` is made by the page, so one press is one letter.
 *
 * `table_meetings`: `user_id` sat at a table with `other_id`, last at `met_at`. `letter_reports`: what somebody told the house
 * of a talk, `reason` in their own words. `copy` holds its last letters, for the letters themselves go, and the accounts too: the report stays without them.
 * One account has one open report of another (`closed_at` is null).
 * `user_profile.letters_from`: who may write to the account: `all` who are allowed to, `friends` or `none`.
 *
 * Everything but a report goes with either account. Only adds.
 */
function lettersSchema(t: DialectTypes, dialect: SchemaDialect): string {
  return `
  ${addColumn(dialect, "user_profile", "letters_from TEXT NOT NULL DEFAULT 'all'")}

  CREATE TABLE IF NOT EXISTS letter_threads (
    id         TEXT PRIMARY KEY,
    low_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    high_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    started_by TEXT NOT NULL,
    state      TEXT NOT NULL CHECK (state IN ('request', 'open', 'declined')),
    last_seq   INTEGER NOT NULL DEFAULT 0,
    low_read   INTEGER NOT NULL DEFAULT 0,
    high_read  INTEGER NOT NULL DEFAULT 0,
    last_at    ${t.bigint} NOT NULL,
    created_at ${t.bigint} NOT NULL,
    UNIQUE (low_id, high_id),
    CHECK (low_id <> high_id),
    CHECK (started_by IN (low_id, high_id))
  );

  CREATE INDEX IF NOT EXISTS idx_letter_threads_high ON letter_threads (high_id);

  CREATE TABLE IF NOT EXISTS letters (
    thread_id  TEXT NOT NULL REFERENCES letter_threads (id) ON DELETE CASCADE,
    seq        INTEGER NOT NULL,
    author_id  TEXT NOT NULL,
    text       TEXT NOT NULL,
    sent_id    TEXT NOT NULL,
    created_at ${t.bigint} NOT NULL,
    PRIMARY KEY (thread_id, seq),
    UNIQUE (thread_id, author_id, sent_id)
  );

  CREATE INDEX IF NOT EXISTS idx_letters_created ON letters (created_at);

  CREATE TABLE IF NOT EXISTS table_meetings (
    user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    other_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    met_at   ${t.bigint} NOT NULL,
    PRIMARY KEY (user_id, other_id)
  );

  CREATE INDEX IF NOT EXISTS idx_table_meetings_other ON table_meetings (other_id);
  CREATE INDEX IF NOT EXISTS idx_table_meetings_met ON table_meetings (met_at);

  CREATE TABLE IF NOT EXISTS letter_reports (
    id          TEXT PRIMARY KEY,
    reporter_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    reported_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    reason      TEXT NOT NULL,
    copy        ${t.json} NOT NULL,
    created_at  ${t.bigint} NOT NULL,
    closed_at   ${t.bigint}
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_letter_reports_open ON letter_reports (reporter_id, reported_id) WHERE closed_at IS NULL;
  CREATE INDEX IF NOT EXISTS idx_letter_reports_reporter ON letter_reports (reporter_id);
  CREATE INDEX IF NOT EXISTS idx_letter_reports_reported ON letter_reports (reported_id);
`;
}

/**
 * Renderē sakārtoto migrāciju sarakstu dotajam dialektam. ID un secība ir
 * STABILA un identiska abiem dialektiem (versionēšanas paritāte); atšķiras tikai
 * kolonnu tipi un PG-only tabulu klātbūtne (tikai 0001).
 *
 * Jaunas migrācijas pievieno BEIGĀS, nekad nepārkārto.
 */
export function buildMigrations(dialect: SchemaDialect): readonly SchemaMigration[] {
  const t = TYPES[dialect];
  return [
    { id: "0001_initial_schema", up: initialSchema(t, dialect === "pg") },
    { id: "0002_auth_schema", up: authSchema(t) },
    { id: "0003_user_stats", up: userStatsSchema(t) },
    { id: "0004_password_reset_tokens", up: passwordResetSchema(t) },
    { id: "0005_custom_avatars", up: customAvatarSchema(t) },
    { id: "0006_user_preferences", up: userPreferencesSchema(t) },
    { id: "0007_coin_wallet", up: coinWalletSchema(t) },
    { id: "0008_player_game_results", up: playerGameResultsSchema(t) },
    { id: "0009_admin", up: adminSchema(t) },
    {
      id: "0010_coin_ledger_open_reason",
      up: coinLedgerOpenReasonSchema(t, dialect),
      // SQLite pārbūve pārvalda savu BEGIN IMMEDIATE/COMMIT (PG = DROP CONSTRAINT DO bloks).
      selfTransaction: dialect === "sqlite"
    },
    { id: "0011_bans", up: bansSchema(t) },
    { id: "0012_chat_blocked_words", up: chatModerationSchema(t) },
    {
      id: "0013_user_preferences_language_open",
      up: userPreferencesLanguageOpenSchema(t, dialect),
      // SQLite pārbūve pārvalda savu BEGIN IMMEDIATE/COMMIT (PG = DROP CONSTRAINT DO bloks).
      selfTransaction: dialect === "sqlite"
    },
    {
      id: "0014_player_game_results_duration",
      up: playerGameResultsDurationSchema(t, dialect)
    },
    {
      id: "0015_player_game_results_variant",
      up: playerGameResultsVariantSchema(dialect)
    },
    { id: "0016_slot_spins", up: slotSpinsSchema(t) },
    { id: "0017_mp_entry_holds", up: mpEntryHoldsSchema(t) },
    { id: "0018_sp_reward_tokens", up: spRewardTokensSchema(t) },
    { id: "0019_weekly_cup", up: weeklyCupSchema(t) },
    { id: "0020_classic_domino", up: classicDominoSchema(t) },
    { id: "0021_classic_results", up: classicResultsSchema(t) },
    { id: "0022_release_notes", up: releaseNotesSchema(t, dialect) },
    { id: "0023_user_loadout", up: userLoadoutSchema(t) },
    { id: "0024_player_bid_stats", up: playerBidStatsSchema() },
    { id: "0025_lightning_seats", up: lightningSeatsSchema(t, dialect) },
    { id: "0026_public_key", up: publicKeySchema(dialect) },
    { id: "0027_user_profile", up: userProfileSchema() },
    { id: "0028_cup_donations", up: cupDonationsSchema(t) },
    { id: "0029_store_spends", up: storeSpendsSchema(t) },
    { id: "0030_boss_tickets", up: bossTicketsSchema(t) },
    { id: "0031_finished_games", up: finishedGamesSchema(t, dialect) },
    { id: "0032_solo_games", up: soloGamesSchema(t) },
    { id: "0033_daily_pyramid", up: dailyPyramidSchema(t) },
    { id: "0034_daily_wheel", up: dailyWheelSchema(t) },
    { id: "0035_all_fives", up: allFivesSchema(t, dialect) },
    { id: "0036_avatar_sizes", up: avatarSizesSchema(t, dialect) },
    { id: "0037_visit_counts", up: visitCountsSchema(t) },
    { id: "0038_last_seen", up: lastSeenSchema(t, dialect) },
    { id: "0039_site_switches", up: siteSwitchesSchema(t) },
    { id: "0040_friends", up: friendsSchema(t) },
    { id: "0041_invites", up: invitesSchema(t) },
    { id: "0042_teams", up: teamsSchema(t) },
    { id: "0043_cup_seat_away", up: cupSeatAwaySchema(dialect) },
    { id: "0044_team_crests", up: teamCrestsSchema(t) },
    { id: "0045_crystal_back", up: crystalBackSchema(t, dialect) },
    { id: "0046_crystal_eye", up: crystalEyeSchema(t, dialect) },
    { id: "0047_session_use", up: sessionUseSchema(dialect) },
    { id: "0048_rated_bids", up: ratedBidsSchema(dialect) },
    { id: "0049_league", up: leagueSchema(t) },
    { id: "0050_match_verdicts", up: matchVerdictsSchema(t) },
    { id: "0051_team_weeks", up: teamWeeksSchema() },
    { id: "0052_puzzles", up: puzzlesSchema(t) },
    { id: "0053_letters", up: lettersSchema(t, dialect) }
  ];
}
