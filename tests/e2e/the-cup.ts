import { expect, test } from "@playwright/test";
import type { Client } from "pg";

/** Any number: whoever holds the lock with it has the cup. */
const THE_CUP = 20_261_226;

/**
 * The server has one current cup, and the specs of a run share the server. Who plays with the real cup takes it
 * here and has it until `database` is closed; the next one waits. A cup that a test left in the middle of its
 * play is called off as the admin does it (`PostgresCupAdminStore.cancel`), and the server opens the next.
 * Answers with the id of a cup that takes registrations.
 */
export async function takeTheCup(database: Client): Promise<string> {
  const running = test.info();
  running.setTimeout(running.timeout + 300_000);
  await database.query("SELECT pg_advisory_lock($1)", [THE_CUP]);
  await database.query(
    "UPDATE cups SET state = 'cancelled', cancel_reason = 'admin', stage_idx = NULL, halted = NULL, rev = rev + 1 WHERE state IN ('check_in', 'running', 'finished')"
  );
  const open = async (): Promise<string | undefined> =>
    (await database.query<{ id: string }>("SELECT id FROM cups WHERE state = 'registration' ORDER BY starts_at LIMIT 1")).rows[0]?.id;
  await expect.poll(open, { timeout: 90_000 }).toBeDefined();
  return (await open())!;
}
