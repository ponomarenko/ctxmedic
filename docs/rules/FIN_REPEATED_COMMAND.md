---
description: "Agents re-run tests, builds and git log when nothing changed, and each copy of the output stays in context. How to stop it."
---

# Agent re-runs the same command (`FIN_REPEATED_COMMAND`)

Do not re-run a command when nothing changed since its last run.

| Property | Value |
|---|---|
| Diagnosis | Checking Compulsion |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

Agents re-run the test suite, the build or `git log` to look again at output they already have. Each run puts the whole output into context once more, and it stays there for the rest of the session.

## What it checks

ctxmedic reads your local session logs (Claude Code's `Bash` tool, Codex's `shell` and `exec_command`) and groups the commands of each session. Two commands are the same when they match after normalizing:
- runs of spaces collapsed;
- `2>&1` dropped;
- trailing stages that only trim what is shown removed: `| tail`, `| head`, `| less`, `| more`, `| cat`.

So `pnpm test`, `pnpm test 2>&1 | tail -n 40` and `pnpm  test | head -20` are one command. `rg foo | wc -l` is not trimmed: `wc` changes the output.

**Re-running after a change is fine.** Edit, run tests, edit, run tests is the normal loop and is not reported. A run counts as a repeat only if nothing changed since the previous run of the same command. These count as changes:

- Claude Code's `Edit`, `MultiEdit`, `Write` and `NotebookEdit`, and Codex's `apply_patch`;
- shell commands that change files or the checkout:
  - file operations: `sed -i`, `mv`, `cp`, `rm`, `touch`, `mkdir`, `tee`;
  - redirects to a file;
  - `--write` and `--fix`;
  - git: `checkout`, `switch`, `restore`, `reset`, `commit`, `merge`, `rebase`, `pull`, `stash`, `apply`;
  - package installs and updates: `npm`, `pnpm`, `yarn`, `bun`, `pip`, `poetry`, `uv`, `cargo`, `go`.

A command is reported when it ran at least `minRuns` times in a row (default 3) with no change in between, in some session. The finding gives the longest streak (`count`), the number of repeats, and the output tokens they put into context again. The cost is estimated like [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md): a cache write of the repeated output, plus cache reads on every later step. One finding per command, at most `maxFindings`, costliest first. File reads through the shell (`cat`, `sed -n`) are left to `FIN_REPEATED_READ`.

## Privacy

Only aggregates per command are kept in the parse cache. That means the normalized command (secrets redacted, cut at 200 characters), run, streak and repeat counts, and token counts. Command output never is.

## Known limits

- Output that changes over time while no file changes (polling a CI run, `git log` after a commit made outside the session) can be counted as repeats. Polling a few times stays under the threshold; raise `minRuns` if you poll on purpose.
- Pipes are split on `|` without shell quoting.

## Example

```
FIN_REPEATED_COMMAND  `pnpm test` ran 4 times in a row with nothing changed in between (1 session(s), 3 repeat(s), 2,960 output tokens again)
```

How to fix it:
- keep long output short: `| tail -n 50`;
- write it to a file the agent can read in parts;
- or tell the agent to re-run tests only after a change.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minRuns` | integer ≥ 2 | `3` | Shortest streak of runs with no change in between that is reported. |
| `maxFindings` | integer | `5` | Commands reported, costliest first. |

```json
{ "rules": { "FIN_REPEATED_COMMAND": ["on", { "minRuns": 4 }] } }
```

## How to disable

```json
{ "rules": { "FIN_REPEATED_COMMAND": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
