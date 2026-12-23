---
description: "Copied instruction files name languages and frameworks the project does not have. How to find those lines in CLAUDE.md or AGENTS.md."
---

# Instructions for a stack your project does not use (`INFO_OFF_STACK_INSTRUCTION`)

Drop instructions about languages and frameworks the project does not use.

| Property | Value |
|---|---|
| Diagnosis | Transplant Rejection |
| Type | `suggestion` |
| Default severity | info |
| Auto-fix | no |
| Data source | configs and package manifests |

## Why

Instruction files get copied between projects. "Use the Django ORM" in a Node project, or "run pytest" where there is no Python, costs tokens in every session. It can also send the agent after a tool the project does not have.

## How the stack is detected

The rule reads package manifests in the project root and in folders up to three levels below it. In a monorepo, a technology counts when any workspace uses it.

| Ecosystem | Manifests | Packages read from |
|---|---|---|
| Node.js | `package.json` | `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies` |
| Python | `pyproject.toml`, `requirements*.txt`, `Pipfile`, `setup.py` | PEP 621 dependencies and groups, Poetry groups, requirement lines, Pipfile packages |
| Go | `go.mod` | `require` lines |
| Rust | `Cargo.toml` | `[dependencies]` and friends, workspace dependencies |
| Ruby | `Gemfile` | `gem "…"` lines |
| PHP | `composer.json` | `require`, `require-dev` |
| JVM | `pom.xml`, `build.gradle(.kts)` | presence only |

`node_modules`, build output and hidden folders are skipped. Lockfiles are not read: the declared dependencies are what instructions talk about.

## What counts as off-stack

The rule checks each instruction in the project's instruction, rule and skill files (not global ones, which serve many projects) against a table of technologies. It covers ecosystems (Python, Go, Rust, Ruby, PHP, Java/Kotlin, Node.js) and common frameworks and libraries: Django, Flask, FastAPI, SQLAlchemy, React, Vue, Nuxt, Angular, Svelte, Next.js, Express, NestJS, Tailwind CSS, Jest, Vitest, Mocha, Prisma, Rails, RSpec, Laravel, Actix, Axum, Tokio. The full table is `STACK_TECHNOLOGIES` in `packages/core/src/rules/offStackInstruction.ts`.

The rule avoids false alarms in four ways:
- **Names are case-sensitive whole words.** "React" counts, "react to" does not. Ambiguous words ("Go", "Express", "Spring") and English lowercase forms ("rust", "cargo", "jest") are not in the table.
- **One known technology saves the line.** An instruction is reported only when every technology it names is missing, so "Prefer Vitest over Jest" in a Vitest project is fine.
- **No manifest, no findings.** Without any manifest the stack is unknown, not empty.
- **No package list, no verdict.** When an ecosystem's manifest lists no packages (`setup.py`, Gradle), its frameworks are not judged.

## Examples

Bad (in a Node + React project):

```markdown
- Use the Django ORM for every query.
- Run pytest before pushing.
```

Good:

```markdown
- Use Prisma for every query; never build SQL strings.
- Run `pnpm test` before pushing.
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `allow` | array of labels | `[]` | Technologies never reported, by label from the table (case-insensitive), e.g. `["Python"]` for a repo that documents Python usage without depending on it. |

```json
{ "rules": { "INFO_OFF_STACK_INSTRUCTION": ["on", { "allow": ["Python"] }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "INFO_OFF_STACK_INSTRUCTION": "off" } }
```

For one line, on the line before it:

```markdown
<!-- ctxmedic-disable-next-line INFO_OFF_STACK_INSTRUCTION -- the Python SDK lives in another repo -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
