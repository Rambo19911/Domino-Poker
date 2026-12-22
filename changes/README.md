# Release notes

Whoever makes a change writes its note, in the same commit. `changes/unreleased/` holds the notes
that wait for the next release; the deploy script folds them into `release-notes/<version>.md`,
and the game shows them in **What's new**.

## The rules

Release notes are part of the definition of done, like README.md.

- Every change a player would notice (new feature, bug fix, visible change) adds a file
  `changes/unreleased/<short-name>.md` in the same commit. Format: frontmatter `type:
  feature|fix|change` and `audience: players|internal`, then 1–3 sentences in English,
  written for players: no code terms, file names or internal names.
- Changes players cannot see but an admin should know about use `audience: internal`.
- Tests, refactors without behaviour change and docs need no note.
- Use Conventional Commit prefixes (`feat:`, `fix:`). `deploy.sh` refuses to deploy a
  `feat:` or `fix:` commit without a note.
- Never edit `release-notes/`; `deploy.sh` writes it.
- Database migrations only add (tables, columns with defaults). Removing or renaming waits
  for a later release, so the previous release still runs after a rollback.
- In the task summary, add one line: `Release note: added (<file>)` or `Release note: not needed`.

## A note

```markdown
---
type: feature        # feature | fix | change
audience: players    # players | internal
---
Spectators can now chat at Weekly Cup tables.
```

- `feature` is shown under New, `fix` under Fixes, `change` under Changes.
- The only markup is `**bold**` and bullets that start with `- `. Headings, nested lists, links and
  code are errors; HTML is shown as the text it is.
- Every paragraph and every bullet becomes one line in What's new. A line break inside a paragraph
  or a bullet is only a space.
- Players read the notes in their own language, translated by a machine: short, plain sentences
  survive that best. The names of the games stay as they are.

## The tool

```
node scripts/release-notes.ts check              every note is readable, and none is missing
node scripts/release-notes.ts check --no-notes   the same, when there is nothing to tell on purpose
node scripts/release-notes.ts fold 8.4           writes release-notes/8.4.md and release-notes/internal/8.4.md
```

`check` stops when `changes/unreleased/` is empty although a `feat:` or `fix:` commit since the last
`chore: release` commit changed a file under `apps/` or `packages/` that is no test and no document.
A commit that only touches scripts, deployment, tools or tests, such as a `feat(deploy)`, needs no note.

`fold` lists the notes in the order of their file names and deletes them. It can be run again for
the same version: the release keeps what it has, and nothing is added twice.
