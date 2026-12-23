---
description: "Numbered steps, result checks and error recovery keep an agent on track. What a procedure skill needs, with examples."
---

# How to structure a SKILL.md procedure (`INFO_SKILL_STRUCTURE`)

Give procedure skills numbered steps, result checks and error recovery.

| Property | Value |
|---|---|
| Diagnosis | Missing Care Plan |
| Type | `suggestion` |
| Default severity | info (`mcp-config`: warning) |
| Auto-fix | no |
| Data source | configs |

## Why

A skill that walks the agent through a task works like a runbook. Teams that run thousands of skills report the same failures again and again: steps run out of order, a failed command goes unnoticed and the agent reports success, and on an error the agent retries the same command until it times out. Three habits prevent most of it: number the steps, say how to check each result, and list the failures each step can hit with a fix for each.

Separately, a skill that ships its own `.mcp.json` loads every tool definition of that server into every session, used or not. A script in the skill that calls the tools keeps them out of the context.

## What it checks

A skill counts as a **procedure** when its body (code blocks excluded) has at least `minSteps` numbered steps (`1.`, `1)` or `## Step 1`) and at least two of them run a command (inline code) or are `Step N` headings, or when it has at least two shell code blocks. Reference skills, style guides and numbered lists of tips are not procedures and get no structure findings. For procedures, one finding per problem (`data.problem`):

- `unnumbered`: shell blocks, but no numbered steps.
- `no-verification`: no wording that checks a result ("verify", "check", "expect", "exit code", "should print", ...). The check covers the whole skill, not each step.
- `no-recovery`: no heading about errors, failures, troubleshooting or recovery, and no line such as "If the build fails, ...".
- `retry-only`: every such section only says to retry or try again, with no command and no named failure.

For every skill:

- `mcp-config` (warning): a `.mcp.json` in the skill's folder.

A symlinked skill counts once. The 500-line limit some teams use is left to [`WARN_SKILL_BUDGET`](WARN_SKILL_BUDGET.md), which limits body size in tokens.

## Examples

Bad: steps without numbers, checks or recovery.

````markdown
Build the image and push it.

```bash
docker build -t app .
```

```bash
docker push registry/app
```

If anything goes wrong, try again.
````

Good:

````markdown
1. Build the image: `docker build -t app .` It should end with `Successfully tagged app`.
2. Push it: `docker push registry/app`. Check that the digest is printed.

## Errors

| Failure | Fix |
|---|---|
| `denied: requested access` | Run `docker login registry` and repeat step 2. |
| Build fails on `npm ci` | Delete `node_modules` from the build context (`.dockerignore`). |
````

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minSteps` | integer | `3` | Numbered steps from which a skill counts as a procedure. |

```json
{ "rules": { "INFO_SKILL_STRUCTURE": ["on", { "minSteps": 5 }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "INFO_SKILL_STRUCTURE": "off" } }
```

For one skill, in its `SKILL.md`:

```markdown
<!-- ctxmedic-disable INFO_SKILL_STRUCTURE -- a checklist, not a runbook -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
