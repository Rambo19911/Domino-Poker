import { describe, expect, it } from "vitest";

import { buildMigrations } from "../../src/storage/schema.js";

const EXPECTED_IDS = [
  "0001_initial_schema",
  "0002_auth_schema",
  "0003_user_stats",
  "0004_password_reset_tokens",
  "0005_custom_avatars",
  "0006_user_preferences",
  "0007_coin_wallet",
  "0008_player_game_results",
  "0009_admin",
  "0010_coin_ledger_open_reason",
  "0011_bans",
  "0012_chat_blocked_words",
  "0013_user_preferences_language_open",
  "0014_player_game_results_duration",
  "0015_player_game_results_variant",
  "0016_slot_spins",
  "0017_mp_entry_holds",
  "0018_sp_reward_tokens",
  "0019_weekly_cup",
  "0020_classic_domino",
  "0021_classic_results",
  "0022_release_notes",
  "0023_user_loadout",
  "0024_player_bid_stats",
  "0025_lightning_seats",
  "0026_public_key",
  "0027_user_profile",
  "0028_cup_donations",
  "0029_store_spends",
  "0030_boss_tickets",
  "0031_finished_games",
  "0032_solo_games",
  "0033_daily_pyramid",
  "0034_daily_wheel",
  "0035_all_fives",
  "0036_avatar_sizes",
  "0037_visit_counts",
  "0038_last_seen",
  "0039_site_switches",
  "0040_friends",
  "0041_invites",
  "0042_teams",
  "0043_cup_seat_away",
  "0044_team_crests",
  "0045_crystal_back",
  "0046_crystal_eye",
  "0047_session_use",
  "0048_rated_bids",
  "0049_league",
  "0050_match_verdicts",
  "0051_team_weeks",
  "0052_puzzles",
  "0053_letters"
];

const SHARED_TABLES = [
  "matches",
  "match_events",
  "player_stats",
  "chat_messages",
  "users",
  "auth_tokens",
  "user_stats",
  "match_user_outcomes",
  "password_reset_tokens",
  "user_avatars",
  "user_preferences",
  "coin_balances",
  "coin_ledger",
  "player_game_results",
  "admin_sessions",
  "admin_login_codes",
  "admin_audit_log",
  "login_attempts",
  "bans",
  "chat_blocked_words",
  "slot_spins",
  "mp_entry_holds",
  "sp_reward_tokens",
  "cups",
  "cup_entries",
  "cup_stages",
  "cup_tables",
  "cup_seats",
  "cup_checkpoints",
  "cup_conductor",
  "applied_releases",
  "release_note_translations",
  "user_loadout",
  "player_bid_stats",
  "user_profile",
  "cup_donations",
  "store_spends",
  "boss_tickets",
  "solo_games",
  "pyramid_days",
  "pyramid_runs",
  "wheel_spins",
  "fives_user_stats",
  "visit_counts",
  "site_switches",
  "friendships",
  "user_blocks",
  "invite_codes",
  "referrals",
  "parcels",
  "teams",
  "team_members",
  "team_departures",
  "team_applications",
  "team_requests",
  "team_ledger",
  "team_days",
  "team_messages",
  "crystal_investments",
  "team_crests",
  "crystal_keepers",
  "match_eyes",
  "league_weeks",
  "league_groups",
  "league_entries",
  "league_days",
  "league_runs",
  "league_players",
  "rating_weeks",
  "rating_games",
  "match_verdicts",
  "team_weeks",
  "team_week_members",
  "puzzles",
  "puzzle_days",
  "puzzle_answers",
  "letter_threads",
  "letters",
  "table_meetings",
  "letter_reports"
];

const PG_ONLY_TABLES = ["player_sessions", "room_leases", "server_event_fanout"];

function fullSql(migrations: readonly { up: string }[]): string {
  return migrations.map((migration) => migration.up).join("\n");
}

describe("schema (single DDL source, per-dialect rendering)", () => {
  it("keeps the exact, stable migration ids for BOTH dialects (prod identity)", () => {
    expect(buildMigrations("pg").map((m) => m.id)).toEqual(EXPECTED_IDS);
    expect(buildMigrations("sqlite").map((m) => m.id)).toEqual(EXPECTED_IDS);
  });

  it("renders all tables (shared + PG-only) for the PostgreSQL dialect", () => {
    const sql = fullSql(buildMigrations("pg"));
    for (const table of [...SHARED_TABLES, ...PG_ONLY_TABLES]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    // PG-specifiskie tipi.
    expect(sql).toContain("JSONB");
    expect(sql).toContain("BIGINT");
    expect(sql).toContain("BYTEA");
  });

  it("renders only the shared tables for SQLite, never the PG-only ones", () => {
    const sql = fullSql(buildMigrations("sqlite"));
    for (const table of SHARED_TABLES) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    for (const table of PG_ONLY_TABLES) {
      expect(sql).not.toContain(table);
    }
    // SQLite tipi — NEKAD PG tipi.
    expect(sql).toContain("TEXT");
    expect(sql).toContain("BLOB");
    expect(sql).not.toContain("JSONB");
    expect(sql).not.toContain("BIGINT");
    expect(sql).not.toContain("BYTEA");
  });

  it("keeps the consolidated baseline (0001) carrying the initial tables per dialect", () => {
    const pgBaseline = buildMigrations("pg")[0];
    expect(pgBaseline?.id).toBe("0001_initial_schema");
    for (const table of ["matches", "match_events", "player_stats", "chat_messages", ...PG_ONLY_TABLES]) {
      expect(pgBaseline?.up).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }

    const sqliteBaseline = buildMigrations("sqlite")[0];
    for (const table of ["matches", "match_events", "player_stats", "chat_messages"]) {
      expect(sqliteBaseline?.up).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    for (const table of PG_ONLY_TABLES) {
      expect(sqliteBaseline?.up).not.toContain(table);
    }
  });
});
