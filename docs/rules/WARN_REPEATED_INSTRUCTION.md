---
description: "The same instruction in two files that load together is paid for twice, and the copies drift. How to find and remove repeats."
---

# Repeated instructions in CLAUDE.md and AGENTS.md (`WARN_REPEATED_INSTRUCTION`)

Do not repeat an instruction in the files a harness loads together.

| Property | Value |
|---|---|
| Diagnosis | Echolalia |
| Type | `suggestion` |
| Default severity | warning |
| Auto-fix | yes, for repeats inside one project file |
| Data source | configs |

## Why

Instruction files grow by appending. The same rule ends up twice in one file, or in both the root `CLAUDE.md` and a nested one, or in `AGENTS.md` and an always-on rules file. Every copy is paid for on every request. The copies also drift: someone edits one and not the other, and the agent now gets two versions of the same rule.

[`WARN_DUPLICATE_RULES`](WARN_DUPLICATE_RULES.md) compares whole files across harnesses. This rule compares single instructions inside the files that **one** harness loads at session start: instruction files and always-on rule files (the same set as the startup load in the report). Skills are not part of it: only their name and description load at start.

What counts as an instruction:
- a list item, with its continuation lines (indented lines, and unindented lines right after it, as in Markdown);
- a line of plain text;
- a line of a block quote.

Headings, tables, code blocks, HTML comments and YAML frontmatter are skipped. Two instructions are the same when they match after normalizing case, spacing, list and checkbox markers, `**bold**`/`__bold__` markers and trailing punctuation. Instructions shorter than `minChars` after normalizing are not compared, so labels like "Example:" can repeat.

Each repeat is one finding, at its line. A repeat inside one file points at its first occurrence (`CLAUDE.md:40: repeats line 12`); a repeat across files is reported in the later file of this order: global files, then instruction files, then rule files, each by path (`.claude/rules/git.md:3: repeats CLAUDE.md:12`). A finding lists every harness that loads both copies.

## Auto-fix

For repeats inside one project file, `ctxmedic treat` deletes every later copy in that file in one go (with a backup, as every fix). It keeps the first copy, and it keeps any repeat that a `ctxmedic-disable-line` or `ctxmedic-disable-next-line` comment silences. Repeats across files are not fixed automatically: which file should keep the rule is your call. Global files and symlinked files are not fixed either.

## Examples

Bad:

```markdown
## Testing
- Run `pnpm test` before every commit.

## Workflow
- run `pnpm test` before every commit
```

Good:

```markdown
## Testing
- Run `pnpm test` before every commit.

## Workflow
- See Testing.
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minChars` | integer | `20` | Shortest instruction compared, in characters after normalizing. |

```json
{ "rules": { "WARN_REPEATED_INSTRUCTION": ["on", { "minChars": 40 }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "WARN_REPEATED_INSTRUCTION": "off" } }
```

For one repeat, on the line before it:

```markdown
<!-- ctxmedic-disable-next-line WARN_REPEATED_INSTRUCTION -- repeated on purpose for emphasis -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
