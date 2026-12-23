# ctxmedic

**Find out what your AI coding setup costs you, and fix it.** One command, 100% local.

[![npm](https://img.shields.io/npm/v/ctxmedic)](https://www.npmjs.com/package/ctxmedic)
[![CI](https://github.com/ponomarenko/ctxmedic/actions/workflows/ci.yml/badge.svg)](https://github.com/ponomarenko/ctxmedic/actions/workflows/ci.yml)
[![ctxmedic health](https://img.shields.io/badge/ctxmedic%20health-100%2F100-brightgreen)](https://github.com/ponomarenko/ctxmedic)
[![license](https://img.shields.io/badge/license-FSL--1.1--MIT-blue)](https://github.com/ponomarenko/ctxmedic/blob/main/LICENSE)

```bash
npx ctxmedic checkup
```

![ctxmedic checkup finds problems, treat RX-02 merges duplicated instruction files, and the score goes from 36 to 44](https://raw.githubusercontent.com/ponomarenko/ctxmedic/main/docs/assets/checkup.gif)

Your AI coding tool loads your rules, skills and MCP tool schemas into every
request, and long sessions send the whole history again at each step. ctxmedic
reads those files and your local session logs, then gives you:

- **A Health Score** from 0 to 100 for the project's AI setup.
- **Diagnoses, with their cost where your logs show it:** bloated or duplicated `CLAUDE.md`
  files, stale paths, leaked keys, unused MCP servers, sessions that outgrew `/compact`.
- **Prescriptions:** what to change for each one. Some are one command, with a
  backup and an undo.

Works with **Claude Code, Cursor, Windsurf, Codex CLI, OpenCode, GitHub Copilot
and Cline**. Token costs come from Claude Code and Codex CLI logs. No account, no
telemetry, and [nothing is uploaded](#what-ctxmedic-reads-and-writes) unless you
ask for an AI review.

<details>
<summary>Sample output as text</summary>

Output for the demo project that [`scripts/demo.mjs`](scripts/demo.mjs) builds
(trimmed to three of its 16 cards):

```
🩺 ctxmedic 0.29.1 · ~/code/my-app
   5 files · claude-code, codex, cursor, opencode

   Health Score: ███████░░░░░░░░░░░░░ 36/100
   Critical condition. Start with the red cards right now.
   🔴 Resuscitation 0   🟡 Therapy 8   🟢 Preventive 8   ·   Potential savings: $32.39/mo

╭─ 🟡 Therapy · RX-01  Context Snowball [FIN_CONTEXT_SNOWBALL]
│ 12 session(s) ran >35 steps with 100k+ context and no /clear or /compact
│ Vitals     Worst Steps: 120 · Worst Max Context: 361,500
│ Prognosis  Each step re-reads the whole history; quality drops as it grows.
│ Rx         Run /compact at task milestones and /clear between unrelated tasks; enable
│            auto-compact.  (+8 health, $32.17/mo)
╰─

╭─ 🟢 Preventive · RX-09  Toxic MCP Syndrome [FIN_UNUSED_MCP]
│ 1 MCP server(s) in .mcp.json were called 0 times in 30 days across 1,440 requests: postgres
│ Rx         Remove "postgres" from .mcp.json or disable it until needed.  (+2 health, $0.22/mo)
╰─

╭─ 🟢 Preventive · RX-16  Double Prescription [WARN_TOOLCHAIN_OVERLAP]
│ CLAUDE.md:14: "Use 2 spaces for indentation and always add semicolons." restates .prettierrc
│ Rx         Delete line 14 of CLAUDE.md; if the agent needs a hint, say "run the formatter" once
│            instead of listing its settings.  (+2 health)
╰─

FinOps (30d, 12 sessions, 1,440 requests, prices as of 2026-11-03)
  Spend: $65.52  ·  run rate $65.52/mo  ·  cache hit 98%
```

</details>

**What the savings numbers mean.** Each estimate is computed from your own
session logs and the price table in the package, not from a benchmark. On the
author's 290 real sessions (Claude Code and Codex, 32 days), the detectors
produced savings estimates that add up to about 31% of spend, almost all of it
from `FIN_CONTEXT_SNOWBALL`; most other `FIN_*` rules fired rarely or never. That is
one developer's habits, so your numbers will differ: the method and the full
table are in [docs/finops-corpus.md](docs/finops-corpus.md), and
`pnpm corpus` in a clone of this repo measures the same on your own logs.

**Free to use.** ctxmedic is [Fair Source](https://fsl.software/) under
FSL-1.1-MIT: use it for free at work, in CI, on any number of projects and
machines. The one thing it does not allow is selling a competing product or
hosted service built on it. Every release becomes plain MIT two years after it
ships. Details in [License](#license).

## Commands

| Command | What it does |
|---|---|
| `ctxmedic init [harness]` | Writes a starter instruction file that passes every rule (default `claude-code`; `--skill <name>` adds a `SKILL.md` template). Never overwrites; when another harness's file is already there, links to it instead of a second copy. |
| `ctxmedic install <harness>` | Lets an agent run a checkup when you ask it to: a `ctxmedic` skill for Claude Code, a marked block in the instruction file for the others. `all` installs for every harness the project already uses. `ctxmedic uninstall <harness>` removes it. |
| `ctxmedic checkup [path]` | Full examination. `--json` for machines. Exits 1 on 🔴 findings (CI gate), or at the level `--fail-on critical|warning|info` sets, and 2 when it cannot run. `--tokens` shows where each instruction file's tokens go (rules, examples, tables, prose, decoration) and what can be trimmed. `--badge` prints a [README badge](#health-score-badge). |
| `ctxmedic treat RX-01` | Apply one prescription. `--all`, `--dry-run`, `--force`, `-y`. |
| `ctxmedic restore [backup\|latest]` | Undo a fix from `.ctxmedic/backups`. No argument lists backups. `--dry-run`, `--force`. |
| `ctxmedic savings` | FinOps only: spend, run rate, cache hit ratio, savings. |
| `ctxmedic consult [--ai]` | Interactive appointment: your priorities, budget and main tool shape the treatment plan. `--ai` asks local Ollama or your own Anthropic/OpenAI key for a second opinion: instructions that contradict each other (with both lines) and wordy lines with shorter rewrites and the tokens each saves. Suggestions only; no file is changed. |
| `ctxmedic history [path]` | Health Score and monthly cost trends with sparklines, one trend per project and scan options (only comparable visits are compared). `--all` for every project, `--list` for one line per visit, `--ascii` (or `CTXMEDIC_ASCII=1`) for plain characters; colors follow `NO_COLOR`. |
| `ctxmedic rules [path]` | Every rule with its effective level and the options `ctxmedic.config.json` changed. `--json`. |
| `ctxmedic explain <RULE> [path]` | One rule in the terminal: why it matters, an example, and its options with effective values. Accepts the id without its prefix (`context_bloat`) and suggests close ids. `--json`. |
| `ctxmedic capabilities` | What this build can do (network, writes, running code), what turns each on, and the source files that enforce it. `--json`. A test checks the shipped bundle against it. |
| `ctxmedic statusline` | One short line for your agent's status bar: the last Health Score for this project, its change, urgent findings and today's spend. Reads cached results only, answers in about 25 ms. See [Status line](#status-line). |
| `ctxmedic ui` | Local Web UI on `127.0.0.1`: dashboard, diagnoses, FinOps, config graph. |

Common options: `--days 30`, `--no-finops`, `--no-global`, `--unlock <rules>` (see [locked rules](docs/rules/WARN_LOCKED_SETTING.md)).

## Web UI

`ctxmedic ui` opens a local dashboard on `127.0.0.1`: the Health Score and its
trend, every diagnosis with a Preview and Treat button, the token budget per
file, spend per model, and a graph of which tool loads which file.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ponomarenko/ctxmedic/main/docs/assets/ui-dashboard-dark.png">
  <img alt="ctxmedic Web UI dashboard: Health Score, potential savings, run rate, cache hit ratio and the score trend" src="https://raw.githubusercontent.com/ponomarenko/ctxmedic/main/docs/assets/ui-dashboard-light.png" width="800">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ponomarenko/ctxmedic/main/docs/assets/ui-graph-dark.png">
  <img alt="ctxmedic Web UI graph: Claude Code, Codex CLI, OpenCode and Cursor linked to the instruction files, skills and MCP config they load" src="https://raw.githubusercontent.com/ponomarenko/ctxmedic/main/docs/assets/ui-graph-light.png" width="800">
</picture>

## Status line

`ctxmedic statusline` prints one line, for example `🩺 82 ↑12 · 2 urgent · today $4.50`:

- the Health Score of this project's last checkup, and its change since the checkup before;
- the number of urgent (🔴) findings, if there are any;
- today's spend from your session logs.

It scans nothing. It reads `~/.ctxmedic/history.json` and the session-log cache, so the score and the cost of past sessions are as of your last `ctxmedic checkup`. Run a checkup to refresh them.

**Claude Code** runs a command for its status line and pipes the session to it as JSON. ctxmedic uses the session's folder, and swaps the cached cost of the running session for its live cost. Install ctxmedic globally (`npm i -g ctxmedic`): `npx` would add seconds to every refresh. Then add this to `~/.claude/settings.json` or the project's `.claude/settings.json`:

```json
{ "statusLine": { "type": "command", "command": "ctxmedic statusline" } }
```

**Anything else that runs a command** works the same way, using the current folder as the project. For example, tmux: `set -g status-right '#(cd #{pane_current_path} && ctxmedic statusline)'`.

## GitHub Action

Gate pull requests on the health of your AI configs. The action runs
`ctxmedic checkup --no-global --no-finops`, writes the cards to the job summary,
annotates the files, and fails the job on 🔴 findings. To check before each commit
instead, see the [pre-commit hook recipes](docs/pre-commit.md) for husky, lefthook and pre-commit.

```yaml
# .github/workflows/ctxmedic.yml
name: ctxmedic
on: pull_request
jobs:
  checkup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ponomarenko/ctxmedic@v0 # or pin an exact release, e.g. @v0.2.0
        with:
          fail-on: critical # or "warning" to fail on 🟡 too
          # path: .        # project folder
          # version: 0.1.0 # ctxmedic version from npm (default: the one released with this Action ref)
```

Nothing leaves the runner: no telemetry, no network calls besides installing the
package from npm.

## Programmatic API

Call the checkup from a script or another tool instead of parsing CLI output.
The package ships ES modules with type declarations; Node 20+.

```ts
import { checkup, examine, ConfigError } from "ctxmedic";

// The same report as `ctxmedic checkup --json`.
const report = await checkup({ root: ".", global: false, finops: false });
console.log(report.healthScore, report.counts);
for (const d of report.diagnoses) console.log(d.triage, d.code, d.rx.action);

// The config scan alone: vitals and findings, no session logs, nothing written.
const { patient, findings } = await examine({ root: "." });
```

| Function | Returns | Options (all optional) |
|---|---|---|
| `checkup(opts)` | `ClinicalReport` | `root` (default `.`), `global` (true), `finops` (true), `days` (30), `lang`, `plugins` (false), `unlock`, `record` (false) |
| `examine(opts)` | `ExaminationResult`: `{ patient, findings }` | `root`, `global`, `unlock` |

- Results are parsed with the exported Zod schemas (`ClinicalReport`,
  `ExaminationResult`, `Finding`, `PatientVitals`), so you can validate stored
  reports with the same contracts. `schema.json` (the config schema) is exported
  as `ctxmedic/schema.json`.
- Unlike the CLI, `checkup` does not record a visit to the history unless you
  pass `record: true`. Plugins listed in `ctxmedic.config.json` run only with
  `plugins: true`, in your process.
- An invalid `ctxmedic.config.json` throws `ConfigError`; a refused fix throws
  `FixRefusedError`.
- `finops: true` reads your local session logs and updates the parse cache in
  `~/.ctxmedic`, as the CLI does. Set `CTXMEDIC_HOME` to point it elsewhere.

The API follows semver from 1.0. Until then, a minor release may change it; the
[changelog](CHANGELOG.md) says when.

## Health Score badge

```bash
npx ctxmedic checkup --badge
```

prints Markdown for your README, like the badge at the top of this page. It scores
the project's files only, without your home folder or session logs, so everyone who
runs it on the same files gets the same score. The badge is a plain image link with the score
in it: run the command again when the score changes.

## Diagnoses

31 rules in four groups. The [rule index](docs/rules/README.md) lists every rule
with its options; `ctxmedic explain <RULE>` shows one in the terminal.

| Group | What it finds | Rules | Auto-fix |
|---|---|---|---|
| Safety | API keys in configs (always masked in output), broken or circular symlinks, config that tries to switch off security rules | `CRIT_SECRET_LEAK`, `ERR_BROKEN_LINK`, `WARN_LOCKED_SETTING` | relative symlinks |
| Size | Too many tokens loaded at session start, near-identical files per tool, oversized or overlapping skills, missing AI ignore files | `WARN_CONTEXT_BLOAT`, `WARN_DUPLICATE_RULES`, `WARN_SKILL_BUDGET`, `FIN_BLOAT_IGNORE` | hub-and-spoke `.ai/` + symlinks, ignore files |
| Content | Paths and scripts that no longer exist, repeated lines, rules your formatter already enforces, rules for languages you do not use, global rules that belong to one folder, lines the agent cannot act on ("write clean code"), broken skills, syntax a tool ignores | `WARN_STALE_REFERENCE`, `WARN_REPEATED_INSTRUCTION`, `WARN_TOOLCHAIN_OVERLAP`, `INFO_OFF_STACK_INSTRUCTION`, `INFO_PATH_SCOPED_INSTRUCTION`, `INFO_NO_EFFECT_INSTRUCTION`, `ERR_INVALID_SKILL`, `INFO_SKILL_STRUCTURE`, `INFO_UNSUPPORTED_SYNTAX`, `INFO_UNUSED_DISABLE` | removes repeated lines |
| Session spend (`FIN_*`) | Long sessions without `/compact`, a cold prompt cache, frontier models on one-shot tasks, unused MCP servers and skills, repeated reads, commands, fetches and skill loads, large outputs, reads and screenshots, re-reads after compaction | 15 rules, from `FIN_CONTEXT_SNOWBALL` to `FIN_COSTLY_SKILL` | — (the card names the fix) |

Every fix backs up the originals to `.ctxmedic/backups/<timestamp>/` and
refuses to touch files with uncommitted git changes unless you pass `--force`.

Each rule has a [docs page](docs/rules/README.md). To turn rules off, change
their severity or thresholds, or ignore paths, add `ctxmedic.config.json`:

```json
{ "rules": { "INFO_UNSUPPORTED_SYNTAX": "off", "WARN_CONTEXT_BLOAT": ["on", { "tokens": 6000 }] } }
```

Add `"$schema": "./node_modules/ctxmedic/schema.json"` for autocomplete of rule
ids and options in your editor ([details](docs/rules/README.md#configuring-rules)).

To silence a rule for one Markdown file: `<!-- ctxmedic-disable WARN_CONTEXT_BLOAT -- reason -->`.

## What ctxmedic reads and writes

ctxmedic is read-only until you approve a fix. Nothing is uploaded: no
telemetry, no update checks.

`ctxmedic capabilities` lists all of this with the setting that controls each
item and the code that enforces it. In CI, a test parses every module of the
bundle that ships and fails the build if any module other than the AI consult
provider can open a network connection, or if the bundle starts importing an
npm package nobody reviewed.

**Reads**
- Project AI configs: `CLAUDE.md`, `AGENTS.md`, `.cursor/rules`, `.windsurfrules`,
  `.clinerules`, Copilot instructions, skills, `.mcp.json` and similar
  (full list per tool in [`packages/harnesses`](packages/harnesses/src/index.ts)).
- Global configs in your home folder, such as `~/.claude/CLAUDE.md` and
  `~/.claude.json`. Skip them with `--no-global`.
- Local session logs, for the cost report only: `~/.claude/projects`,
  `~/.codex/sessions`, `~/.cursor/projects`. Only token counts and model names are
  kept; prompts are not stored. Skip them with `--no-finops`.

**Writes**
- `~/.ctxmedic/`: visit history (for trends) and a cache of parsed log totals.
- `<project>/.ctxmedic/backups/`: a copy of every file before a fix changes it,
  so `ctxmedic restore` can undo it. Fixes ask first and refuse to touch files
  with uncommitted changes (`--force` overrides) or outside the project folder
  (`--global` allows your home-folder configs).

**Network**
- Only `consult --ai`, which you run yourself. It replaces secrets with
  `[REDACTED]`, then sends your instruction files either to a local Ollama or,
  after you confirm, to Anthropic or OpenAI with your own key.
  `CTXMEDIC_AI_MODEL` picks the model; `CTXMEDIC_AI_TIMEOUT_MS` (default 120000)
  is how long it waits without an answer.
- The UI server (`ctxmedic ui`) listens on `127.0.0.1` only and requires a
  per-run token for writes.

**Plugins**
- `"plugins": ["ctxmedic-plugin-foo"]` in `ctxmedic.config.json` adds rules from
  npm packages in your project's own `node_modules`. ctxmedic never installs or
  downloads them.
- They load only when you pass `--plugins` (or set `CTXMEDIC_PLUGINS=1`) on that
  run; a checked-in config alone never runs plugin code. Without the flag, the
  report names the plugins it skipped.
- A loaded plugin runs with ctxmedic's own rights: it can read files and open
  network connections, and ctxmedic does not sandbox it. Load only plugins you
  trust. The report lists every loaded plugin with its version (ADR-027).

Secrets found in configs are always masked in output. To verify that the npm
package was built from this repo by CI, run `npm audit signatures`.

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ponomarenko/ctxmedic/badge)](https://scorecard.dev/viewer/?uri=github.com/ponomarenko/ctxmedic)

## Development

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm build
node packages/cli/dist/index.js checkup
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [docs/ADR.md](./docs/ADR.md).

## License

[FSL-1.1-MIT](./LICENSE) © 2026 [Vitalii Ponomarenko](https://github.com/ponomarenko).
Free for internal use, education and research; each release becomes MIT two
years after it ships. Commercial and team terms: [LICENSE_COMMERCIAL.md](./LICENSE_COMMERCIAL.md).
"ctxmedic" is a trademark: [TRADEMARKS.md](./TRADEMARKS.md).
