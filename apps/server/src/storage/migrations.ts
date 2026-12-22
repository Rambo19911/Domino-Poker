import type { QueryResult, QueryResultRow } from "pg";

import { buildMigrations, type SchemaMigration } from "./schema.js";

/**
 * PostgreSQL migrāciju runner.
 *
 * **Shēmas avots:** visa DDL nāk no `schema.ts` (`buildMigrations`) — viens DDL
 * avots abiem dialektiem (PG + SQLite). Šis modulis ir tikai PostgreSQL runner:
 * izpilda sakārtoto `MIGRATIONS` sarakstu un izseko piemērotās ar
 * `schema_migrations`. SQLite izmanto to pašu `buildMigrations("sqlite")` ar savu
 * runner (`SqliteStorage`).
 *
 * **Modelis:** forward-only. Rollback notiek caur restore-no-backup (sk. README
 * ops sadaļu); `down()` apzināti nav, jo šim mērogam tas pievienotu sarežģītību
 * bez ieguvuma.
 *
 * **Viss vai nekas:** katra migrācija un tās `schema_migrations` rinda ir VIENA
 * transakcija, tāpēc kļūda vai process, kas nomirst pusceļā, neatstāj ne pusi
 * migrācijas, ne migrāciju bez atzīmes. Visu palaišanu sargā konsultatīva slēdzene
 * (viena uz shēmu): divi procesi, kas startē reizē, migrē viens pēc otra, un otrais
 * redz pirmā atzīmes. Slēdzene pieder savienojumam, tāpēc nomiris process to atlaiž.
 */
export type Migration = SchemaMigration;

/** Viens rezervēts savienojums: transakcija un slēdzene pieder tam, nevis pool. */
export interface MigrationClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[]
  ): Promise<QueryResult<T>>;
  /** Ar kļūdu savienojums tiek aizvērts, nevis atgriezts pool (līdz ar to pazūd arī slēdzene). */
  release(error?: Error): void;
}

/** Minimāla pool saskarne migrāciju palaišanai (apmierina `pg` `Pool`). */
export interface MigratablePool {
  connect(): Promise<MigrationClient>;
}

export interface RunMigrationsOptions {
  /** Pārraksta migrāciju sarakstu (testiem). Noklusējums: `MIGRATIONS`. */
  readonly migrations?: readonly Migration[];
  /** Servera laika avots `applied_at` zīmogam (testiem). Noklusējums: `Date.now`. */
  readonly now?: () => number;
}

/**
 * Sakārtots PostgreSQL migrāciju saraksts, renderēts no kopīgā `schema.ts`.
 * Jaunas migrācijas pievieno `schema.ts` BEIGĀS, nekad nepārkārto (prod identitāte).
 */
export const MIGRATIONS: readonly Migration[] = buildMigrations("pg");

interface MigrationRow extends QueryResultRow {
  readonly id: string;
}

const LOCK_KEY = `hashtextextended('domino-poker:migrations:' || COALESCE(current_schema(), ''), 0)`;

/**
 * Piemēro visas vēl nepiemērotās migrācijas sarakstā. Atgriež piemēroto migrāciju
 * id (tukšs masīvs, ja shēma jau aktuāla). Drošs atkārtotai un vienlaicīgai palaišanai.
 */
export async function runMigrations(
  pool: MigratablePool,
  options: RunMigrationsOptions = {}
): Promise<readonly string[]> {
  const client = await pool.connect();
  let failure: Error | undefined;
  try {
    await client.query(`SELECT pg_advisory_lock(${LOCK_KEY})`);
    const ran = await applyMissing(client, options.migrations ?? MIGRATIONS, options.now ?? Date.now);
    await client.query(`SELECT pg_advisory_unlock(${LOCK_KEY})`);
    return ran;
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
    throw error;
  } finally {
    client.release(failure);
  }
}

async function applyMissing(client: MigrationClient, migrations: readonly Migration[], now: () => number): Promise<readonly string[]> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         TEXT PRIMARY KEY,
      applied_at BIGINT NOT NULL
    )
  `);
  const appliedResult = await client.query<MigrationRow>(`SELECT id FROM schema_migrations`);
  const applied = new Set(appliedResult.rows.map((row) => row.id));
  const missing = migrations.filter((migration) => !applied.has(migration.id));
  for (const migration of missing) {
    // Kļūda pamet transakciju atvērtu: savienojumu aizver `release(error)`, un PostgreSQL to atritina.
    await client.query("BEGIN");
    await client.query(migration.up);
    await client.query(
      `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [migration.id, now()]
    );
    await client.query("COMMIT");
  }
  return missing.map((migration) => migration.id);
}
