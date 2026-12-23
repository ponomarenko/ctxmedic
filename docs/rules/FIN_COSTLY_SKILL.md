---
description: "Some skills cost several times more per use than the others. How to find them in your session logs and make them cheaper."
---

# Agent skills that cost too much per use (`FIN_COSTLY_SKILL`)

Rewrite skills that cost far more per use than the others.

| Property | Value |
|---|---|
| Diagnosis | Hyperactive Gland |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

Some skills make the agent do a lot of work through the model: read every tool definition, walk long instructions, call tools one by one and read every result. A skill that runs the same steps as a script, or hands heavy work to a cheaper subagent, costs a fraction. There is no absolute "too expensive", but a skill that costs several times what your other skills cost per use is usually the one worth rewriting first.

## What it checks

ctxmedic reads your local session logs (Claude Code and Codex) and, for every skill load, measures a **cost window** (ADR-043): the cost of the steps from the call through the last step before your next message, or the session end. The window includes everything the agent did in that turn, not only the skill's own work; large teams measure skill cost the same way.

- Windows are pooled per skill over the period. A skill qualifies with at least `minCalls` windows.
- With fewer than `minSkills` qualifying skills, nothing is reported: there is no fair median.
- A skill is reported when its mean window cost is at least `ratio` times the median of the qualifying skills' means.

The estimated saving is the difference between its mean and the median, times its uses, scaled to a month. It is an estimate: the window is noisy, and a rewrite rarely brings a skill all the way down to the median.

A call the harness answers with "already loaded" adds no window: no body was loaded.

## How to fix it

- Check the skill's [`INFO_SKILL_STRUCTURE`](INFO_SKILL_STRUCTURE.md) and [`WARN_SKILL_BUDGET`](WARN_SKILL_BUDGET.md) findings first.
- Move deterministic steps into a script that calls the tools and returns only the result.
- Hand heavy work to a cheaper subagent that returns a short summary.
- Keep `SKILL.md` short and load details from reference files only when a step needs them.

## Example

```
FIN_COSTLY_SKILL  skill "release" costs about 0.62 USD per use, 4.8x the median of your skills (0.13 USD), over 9 uses
  Files: .claude/skills/release/SKILL.md
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `ratio` | number above 1 | `3` | Report a skill whose mean cost per use is at least this many times the median. |
| `minCalls` | integer, at least 2 | `3` | Uses a skill needs in the period to qualify. |
| `minSkills` | integer, at least 2 | `3` | Qualifying skills needed before anything is reported. |

```json
{ "rules": { "FIN_COSTLY_SKILL": ["on", { "ratio": 5, "minCalls": 5 }] } }
```

## How to disable

```json
{ "rules": { "FIN_COSTLY_SKILL": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
