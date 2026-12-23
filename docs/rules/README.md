---
description: "All 31 ctxmedic rules for CLAUDE.md, AGENTS.md, Cursor rules, skills, MCP servers and session token costs, and how to configure them."
---

# Rules for AI coding configs and token costs

Every finding comes from a rule. Each rule has a page with its reasons,
examples, options and how to turn it off, in the spirit of ESLint's rule docs.
In the terminal: `ctxmedic explain <RULE>`.
Rules with `FIN_` read your local session logs; the others read config files.

## Safety

- [API keys leaked in CLAUDE.md, AGENTS.md and MCP configs](CRIT_SECRET_LEAK.md)\
  `CRIT_SECRET_LEAK`: Do not store secrets in plain text in AI configs.
- [Broken CLAUDE.md and AGENTS.md symlinks](ERR_BROKEN_LINK.md)\
  `ERR_BROKEN_LINK`: Symlinked configs must point to an existing target, without loops or absolute paths. Has an auto-fix.
- [Project config cannot turn off security rules](WARN_LOCKED_SETTING.md)\
  `WARN_LOCKED_SETTING`: Project config cannot turn off or hide security rules.

## Size

- [CLAUDE.md is too long: context bloat at startup](WARN_CONTEXT_BLOAT.md)\
  `WARN_CONTEXT_BLOAT`: Limit the tokens a harness loads at session start.
- [Duplicate CLAUDE.md, AGENTS.md and .cursorrules](WARN_DUPLICATE_RULES.md)\
  `WARN_DUPLICATE_RULES`: Do not keep near-identical instruction files for different harnesses. Has an auto-fix.
- [Skills that are too large or overlap](WARN_SKILL_BUDGET.md)\
  `WARN_SKILL_BUDGET`: Keep skill bodies small and skill descriptions short and distinct.
- [Missing .cursorignore or .codeiumignore](FIN_BLOAT_IGNORE.md)\
  `FIN_BLOAT_IGNORE`: Keep build output and lockfiles out of the AI index with an ignore file. Has an auto-fix.

## Content

- [Why an agent skill never loads: invalid SKILL.md](ERR_INVALID_SKILL.md)\
  `ERR_INVALID_SKILL`: Skills need valid frontmatter, a unique name and a description with a trigger.
- [@import, globs and alwaysApply in the wrong tool](INFO_UNSUPPORTED_SYNTAX.md)\
  `INFO_UNSUPPORTED_SYNTAX`: Flag directives a harness does not understand.
- [Unused ctxmedic-disable comments](INFO_UNUSED_DISABLE.md)\
  `INFO_UNUSED_DISABLE`: Remove ctxmedic-disable comments that silence nothing.
- [Stale paths and scripts in CLAUDE.md](WARN_STALE_REFERENCE.md)\
  `WARN_STALE_REFERENCE`: Paths and scripts named in instructions must exist.
- [Repeated instructions in CLAUDE.md and AGENTS.md](WARN_REPEATED_INSTRUCTION.md)\
  `WARN_REPEATED_INSTRUCTION`: Do not repeat an instruction in the files a harness loads together. Has an auto-fix.
- [Vague CLAUDE.md instructions that do nothing](INFO_NO_EFFECT_INSTRUCTION.md)\
  `INFO_NO_EFFECT_INSTRUCTION`: Replace instructions the agent cannot act on with concrete, checkable ones.
- [How to structure a SKILL.md procedure](INFO_SKILL_STRUCTURE.md)\
  `INFO_SKILL_STRUCTURE`: Give procedure skills numbered steps, result checks and error recovery.
- [CLAUDE.md rules your linter already enforces](WARN_TOOLCHAIN_OVERLAP.md)\
  `WARN_TOOLCHAIN_OVERLAP`: Leave formatting and lint rules to the tools that enforce them.
- [Instructions for a stack your project does not use](INFO_OFF_STACK_INSTRUCTION.md)\
  `INFO_OFF_STACK_INSTRUCTION`: Drop instructions about languages and frameworks the project does not use.
- [Folder-specific rules in the root CLAUDE.md](INFO_PATH_SCOPED_INSTRUCTION.md)\
  `INFO_PATH_SCOPED_INSTRUCTION`: Move instructions for one folder into that harness's folder-scoped rules.

## Session spend

- [Unused MCP servers cost tokens on every request](FIN_UNUSED_MCP.md)\
  `FIN_UNUSED_MCP`: Remove MCP servers that are never called.
- [Expensive models on one-shot tasks](FIN_MODEL_OVERKILL.md)\
  `FIN_MODEL_OVERKILL`: Route one-shot tasks to a cheaper model.
- [Long sessions without /compact or /clear](FIN_CONTEXT_SNOWBALL.md)\
  `FIN_CONTEXT_SNOWBALL`: Compact or clear long sessions.
- [Low prompt cache hit ratio](FIN_CACHE_MISS.md)\
  `FIN_CACHE_MISS`: Keep the prompt cache warm.
- [Agent reads the same file again](FIN_REPEATED_READ.md)\
  `FIN_REPEATED_READ`: Do not read the same unchanged file twice in one session.
- [Agent re-runs the same command](FIN_REPEATED_COMMAND.md)\
  `FIN_REPEATED_COMMAND`: Do not re-run a command when nothing changed since its last run.
- [Agent fetches the same URL twice](FIN_REPEATED_FETCH.md)\
  `FIN_REPEATED_FETCH`: Do not fetch the same URL twice in one session.
- [Files read again after compaction](FIN_COMPACTION_REREAD.md)\
  `FIN_COMPACTION_REREAD`: Keep what compaction loses: files read again after it.
- [Long command output fills the context](FIN_LARGE_OUTPUT.md)\
  `FIN_LARGE_OUTPUT`: Trim long command output before it enters context.
- [Whole-file reads that waste tokens](FIN_LARGE_READ.md)\
  `FIN_LARGE_READ`: Read the lines you need, not whole large files.
- [Screenshot token cost in AI coding sessions](FIN_LARGE_IMAGE.md)\
  `FIN_LARGE_IMAGE`: Downscale or crop screenshots before sending them.
- [Same skill loaded twice in one session](FIN_REPEATED_SKILL.md)\
  `FIN_REPEATED_SKILL`: Do not load the same skill twice in one session.
- [Unused agent skills cost tokens in every session](FIN_UNUSED_SKILL.md)\
  `FIN_UNUSED_SKILL`: Remove skills that are never used.
- [Agent skills that cost too much per use](FIN_COSTLY_SKILL.md)\
  `FIN_COSTLY_SKILL`: Rewrite skills that cost far more per use than the others.

## Configuring rules

Put `ctxmedic.config.json` in the project root (the folder you pass to
`ctxmedic checkup`):

```json
{
  "$schema": "./node_modules/ctxmedic/schema.json",
  "rules": {
    "INFO_UNSUPPORTED_SYNTAX": "off",
    "ERR_INVALID_SKILL": "critical",
    "WARN_CONTEXT_BLOAT": ["on", { "tokens": 6000 }]
  },
  "ignores": ["docs/legacy/**", "~/.claude/skills/experimental/**"]
}
```

`$schema` gives editors autocomplete for rule ids, levels and each rule's
options, and flags unknown rule ids. The schema ships in the npm package
(`schema.json`). Without a local install (`npx ctxmedic`), point it at
`https://unpkg.com/ctxmedic/schema.json` instead; then your editor downloads it,
ctxmedic itself still makes no network calls.

### Levels

| Level | Effect |
|---|---|
| `"off"` | The rule does not run and its findings are dropped. |
| `"on"` | The rule runs with the severity it picks itself (the default). |
| `"critical"`, `"warning"`, `"info"` | Every finding of the rule gets this severity. `checkup` exits with code 1 on critical findings, so this is how you make a rule gate CI. |

Security rules are **locked**: a project config cannot set them to `"off"`,
`"warning"` or `"info"`, and `ignores` and disable comments cannot hide their
findings. Such settings are ignored and reported as
[`WARN_LOCKED_SETTING`](WARN_LOCKED_SETTING.md); only the person running
ctxmedic can unlock a rule, per run, with `--unlock` or `CTXMEDIC_UNLOCK`.
Locked today: `CRIT_SECRET_LEAK`.

An entry is a level, or `[level, options]` for rules that take options. Unknown
rule ids, unknown levels and invalid options stop the run with an error that
names the problem; ctxmedic never falls back to defaults silently.

### `ignores`

Globs ([picomatch](https://github.com/micromatch/picomatch) syntax) over the
paths that findings report: project-relative, or starting with `~/` for global
files. A finding is dropped only when every file it reports matches. Findings
without files (most `FIN_` findings) are never ignored this way; turn the rule
off instead.

### Inline disable comments

Inside a Markdown file (instructions, rules, skills):

```markdown
<!-- ctxmedic-disable WARN_CONTEXT_BLOAT, INFO_UNSUPPORTED_SYNTAX -- long on purpose -->
<!-- ctxmedic-disable -->   (every rule)
```

The comment silences matching findings that report this file, wherever the
comment sits in the file. Everything after `--` is a free-text reason.
JSON files cannot carry comments; use `ignores` for them.

For one line, put the comment on that line or on the line before it:

```markdown
See @docs/extra.md <!-- ctxmedic-disable-line INFO_UNSUPPORTED_SYNTAX -->
<!-- ctxmedic-disable-next-line INFO_UNSUPPORTED_SYNTAX -->
See @docs/extra.md
```

Line comments only silence findings that point at a line (the card shows
`file:line`); findings about a whole file need the file-level comment.

A comment that silences nothing is reported as
[`INFO_UNUSED_DISABLE`](INFO_UNUSED_DISABLE.md), with its line, so stale
comments do not pile up.

### Presets

Start from a built-in preset with `extends` (a name or a list, applied in
order); your own `rules` and `ignores` come last and win:

```json
{ "extends": "ctxmedic:strict", "rules": { "WARN_CONTEXT_BLOAT": "critical" } }
```

A rule given only a level keeps the preset's options (here `tokens: 2000`, now
critical); a rule given options replaces them. `ignores` add up.

- `ctxmedic:recommended`: today's defaults, so a project can say it chose them.
- `ctxmedic:strict`: stricter thresholds, and info-only rules raised to warnings.
  Rules that grade their own findings (`CRIT_SECRET_LEAK`, `ERR_BROKEN_LINK`)
  keep their own severities.

| `ctxmedic:strict` changes | Default | Strict |
|---|---|---|
| `WARN_CONTEXT_BLOAT` | `tokens: 3500` | `tokens: 2000` |
| `WARN_DUPLICATE_RULES` | `similarity: 0.75` | `similarity: 0.6` |
| `WARN_REPEATED_INSTRUCTION` | `minChars: 20` | `minChars: 12` |
| `INFO_UNSUPPORTED_SYNTAX` | info | warning |
| `INFO_UNUSED_DISABLE` | info | warning |
| `INFO_NO_EFFECT_INSTRUCTION` | info | warning |
| `INFO_OFF_STACK_INSTRUCTION` | info | warning |
| `INFO_SKILL_STRUCTURE` | info | warning |
| `WARN_SKILL_BUDGET` | `tokens: 5000`, `similarity: 0.35`, `descriptionTokens: 2000` | `tokens: 3000`, `similarity: 0.25`, `descriptionTokens: 1000` |
| `FIN_CONTEXT_SNOWBALL` | `steps: 35` | `steps: 25` |
| `FIN_CACHE_MISS` | `minHitRatio: 0.4` | `minHitRatio: 0.5` |
| `FIN_MODEL_OVERKILL` | `minSessions: 3` | `minSessions: 2` |

`ctxmedic rules` shows the result: every option a preset changed is listed.

### Health Score and history

Turned-off and ignored findings do not count toward the Health Score. The trend
compares only visits made with the same config (ADR-017, ADR-020), so changing
the config starts a new trend instead of showing a fake improvement.
