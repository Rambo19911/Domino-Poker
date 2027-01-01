// node scripts/postgres-log.mjs <container or file> [name] - what PostgreSQL said while tests ran on it, without what tests provoke.
//
// A test sees only what it asked for: a transaction that was left open, or an error the server swallowed, leaves it green, and
// PostgreSQL alone tells of it. The whole log is kept in .cache/postgres-log/<name>.txt; what nobody has expected is shown, and
// fails the command. What is shown is looked into: it is a fault, or a test that provokes something new, and that gets a line
// in EXPECTED with its reason.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const KEPT_IN = fileURLToPath(new URL("../.cache/postgres-log", import.meta.url));

/** Tables that a test takes away for a moment, to see what the server does without them. */
const TAKEN_AWAY = "admin_audit_log|coin_ledger|friendships|player_bid_stats|site_switches|team_crests|team_messages|user_blocks";

/** What tests provoke on purpose. `statement`: only with this one. */
const EXPECTED = [
  { says: /violates (?:foreign key|check|unique|not-null) constraint/u, because: "a test writes what the tables do not take" },
  { says: /^FATAL: terminating connection due to administrator command/u, because: "a test cuts a connection, or drops a database that is in use" },
  { says: new RegExp(`relation "(?:${TAKEN_AWAY})" does not exist`, "u"), because: "a test has taken the table away" },
  { says: /^ERROR: division by zero/u, statement: /CREATE TABLE half/u, because: "a migration that breaks halfway" },
  { says: /^WARNING: no usable system locales were found/u, because: "the image has none, and says so as it makes the database" },
  { says: /^FATAL: role "root" does not exist/u, because: "`pg_isready` was asked without a user" },
  { says: /^ERROR: canceling autovacuum task/u, because: "a test makes or drops tables, and PostgreSQL's own clean-up steps aside for it" }
];

/** Docker Desktop puts a time of its own before each line it copies. */
const DESKTOP = /^[\d:. -]+ \| /u;
const ENTRY = /^(?:[\d:. -]+ \| )?(?<at>\d{4}-\d\d-\d\d [\d:.]+) \S+ \[\d+\] (?<level>[A-Z]+): +(?<text>.*)$/u;
/** What is said of the entry above it. */
const BELONGS = ["DETAIL", "HINT", "CONTEXT", "QUERY", "LOCATION", "STATEMENT"];
const TROUBLE = ["WARNING", "ERROR", "FATAL", "PANIC"];
/** Among what is only reported: a client that went away in the middle of a transaction, and one that waited for another. */
const TROUBLE_IN_LOG = /open transaction|deadlock|still waiting for/u;

const isTrouble = (level, said) => TROUBLE.includes(level) || (level === "LOG" && TROUBLE_IN_LOG.test(said));

/** The log in entries, each with its statement. A line without a time goes on with what is above it. */
function entriesOf(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/u)) {
    const { at, level, text: said } = ENTRY.exec(line)?.groups ?? {};
    const last = entries.at(-1);
    if (level === undefined) last?.parts.push(line.replace(DESKTOP, "").trim());
    else if (BELONGS.includes(level)) entries.push({ at, level, parts: [said], of: last?.of ?? last });
    else entries.push({ at, level, parts: [said] });
  }
  return entries.map((entry) => ({ ...entry, entry, said: entry.parts.join(" ").trim() }));
}

/** Every trouble in the text of a log, with the statement it came from. */
function troublesIn(text) {
  const entries = entriesOf(text);
  const statements = new Map(entries.filter(({ level }) => level === "STATEMENT").map(({ of, said }) => [of, said]));
  return entries.filter(({ level, said }) => isTrouble(level, said)).map(({ at, level, said, entry }) => ({ at, says: `${level}: ${said}`, statement: statements.get(entry) ?? "" }));
}

/** What nobody has expected: each kind once, with how often and when first. */
export function unexpectedIn(text) {
  const kinds = new Map();
  for (const trouble of troublesIn(text)) {
    if (EXPECTED.some(({ says, statement }) => says.test(trouble.says) && (statement?.test(trouble.statement) ?? true))) continue;
    const kind = `${trouble.says.replace(/\d+/gu, "N")} ${trouble.statement}`;
    const known = kinds.get(kind);
    if (known === undefined) kinds.set(kind, { ...trouble, times: 1 });
    else known.times += 1;
  }
  return [...kinds.values()];
}

/** Keeps the log and says what in it nobody has expected; empty: nothing. */
export function lookAtLog(source, name = basename(source).replace(/\.\w+$/u, "")) {
  const text = existsSync(source) ? readFileSync(source, "utf8") : logOf(source);
  mkdirSync(KEPT_IN, { recursive: true });
  const kept = join(KEPT_IN, `${name}.txt`);
  writeFileSync(kept, text);
  const unexpected = unexpectedIn(text);
  if (unexpected.length === 0) return "";
  const lines = unexpected.map(({ at, says, statement, times }) => `  ${times} x ${says}\n      first at ${at}${statement === "" ? "" : `: ${statement.slice(0, 300)}`}`);
  return `PostgreSQL said what no test expects (all of it: ${kept}):\n${lines.join("\n")}`;
}

function logOf(container) {
  const { status, stdout, stderr, error } = spawnSync("docker", ["logs", container], { encoding: "utf8", maxBuffer: 1024 ** 3 });
  if (error !== undefined || status !== 0) throw new Error(`No log of ${container}: ${error?.message ?? stderr.trim()}`);
  // The server says everything on the second one; the first has what the image says as it begins.
  return `${stdout}${stderr}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [source, name] = process.argv.slice(2);
  if (source === undefined) throw new Error("Whose log? node scripts/postgres-log.mjs <container or file> [name]");
  const said = lookAtLog(source, name);
  console.log(said === "" ? "PostgreSQL: nothing unexpected in the log." : said);
  process.exitCode = said === "" ? 0 : 1;
}
