# Releases

A new version is built on the server beside the one that runs, and put on when nobody
plays. The site keeps running during the build; a restart takes seconds, and requests wait
for it. A version that does not come up is taken back by itself.

## Commands

Run them from the repository root, in Git Bash.

| Command | What it does |
|---|---|
| `bash deploy/release/deploy.sh` | Checks, builds the next version on the server, commits and pushes `chore: release <version>`, queues it. |
| `bash deploy/release/deploy.sh --now` | The same as an emergency: players get two minutes instead of the quiet wait. |
| `bash deploy/release/deploy.sh --no-notes` | The same, on purpose without release notes. |
| `bash deploy/release/deploy.sh --rollback` | Queues the release that ran before, as an emergency. Builds nothing and changes nothing in git. |
| `bash deploy/release/setup-remote.sh` | Installs or updates the server's side: units, updater, permissions. Can be run at any time. |
| `bash deploy/release/import-puzzles.sh <file>.stock.jsonl` | Brings new puzzles of the day to the server; no release is needed. Refuses until the version of this folder runs there. The same file twice adds nothing. How the file is made: the heads of `scripts/puzzles.mjs` and `apps/server/src/puzzles/arrangePuzzles.ts`. It never gets into git: the answers are in it. |
| `npm run update:vps` | Proves all of this on a fake VPS in Docker (about three minutes). `npm run update:vps -- full` uses the real game and real builds; `npm run update:vps -- players` updates it under real browsers at tables for coins, pictures in `.cache/vps-shots` (each about ten minutes). |

On the server, as root:

```bash
/opt/domino-poker/updater/updater status                       # what runs, what waits, how the last work ended
/opt/domino-poker/updater/updater enqueue 8.4 [--emergency]    # queue a release that is in releases/
/opt/domino-poker/updater/updater cancel                       # take the waiting release out
/opt/domino-poker/updater/updater rollback                     # queue the release that ran before
journalctl -u domino-updater -f
```

## Where to: `target.env`

The scripts read the server's address from the environment or from
`deploy/release/target.env`, which is not in git. Copy `target.env.example` and fill it in.

## How it works

```
/opt/domino-poker/
  .env                 the server's settings
  releases/8.4/        one whole version: code, packages, build
  current              link to the release that runs
  updater/             the updater, outside every release; belongs to root
  update/              the small files through which the game server and the updater talk
  logs/  data/         outlive the releases
```

1. **`deploy.sh`** checks the server's `.env`, the disk, git and the release notes, and only
   then raises `VERSION` and the cache name in `apps/web/public/sw.js`. What goes to the server is
   exactly what is committed afterwards: the release is put together in a worktree of its own
   (`.git/deploy`, taken away at the end) and packed from that one's index. Uncommitted changes
   stop it at the start. Once the build runs, you can go on working in the folder: nothing of that
   gets into the release or is undone, but a commit made before the build has ended stops the
   deployment.
2. **`build-release.sh`** builds in `releases/<v>.tmp` and renames it when all is done. When
   `package-lock.json` did not change, the packages are hard links to those of the running
   release. A failed build leaves nothing behind but the `.tmp` directory, which the next
   deployment deletes; the local files were never changed and no version is used up.
3. **`updater enqueue`** writes `update/pending.json`. One release waits at a time: a newer
   one takes its place. The version that runs never waits: named again, it empties the queue.
4. **The game server** decides when: nobody plays, or 04:00, or an emergency.
5. **The updater** (`domino-updater.service`, code in `tools/updater`) flips `current`,
   restarts the three services and waits up to 60 seconds until `/health`,
   `/update/status` with the new version, and the web client answer. If they do not, it
   flips back. It may be killed at any moment: `update/switching.json` says how far it was.
   If the game server does not run at all, nobody plays, and a waiting release is put on at the
   third refused connection.

Pages that were open before the switch still ask for the old version's files. The updater
links the files of the release before into the new one, one generation back.

The three newest releases stay on the disk, and always the running one, the one before it
and the waiting one.

After a rollback there is no "release before" any more, so a second rollback does not bring
the bad version back. To go to another release that is still there, use `updater enqueue`.

**Database.** Migrations only add. A rollback changes the code, never the database, so the
older code must work with the newer tables.

## The switch from the flat layout, once

Before: everything lies directly in `/opt/domino-poker`, and `deploy.sh` in the repository
root builds there. The restart in step 3 cancels unfinished games: choose a time when nobody
plays, and not a Saturday before the Weekly Cup is over.

1. Fold the waiting notes for the version the old script is about to make, because it knows
   nothing of them, and commit: `node scripts/release-notes.ts fold <next version>`. Then deploy
   a version that has the update service **with the old `deploy.sh`**. Without
   `UPDATE_DIR` the service sleeps, but `/update/status` answers. `setup.sh` checks this: a
   server without it would never allow a release to be put on.
2. Fill in `deploy/release/target.env`. Compare `systemctl cat domino-poker domino-web
   domino-admin` on the server with `deploy/domino-*.service`: step 3 installs the files from
   the repository, so a setting that only the server's unit has must be added there first.
3. `bash deploy/release/setup-remote.sh`. It gives the flat files a second name in
   `releases/<version>` (hard links: nothing moves, almost no disk space), installs the
   updater, the sudo rule (one command: the restart of the three services), the units and
   `UPDATE_DIR` in `.env`, and restarts the services once. If they do not come up from
   `releases/`, it goes back by itself. If the connection breaks, run it again.
4. In `/etc/caddy/Caddyfile` on the server, take over from `deploy/Caddyfile.example`: the
   `waits_for_restart` snippet and its `import` in every `reverse_proxy`, the `/ws*` block
   and the `/update/*` route. Then, as the user `caddy` so that the log file keeps its owner:
   ```bash
   cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-updates    # before editing
   sudo -u caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   systemctl reload caddy
   ```
   This one reload still cuts open connections; later ones leave them alone for an hour.
5. Check: `updater status` says `running: <version>`, the site opens, and
   `https://<site>/update/status` answers with JSON.
6. From now on deploy with `bash deploy/release/deploy.sh`. The old `deploy.sh` refuses by
   itself when it finds `releases/`.
7. Some days later, when the way back is no longer wanted:
   `bash deploy/release/setup-remote.sh --remove-flat`. It frees the disk space.

### The way back

Until step 7: `bash deploy/release/setup-remote.sh --back`. It puts the old units back,
starts the services from the flat files, and removes `releases/`, `current`, `update/`,
`updater/`, the sudo rule and `UPDATE_DIR`. The version that was flat then runs again,
also if newer ones were put on since. The Caddyfile can stay as it is: the added route does no
harm.

After step 7, only `--rollback` goes back.

## When something is wrong

| What you see | What it means and what to do |
|---|---|
| `deploy.sh`: "there are uncommitted changes" | Commit them, or keep them out of the way. Files git ignores do not count, and are not deployed. |
| `deploy.sh`: "already runs" or "already waits" | The local `VERSION` is behind the server's: pull. |
| `deploy.sh`: "HEAD moved during the build" | Somebody committed in the folder meanwhile. Their commit is untouched and nothing was released: deploy again. |
| `deploy.sh`: "the release cannot be committed here" | Mostly a file of the release itself (`VERSION`, `sw.js`, a waiting note) was changed in the folder during the build. The change is untouched and nothing was released: commit it and deploy again. |
| `deploy.sh`: "another deployment is running from this folder" | Wait until it ends. One that was killed does not count. |
| `deploy.sh`: "is built and committed, but the push failed" | Push by hand, then run the `updater enqueue` command it prints. Do not deploy again: that would build one more version. |
| `updater enqueue` or `rollback`: "already runs" or "is being put on already", "nothing was queued" | The version is in its place or on its way there, for example because the command was given twice. Nothing to do; `updater status` shows it. If its services do not answer, restart them with `systemctl`. |
| `deploy.sh`: "another build is running" | A build whose connection broke may still run on the server. Wait until it ends. |
| `deploy.sh` ends with `failed` | The release did not come up and the one before runs again. `updater status` gives the reason, `journalctl -u domino-poker` the server's own words. |
| The release waits and nothing happens | `updater status` shows the server's phase. `quiet`: somebody plays. `blocked`: a Weekly Cup. `stalled`: the updater did not come in time; look at `systemctl status domino-updater`, then queue the release again. `nothing yet`: the server does not read `update/`; is `UPDATE_DIR` in `.env`, and was the server restarted since? |
| "sudo: a password is required" in the reason | `/etc/sudoers.d/domino-updater` is missing or differs from `tools/updater/src/system.ts`: run `setup-remote.sh`. |
| `.env` was changed | It is read at the start: `systemctl restart domino-poker`. This cancels unfinished games. |
| A stopped game server starts by itself | A release was waiting; see step 5 of "How it works". Run `updater cancel` before maintenance. |

`tools/updater` changes with the repository, but the server's copy does not: after such a
change run `setup-remote.sh`. It does not restart the game.

## nginx

`deploy/nginx.conf.example` has the `/update` route, but nginx cannot wait for a server that
is being restarted: behind nginx players get 502 for those seconds.
