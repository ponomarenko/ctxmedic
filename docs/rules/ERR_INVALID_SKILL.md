---
description: "An agent finds a skill by its frontmatter and description. How to fix a SKILL.md with a missing name, a duplicate name or no trigger."
---

# Why an agent skill never loads: invalid SKILL.md (`ERR_INVALID_SKILL`)

Skills need valid frontmatter, a unique name and a description with a trigger.

| Property | Value |
|---|---|
| Diagnosis | Skill Amnesia |
| Type | `problem` |
| Default severity | warning; info for a weak trigger |
| Auto-fix | no |
| Data source | configs |

## Why

Harnesses discover skills by their YAML frontmatter and decide when to load them from `description`. A skill without frontmatter, with a bad or duplicate `name`, or with a description that never says when to use it, costs tokens and never helps.

The trigger wording ("Use when …") is checked in English only. A description with non-ASCII letters, such as Ukrainian or Chinese, is checked for length (40 characters; a Chinese, Japanese or Korean character counts as two) but not for wording.

## Examples

Bad:

```markdown
---
name: SQL Helper
description: SQL stuff
---
```

Good:

```markdown
---
name: sql-format
description: Formats SQL. Use when the user asks to format or lint SQL queries.
---
```

## Options

None.

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "ERR_INVALID_SKILL": "off" } }
```

For one file, anywhere in a Markdown file the finding points at:

```markdown
<!-- ctxmedic-disable ERR_INVALID_SKILL -- reason -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
