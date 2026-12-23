---
description: "If Prettier, Biome, ESLint or EditorConfig enforces a style, repeating it in CLAUDE.md wastes tokens. What to delete."
---

# CLAUDE.md rules your linter already enforces (`WARN_TOOLCHAIN_OVERLAP`)

Leave formatting and lint rules to the tools that enforce them.

| Property | Value |
|---|---|
| Diagnosis | Double Prescription |
| Type | `suggestion` |
| Default severity | warning for a contradiction, info for a restatement |
| Auto-fix | no |
| Data source | configs |

## Why

"Use single quotes", "indent with 2 spaces", "no `var`": if Prettier, Biome, ESLint or EditorConfig already enforces it, the instruction costs tokens in every session and adds nothing, because the tool fixes or rejects the code anyway. Worse, the two copies drift. When the instruction says double quotes and Prettier says single, the agent writes one style and the formatter rewrites it, or the linter fails the build, every time.

## What it checks

The rule reads the project's toolchain config from the project root:

| Tool | Files | Settings |
|---|---|---|
| Prettier | `.prettierrc` (JSON or YAML), `.prettierrc.json`, `.prettierrc.json5`, `.prettierrc.yaml`, `.prettierrc.yml`, `.prettierrc.toml`, `"prettier"` in `package.json` | `singleQuote`, `semi`, `tabWidth`/`useTabs`, `printWidth`, `trailingComma`. An unset option counts as Prettier's default, which Prettier enforces too. |
| Biome | `biome.json`, `biome.jsonc` | `javascript.formatter.quoteStyle`, `semicolons`, `trailingCommas`; `formatter.indentStyle`, `indentWidth`, `lineWidth` (with Biome's defaults); `linter.rules.style.noVar`, `useConst` |
| ESLint (legacy config) | `.eslintrc`, `.eslintrc.json`, `.eslintrc.yaml`, `.eslintrc.yml`, `"eslintConfig"` in `package.json` | `quotes`, `semi`, `indent`, `max-len`, `comma-dangle`, `no-var`, `prefer-const`, also under `@stylistic/` |
| EditorConfig | `.editorconfig`, the `[*]` section | `indent_style`, `indent_size`, `max_line_length` |

JavaScript configs (`prettier.config.js`, `eslint.config.js`, `.eslintrc.js`) are skipped: reading them would mean running project code, and ctxmedic never does that. When two tools set the same thing, the comparison uses the first in the order of the table.

Then it reads each instruction in the project's instruction, rule and skill files, word by word, for a stated value:
- quotes: "use single quotes", "never use double quotes";
- semicolons: "no semicolons", "always end statements with semicolons";
- indentation: "indent with 4 spaces", "2-space indentation", "indent with tabs";
- line width: "keep lines under 100 characters";
- trailing commas: "add trailing commas", "no trailing commas";
- `var` and `const`: "don't use var", "use let or const instead of var", "prefer const".

A mention without a value ("semicolons are handled by Prettier") is not a claim. A line that names another language (JSON, YAML, CSS, SQL, Python and others) is skipped: JS formatter settings do not apply there.

Each instruction gives one finding:
- **contradiction** (warning): a stated value differs from the enforced one. The message names the setting and its file: `CLAUDE.md:2: "Use double quotes for strings" contradicts .prettierrc singleQuote: true`.
- **restatement** (info): every stated value matches. The finding carries the tokens the line costs.

## Examples

Bad (with `.prettierrc` `{ "singleQuote": true }`):

```markdown
- Use double quotes for strings.
- Indent with 2 spaces.
```

Good:

```markdown
- Run `pnpm format` before committing; Prettier owns the code style.
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `redundant` | boolean | `true` | Also report instructions that agree with the toolchain. Contradictions are always reported. |

```json
{ "rules": { "WARN_TOOLCHAIN_OVERLAP": ["on", { "redundant": false }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "WARN_TOOLCHAIN_OVERLAP": "off" } }
```

For one line, on the line before it:

```markdown
<!-- ctxmedic-disable-next-line WARN_TOOLCHAIN_OVERLAP -- generated files skip Prettier -->
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
