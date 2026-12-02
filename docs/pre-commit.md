# Run ctxmedic before each commit

Config regressions are cheapest to catch before they are committed. These recipes run a checkup when a commit touches an AI config file. Commits that touch none skip it.

The hook runs `ctxmedic checkup` on the whole project, not only on the changed files. Several rules compare files with each other (duplicates across harnesses, the startup token budget, broken links), so a check of one file alone would miss them. A checkup without session logs takes about a quarter of a second, so no changed-files mode is needed.

## The command

```bash
npx --no-install ctxmedic checkup --no-global --no-finops --fail-on warning
```

- `--no-global` checks the project only. Your home folder's configs are not part of the commit.
- `--no-finops` skips the session logs, which have nothing to do with the commit and are the slow part.
- `--fail-on` sets the threshold: `critical` (🔴 only, the default), `warning` (🔴 and 🟡) or `info` (any finding).
- `npx --no-install` uses the ctxmedic in the project's `node_modules` (`npm i -D ctxmedic`) and never downloads one during a commit. With a global install (`npm i -g ctxmedic`), write `ctxmedic` instead.

### Exit codes

| Code | Meaning | The commit |
|---|---|---|
| `0` | No findings at the `--fail-on` level or above | goes ahead |
| `1` | Findings at that level or above; the cards are printed | is blocked |
| `2` | ctxmedic could not run (for example, an invalid `ctxmedic.config.json`) | is blocked |

To commit anyway once, use `git commit --no-verify`.

## Which files trigger it

The project files of every supported harness, plus ctxmedic's own config:

```
CLAUDE.md  CLAUDE.local.md  AGENTS.md  AGENTS.override.md  .claude/**
.cursorrules  .cursor/rules/**  .cursor/mcp.json  .windsurfrules  .windsurf/rules/**
.clinerules  .clinerules/**  .github/copilot-instructions.md  .github/instructions/**
.mcp.json  .vscode/mcp.json  opencode.json  ctxmedic.config.json
```

The recipes below use this list as a regular expression or a glob.

## husky

`.husky/pre-commit` (husky v9):

```sh
git diff --cached --name-only | grep -qE '^(CLAUDE(\.local)?\.md|AGENTS(\.override)?\.md|\.claude/|\.cursorrules$|\.cursor/(rules/|mcp\.json$)|\.windsurfrules$|\.windsurf/rules/|\.clinerules|\.github/(copilot-instructions\.md$|instructions/)|\.mcp\.json$|\.vscode/mcp\.json$|opencode\.json$|ctxmedic\.config\.json$)' || exit 0
npx --no-install ctxmedic checkup --no-global --no-finops --fail-on warning
```

The first line ends the hook when no AI config file is staged.

## Plain git hook

The same two lines work without a hook manager. Put them in `.git/hooks/pre-commit` after a `#!/bin/sh` line, and make the file executable (`chmod +x .git/hooks/pre-commit`). Git does not commit this folder, so each clone needs its own copy; a hook manager shares the hook through the repository.

## lefthook

`lefthook.yml`:

```yaml
pre-commit:
  commands:
    ctxmedic:
      glob: "{CLAUDE.md,CLAUDE.local.md,AGENTS.md,AGENTS.override.md,.claude/**,.cursorrules,.cursor/rules/**,.cursor/mcp.json,.windsurfrules,.windsurf/rules/**,.clinerules,.clinerules/**,.github/copilot-instructions.md,.github/instructions/**,.mcp.json,.vscode/mcp.json,opencode.json,ctxmedic.config.json}"
      run: npx --no-install ctxmedic checkup --no-global --no-finops --fail-on warning
```

lefthook runs the command only when a staged file matches `glob`.

## pre-commit

`.pre-commit-config.yaml`:

```yaml
repos:
  - repo: local
    hooks:
      - id: ctxmedic
        name: ctxmedic checkup
        entry: npx --no-install ctxmedic checkup --no-global --no-finops --fail-on warning
        language: system
        pass_filenames: false
        files: ^(CLAUDE(\.local)?\.md|AGENTS(\.override)?\.md|\.claude/.*|\.cursorrules|\.cursor/(rules/.*|mcp\.json)|\.windsurfrules|\.windsurf/rules/.*|\.clinerules.*|\.github/(copilot-instructions\.md|instructions/.*)|\.mcp\.json|\.vscode/mcp\.json|opencode\.json|ctxmedic\.config\.json)$
```

`pass_filenames: false` lets ctxmedic check the whole project, for the cross-file rules.

## In CI

The hook can be skipped with `--no-verify`. To make the check binding, also run the [GitHub Action](../README.md#github-action) on pull requests.
