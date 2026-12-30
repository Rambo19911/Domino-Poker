/**
 * The log of every action in a room is off unless asked for as the server starts. Imported before anything of the server,
 * this asks for it, in a directory of its own.
 */
process.env.MP_ACTION_LOG = "1";
export const logDirectory = (process.env.MP_ACTION_LOG_DIR = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/eye-secrecy-${process.pid}`);
