---
description: "Test runners, installs and builds print thousands of lines that stay in context. How to trim command output before the agent reads it."
---

# Long command output fills the context (`FIN_LARGE_OUTPUT`)

Trim long command output before it enters context.

| Property | Value |
|---|---|
| Diagnosis | Logorrhea |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

Test runners, installs, builds and linters print thousands of lines: progress bars, every passing test, the dependency tree. The agent usually needs the failures and the summary at the end. Everything else is written to the prompt cache and read back on every later step until the session compacts.

## What it checks

ctxmedic reads your local session logs (Claude Code's `Bash` tool, Codex's `shell` and `exec_command`) and measures the output of each command. File reads through the shell (`cat`, `sed -n`) are left to [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md) and [`FIN_COMPACTION_REREAD`](FIN_COMPACTION_REREAD.md).

An output of at least `minTokens` tokens (default 5,000) is large. Large outputs are grouped by command family, from the words of the command:

| Family | Recognized by |
|---|---|
| `install` | a package manager and an install verb: `npm ci`, `pnpm add`, `pip install`, `go get`, `bundle install`, … |
| `test` | `test`, `test:*`, `jest`, `vitest`, `pytest`, `mocha`, `rspec`, `phpunit`, `playwright`, `cypress`, … |
| `lint` | `lint`, `eslint`, `ruff`, `mypy`, `clippy`, `vet`, `tsc --noEmit`, `typecheck`, … |
| `build` | `build`, `tsc`, `webpack`, `esbuild`, `make`, `gradle`, `bazel`, … |
| `other` | anything else |

The first match in this order wins, so `make test` is a test run and `go get` an install.

For each large output, the saving is the part above `keepTokens` (default 1,000, about the last 50 lines a trimmed command would keep). The detector prices that part as a cache write, plus cache reads for every step it stays in context, until the next compaction or the end of the session, at the session's model price, scaled to a month. One finding per family, costliest first, with the largest output's command.

## Privacy

Only sizes are kept in the parse cache: per family, the token counts and steps of the 20 largest outputs, and the command of the largest (normalized, secrets redacted, at most 200 characters). Command output never is.

## Known limits

- Families come from words in the command, not from parsing the shell: `grep -rn build docs` counts as a build.
- Harnesses cap what a command returns (Claude Code cuts long `Bash` output). The detector measures what reached the context, which is what costs.
- An output the agent needed in full (a diff to review, a log to search) is counted too. Raise `minTokens` if such commands dominate.

## Example

```
FIN_LARGE_OUTPUT  12 test output(s) of 5,000+ tokens in 4 session(s) put 96,300 tokens into context (largest 9,800 from `pnpm vitest run`)
```

How to fix it depends on the family; the finding's prescription names one:
- **test:** a quiet reporter (`vitest --reporter=dot`, `jest --silent`, `pytest -q`), or `| tail -n 50`;
- **install:** `npm install --silent`, `pnpm install --reporter=silent`, `pip install -q`;
- **build:** a quiet flag, or the log to a file and its tail shown;
- **lint:** errors only, one per line (`eslint --quiet --format compact`);
- **other:** write to a file and read the part you need.

Put the habit in the agent's instructions so it applies to every session.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minTokens` | integer ≥ 1000 | `5000` | Smallest output, in tokens, that is reported. |
| `keepTokens` | integer, below `minTokens` | `1000` | What a trimmed output would keep; the rest is the saving. |

```json
{ "rules": { "FIN_LARGE_OUTPUT": ["on", { "minTokens": 8000 }] } }
```

## How to disable

```json
{ "rules": { "FIN_LARGE_OUTPUT": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
