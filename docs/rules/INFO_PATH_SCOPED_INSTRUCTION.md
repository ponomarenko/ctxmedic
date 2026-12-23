---
description: "A rule about one folder in the root CLAUDE.md loads in every session. How to move it into nested files or glob-scoped rules."
---

# Folder-specific rules in the root CLAUDE.md (`INFO_PATH_SCOPED_INSTRUCTION`)

Move instructions for one folder into that harness's folder-scoped rules.

| Property | Value |
|---|---|
| Diagnosis | Misplaced Dose |
| Type | `suggestion` |
| Default severity | info |
| Auto-fix | no |
| Data source | configs |

## Why

"In `packages/ui`, use Tailwind" in the root `CLAUDE.md` loads in every session, also when the agent works on the API or the docs. There it costs tokens and dilutes the rules that do apply. Most harnesses can scope instructions to a folder: nested instruction files, or rule files with a glob. A line that is about one folder belongs there.

## What it checks

The root-level instruction files of the project (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.github/copilot-instructions.md` and the like) load everywhere. In them, the rule looks for:

- **A scope phrase that opens an instruction:** "In `packages/ui`, …", "When working in apps/web: …", "Files under src/legacy …". The folder must exist and be written as a path, with a slash or in backticks, and at least two words must follow it. A line that only describes the layout ("Tests live in packages/ui/test") is not a scope.
- **A heading that is a folder:** "## `apps/web`" or "## packages/ui (frontend)". The section under it is reported once, on the heading line, with its size.

Rule files that already have a glob (`.cursor/rules`, `.windsurf/rules`, `.github/instructions`) are not checked: they are where such lines belong.

## Suggested targets

Each finding names the scoped location for every harness that loads the file. They come from the harness profiles (`scopedRules` in `packages/harnesses`):

| Harness | Scoped location |
|---|---|
| Claude Code | `<folder>/CLAUDE.md` |
| Cursor | `.cursor/rules/<name>.mdc` with `globs: <folder>/**` and `alwaysApply: false` |
| Windsurf | `.windsurf/rules/<name>.md` with `trigger: glob` and `globs: <folder>/**` |
| Codex CLI | `<folder>/AGENTS.md` |
| GitHub Copilot | `.github/instructions/<name>.instructions.md` with `applyTo: "<folder>/**"` |
| OpenCode, Cline | none known; the card says so |

`<name>` is the folder path in file-safe form (`packages-ui`).

## Examples

Bad (root `CLAUDE.md`):

```markdown
- In `packages/ui`, use Tailwind and never inline styles.

## `apps/web`
- Keep pages server-rendered.
```

Good: `packages/ui/CLAUDE.md` holds the Tailwind line, `apps/web/CLAUDE.md` holds the section, and the root file keeps only what applies everywhere.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minTokens` | integer | `0` | Only report lines or sections that cost at least this many tokens. |
| `ignore` | array of globs | `[]` | Folders never suggested for scoping, e.g. the one source folder everything lives in. |

```json
{ "rules": { "INFO_PATH_SCOPED_INSTRUCTION": ["on", { "minTokens": 50, "ignore": ["src"] }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "INFO_PATH_SCOPED_INSTRUCTION": "off" } }
```

For one line, on the line before it:

```markdown
<!-- ctxmedic-disable-next-line INFO_PATH_SCOPED_INSTRUCTION -- every session touches packages/ui -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
