---
description: "The name and description of every installed skill ride along with every request. How to find the skills nobody uses and remove them."
---

# Unused agent skills cost tokens in every session (`FIN_UNUSED_SKILL`)

Remove skills that are never used.

| Property | Value |
|---|---|
| Diagnosis | Vestigial Organ |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | configs and session logs |

## Why

A harness puts the name and description of every installed skill into the context of every request, so the agent can decide when to load one. A skill nobody loads still pays that price in every session. A few dozen forgotten skills cost thousands of tokens a day.

## What it checks

For every skill ctxmedic scans and every harness that loads it, the detector looks for loads of that skill in the period's session logs (ADR-043): the `Skill` tool, a slash command, or a read of its `SKILL.md`. A skill invoked as `plugin:name` matches a skill named `name`.

- **Project skills** are judged only on sessions that ran in the project (the session's working directory is the project root or inside it).
- **Global skills** are judged on all sessions of the harness.
- A harness with no sessions in the period is skipped: there is no evidence.

One finding per harness lists the idle skills. The estimated saving is the name and description tokens of those skills times the requests of the sessions that could load them, at the cache-read price of the most used model, scaled to a month.

## Known limits

- Only harnesses whose profile lists skill paths have scanned skills, so today the rule covers Claude Code.
- Plugin and marketplace skills outside the scanned folders are not checked.

## Example

```
FIN_UNUSED_SKILL  2 skill(s) were never loaded in 30 days of claude-code sessions: release-notes, legacy-deploy
  Files: .claude/skills/release-notes/SKILL.md, .claude/skills/legacy-deploy/SKILL.md
```

## Options

None besides the level.

## How to disable

```json
{ "rules": { "FIN_UNUSED_SKILL": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
