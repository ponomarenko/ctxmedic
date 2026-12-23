---
description: "Loading a skill again adds a second copy of its whole body to the context. How to find repeated skill loads and avoid them."
---

# Same skill loaded twice in one session (`FIN_REPEATED_SKILL`)

Do not load the same skill twice in one session.

| Property | Value |
|---|---|
| Diagnosis | Relapse |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

When the agent loads a skill, its whole body enters the context and stays there. Loading it again in the same session adds a second copy: it is written to the prompt cache and then carried on every later step, next to the first one. It usually happens when a slash command runs in a loop, or when the agent reads a `SKILL.md` it already read.

## What it checks

ctxmedic reads your local session logs and follows every skill load in a session (ADR-043):

- **Claude Code:** the `Skill` tool (a body that arrives after the call; "already loaded above" is not a load), slash commands followed by a skill body, and `Read` of a `SKILL.md`.
- **Codex:** shell reads of a `SKILL.md` (`cat`, `sed -n`, ...). The skill is the folder's name.

A session that edits a `SKILL.md` is writing that skill: its reads of the file there are not loads. Loads through the `Skill` tool still count.

A load is a **repeat** when the same skill was loaded before in the session and no compaction happened in between. A body the harness puts back after compaction is not a repeat: the user cannot avoid it.

For each repeat the detector counts the body tokens (wasted) and those tokens times the steps they stay in context, until the next compaction or the end of the session (carried), and prices them like [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md): a cache write of the wasted tokens plus cache reads of the carried ones, scaled to a month. One finding sums the period and names the most reloaded skill.

`SKILL.md` reads belong to this rule, so `FIN_REPEATED_READ` no longer reports them.

## Privacy

Only aggregates are kept per skill: its name, load and repeat counts, and token counts. Skill bodies never reach the parse cache in `~/.ctxmedic`.

## Known limits

- A partial read of a `SKILL.md` (`sed -n 1,80p`) counts as a full load.

## Example

```
FIN_REPEATED_SKILL  6 repeated skill load(s) in 2 session(s) put 18,400 tokens of skill instructions into context again
```

How to fix it:
- load a skill once per session; do not re-run its slash command in a loop;
- start the skill with a short summary and move details into reference files, so a reload costs little.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minLoads` | integer, at least 2 | `2` | Report a skill in a session only when it was loaded at least this many times. |

```json
{ "rules": { "FIN_REPEATED_SKILL": ["on", { "minLoads": 3 }] } }
```

## How to disable

```json
{ "rules": { "FIN_REPEATED_SKILL": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
