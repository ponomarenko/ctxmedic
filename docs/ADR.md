# Architecture Decision Records

Short records of decisions made while building ctxmedic. Newest at the bottom.

## ADR-001 Monorepo and build
pnpm workspaces; TypeScript; `tsup` builds only the published `ctxmedic` CLI
and bundles every internal `@ctxmedic/*` package into it (`noExternal`). The
internal packages are `private`, export `src/index.ts` directly, and have no
build step. Only one npm package ships, so internal APIs can change freely.

## ADR-002 Contracts
Zod schemas are the single source of truth; TS types are `z.infer`. Engine
contracts live in `packages/core/src/schema.ts`; clinical contracts live in
`packages/clinical/src/schema.ts`. The `--json` output and every HTTP response
are validated against them.

## ADR-003 CLI and server stack
`commander` + `@clack/prompts` + `picocolors`. Server: `hono` +
`@hono/node-server`. Live updates use Server-Sent Events, not WebSocket:
data only flows from the server to the UI. `GET /api/events` sends `changed`
after a config edit; the UI then re-fetches the checkup and history without
recording a visit. The server watches, without recursion, the folder of every
scanned file plus the folder that holds skills, and counts an event only when
a scanned file's mtime or size, or the list of skill folders, really changed
(macOS replays recent events when a watch starts). Events within 300 ms are
merged. Watchers run only while a UI is connected. Not watched: session logs
(they change every second during a session) and new config files in folders
that hold none yet; the refresh button picks those up.

## ADR-004 Token counting
`js-tiktoken` with `cl100k_base` for every harness. Anthropic does not publish
an offline tokenizer; cl100k differs by roughly ±15% on English Markdown. The
counts are for thresholds and trends, not for billing. Billing numbers come
from real `usage` fields in session logs.

## ADR-005 Pricing
A static price table (`packages/finops/src/pricing.ts`) with an `asOf` date.
Unknown models fall back to a Sonnet-class price and are flagged as estimated.

## ADR-006 FixEngine safety
Every write first copies the original into
`.ctxmedic/backups/<timestamp>/<relative path>` with a `manifest.json`. A fix
is refused when a target file has uncommitted git changes, unless `--force`.
Outside a git repository the check is skipped (backups still happen).
Fixes never touch files outside the scanned project root, except when the
user passes `--global`.

## ADR-007 Localization
A plain dictionary per language (`en`, `uk`) in `packages/clinical/src/i18n.ts`,
selected by `--lang` or `CTXMEDIC_LANG`. No i18n library.
**Superseded by ADR-015.**

## ADR-008 Privacy
No telemetry, no network calls, except `consult --ai`, which the user asks
for explicitly (Ollama on localhost, or BYOK through `ANTHROPIC_API_KEY` /
`OPENAI_API_KEY` with plain `fetch`). The UI server binds to `127.0.0.1` and
needs a random per-run token for any write request.

## ADR-009 Secret detection
A fixed set of regexes for well-known key formats (Anthropic, OpenAI, GitHub,
AWS, Slack, Google, Stripe) plus generic `*_KEY|TOKEN|SECRET` assignments with
a high-entropy value. A finding is critical only if the file is not ignored
by git (`git check-ignore`). Reported values are always masked.

## ADR-010 Duplicate detection
Jaccard similarity over normalized line sets (lowercased, whitespace
collapsed, lines shorter than 8 chars dropped). Simpler than shingling and
good enough for instruction files that are copied and lightly edited.

## ADR-011 Session log parsing
Logs are read line by line; malformed lines are skipped, never fatal. Parsed
per-file aggregates are cached in `~/.ctxmedic/cache.json`, keyed by path,
`mtime`, and size. Cursor transcripts carry no token usage, so Cursor only
contributes step counts and tool calls (best effort).

## ADR-012 Health Score
`100 − Σ penalty`, clamped to 0–100. Penalty per finding: critical 25,
warning 8, info 2. Each rule's total penalty is capped at 2× its single
penalty so that one noisy rule cannot sink the score. FinOps findings use the
same weights.

## ADR-013 Home directory override
All global paths resolve from `CTXMEDIC_HOME` (default `os.homedir()`), so
tests and CI can run against fixture homes. ctxmedic's own state lives in
`$CTXMEDIC_HOME/.ctxmedic/`.

## ADR-014 Team / Enterprise
Not built in v0.1. The seam is the `Rule` and `Detector` registries plus the
JSON report: a future paid edition can add rule packs and consume reports
without changing the core.

## ADR-015 English is the project language; more languages later
All code, docs, CLI output, reports and the Web UI are English only. This keeps
one source of truth, and English text costs several times fewer tokens than
Cyrillic when agents read the repository.

The seam for more languages stays:
- `Lang` in `packages/clinical/src/schema.ts` lists supported codes (only `en`).
- `packages/clinical/src/i18n.ts` holds one `Messages` catalog per language
  (diagnosis cards, report text, CLI prompts). TypeScript fails the build if a
  catalog misses a key.
- `packages/ui/src/App.tsx` has its own `L` catalog; the language switch only
  shows when there is more than one language.
- `--lang` and `CTXMEDIC_LANG` still exist; unknown codes fall back to English.

To add a language: add its code to `Lang`, a `Messages` catalog, and an `L`
entry in the UI. The Ukrainian catalog from v0.1 is in git history (commit
`9fed11c`) if it is needed again.

## ADR-016 Restore
`ctxmedic restore <id|latest>` undoes one fix from its backup
(`restoreBackup` in `packages/core/src/fix.ts`). The manifest
(`BackupManifest` in `core/src/schema.ts`) records, per path, what the fix
left there: a SHA-256 of the written content or the symlink target. Restore
refuses, before writing anything, when a path no longer matches (the user
edited it after the fix), unless `--force`. Backups from v0.1.0 lack this
record and need `--force`.

Restore only touches paths inside the project root and backup copies inside
the backup folder, so a tampered manifest cannot write elsewhere. Folders a
fix created (for example `.ai/`) are left in place, empty, after restore.

## ADR-017 History compares like with like
Each `Visit` stores its `scan` settings (`global`, `finops`, `days`;
`ScanSettings` in `packages/clinical/src/schema.ts`). "Since the last visit"
and the UI trend use only visits with the same settings (`sameScan` in
`store.ts`), so a `--no-global` run cannot create a fake jump in the trend of
full runs. `days` counts only when session logs were analyzed. `ctxmedic
history` still lists every visit and tags non-default ones with their flags.
History written by v0.1.0 has no settings and loads as default runs, the most
common case, so existing trends continue.

## ADR-018 Measured MCP schema sizes
`FIN_UNUSED_MCP` prices the tool definitions an idle MCP server adds to every
request. The parsers now measure them from the logs, without starting any
server:
- Claude Code: `api-request-shape` lines carry `shape.tools`, the definitions
  sent with each request. Tools named `mcp__<server>__*` are grouped per server.
- Codex: `response_item` lines with `payload.type: "additional_tools"` hold one
  `mcp__<server>` namespace per server.

Each server's definitions are counted with `countTokens` on their JSON; a
session keeps the largest size seen, and the detector takes the largest across
sessions. A server never seen in the logs falls back to `MCP_SCHEMA_TOKENS`
(1,500). The finding's `data.estimated` is `false` only when every idle server
was measured, and the card says which one was used. The parse cache moved to
`v: 3` so old aggregates are re-parsed. Tools that Claude Code defers (loaded
on demand) are not in `shape.tools` and are not priced.

## ADR-019 Pinned supply chain
The GitHub Action no longer installs `ctxmedic@latest` by default. With an
empty `version` input it reads `packages/cli/package.json` from its own
checkout (`$GITHUB_ACTION_PATH`), so `@v0.2.1` or a commit SHA runs exactly the
CLI released with that commit, and `@v0` moves only when the major tag moves.
A hijacked npm release would otherwise reach every user on the next run.
Workflows pin third-party actions to commit SHAs with the version in a comment;
Dependabot updates both. OpenSSF Scorecard runs weekly and publishes a public
score for the README badge.

## ADR-020 Rule configuration, ESLint style
Users tune rules the way ESLint users do, as the first step towards a rule
ecosystem (see the roadmap, "v0.4 Rule ecosystem").
- **Config file.** `ctxmedic.config.json` in the scanned root, validated by
  `CtxmedicConfig` (`packages/core/src/config.ts`). JSON only: a JS config
  would run project code on `checkup`, which a local diagnostic tool should
  not do by default. An invalid config stops the run (`ConfigError`); it never
  falls back to defaults silently.
- **Levels.** `"off" | "on" | Severity`. `"on"` keeps the severity the rule
  picks, because our rules grade findings (bloat is a warning, 3× bloat is
  critical); ESLint's `warn`/`error` would flatten that. A severity forces it.
- **Options.** `[level, options]`. A rule declares `meta.options` as a Zod
  schema with defaults, so options are checked at load time and the rule gets
  typed, complete options. Thresholds move from constants into options.
- **Rule meta.** Every core rule has `meta` (`description`, `type`, `docs`,
  `fixable`, `options`), and every rule id has a page in `docs/rules/`. A test
  fails when a core rule has no page.
- **Suppression.** `ignores` (globs over the paths a finding reports; dropped
  only when every path matches) and `<!-- ctxmedic-disable [IDS] [-- reason] -->`
  in Markdown, which silences matching findings that report that file. Both run
  in `applyConfig`, after the rules, so `examine` and `analyze` filter the same
  way; turned-off rules are not run at all.
- **Score and history.** Dropped findings do not count. `ScanSettings.config`
  holds `configHash` of the levels, options and `ignores` ("" without a config,
  and for older history), so the trend compares only visits with the same
  config (extends ADR-017).

`FIN_*` detectors have `meta` and options too: the contract (`finopsMeta`,
`packages/core/src/rules/finopsMeta.ts`) lives in core so `loadConfig` checks
every rule's options in one place, and the check lives in `finops`, which
depends on core. Detectors turned off do not run.

Disable comments also work per line (`ctxmedic-disable-line`,
`ctxmedic-disable-next-line`) for findings that carry a `line` (1-based, in
their first file), and comments that silence nothing are reported as
`INFO_UNUSED_DISABLE`. That id has meta but no `Rule` object: `applyConfig`
reports it, and only `examine` asks it to, because `FIN_*` log findings never
point at Markdown files.

`extends` applies built-in presets (`ctxmedic:recommended`, `ctxmedic:strict`,
`packages/core/src/presets.ts`) before the file's own settings. A later entry
replaces an earlier one, except that a level alone keeps the earlier options,
as in ESLint; `ignores` add up. `loadConfig` returns the resolved config, so
option checks, `configHash` and `ctxmedic rules` see what actually runs, and a
change to a preset starts a new history trend. Presets from npm packages wait
for plugins.

Known limits: adding or removing an inline disable comment changes the score without
starting a new trend, like any other edit to the files.

## ADR-021 No Anthropic SDK
`consult --ai` calls the Anthropic Messages API with `fetch`, like the OpenAI
and Ollama paths. The SDK was a runtime dependency of every install for one
optional, opt-in call; `optionalDependencies` would not help, because npm
installs them by default. `ANTHROPIC_BASE_URL` still works. The UI typecheck
now lists `node` types explicitly: it imports types from `@ctxmedic/clinical`,
and Node types used to arrive only through the SDK's declarations.

## ADR-022 Release PRs through a GitHub App
release-please opens its release PR with a token from a GitHub App
(`actions/create-github-app-token`), not `GITHUB_TOKEN`. Events made with
`GITHUB_TOKEN` start no workflows, so the required `test (20)` and `test (22)`
checks never ran and every release PR stayed blocked. The App token is
short-lived and scoped to `contents` and `pull-requests` write on this
repository. A personal access token would tie releases to one account and expire.
The App client ID is the `RELEASE_APP_CLIENT_ID` secret; its private key is
the `RELEASE_APP_PRIVATE_KEY` secret.

## ADR-023 consult --ai streams, times out when idle and falls back on the server
The Anthropic call streams (SSE over `fetch`, still no SDK, ADR-021), so a long
review does not hit an HTTP timeout. The timeout is an idle limit, not a total
one: the request fails only when no data arrives for `CTXMEDIC_AI_TIMEOUT_MS`
(default 120 s), so a slow but steady review is never cut off. Ollama and OpenAI
keep single requests with the same limit as a total timeout.
On a refusal the API itself retries: the default model is sent with
`fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), which picks the
fallback model by refusal category. That means one request and no hard-coded
fallback model; a manual retry would send the configuration a second time. The
CLI names the model that answered. A `fallback` block in the stream drops the
declined model's partial text, so the answer is printed only after the stream
ends. With `CTXMEDIC_AI_MODEL` set, no fallback is requested, because the
override model may not accept it.

## ADR-024 FIN_BLOAT_IGNORE is a core rule
The spec lists `FIN_BLOAT_IGNORE` under FinOps (Module B), but it reads no
session logs: it checks whether ignore files (`.cursorignore` and the like)
exclude lockfiles, `dist/` and build output. So it is a core rule
(`packages/core/src/rules/bloatIgnore.ts`) that runs on every `checkup`,
including `--no-finops`, and can fix itself through `applyFix` (it writes the
ignore file). It keeps its `FIN_` id because the cost of indexing those files
is what it reports.


## ADR-025 Graph layout with dagre
The Graph tab lays nodes out with `@dagrejs/dagre` (pure JS, bundled into the
UI only) instead of three fixed columns. The graph is layered by nature
(harness → file → symlink target), which is what dagre does well; `elkjs` lays
out clusters better but is several times larger and usually runs in a web
worker. Files sit in one compound cluster per scope (project, global), drawn as
React Flow parent nodes. Duplicate edges are drawn but left out of the layout,
because they link files of the same rank and would push one of them a rank
further. `/api/graph` now returns the `ConfigGraph` Zod contract
(`packages/core/src/schema.ts`) like every other route (ADR-002). The layout is
a pure function (`layout` in `packages/ui/src/Graph.tsx`) with its own test.

## ADR-026 Rule ids with namespaces
Rules from outside ctxmedic use namespaced ids: `plugin/RULE_NAME` (pattern
`EXTERNAL_RULE_ID` in `packages/core/src/schema.ts`). Built-in ids stay a closed
enum (`BuiltinRuleId`), so the clinical catalogs must still have a card for
every built-in rule; `RuleId` is the union of both.

External rules reach the core as a parameter, `examine(..., { extraRules })`
and `checkup({ extraRules })`, not through a global registry, so tests and the
CLI decide exactly what runs. They run after the built-in rules and go through
the same config (levels, options, `ignores`, disable comments).

- **Card.** A rule may bring `meta.card`; otherwise the card is built from
  `meta.description` and `meta.docs` with templates from the message catalog.
  External cards are not translated.
- **Score.** Unchanged: penalties by severity (ADR-012), capped per rule id.
- **Config.** A namespaced id with only a level is kept even when its rule is
  not loaded (the plugin may be off); options for a rule that is not loaded
  fail, because nothing can check them. The JSON Schema accepts namespaced
  ids by pattern.

Loading rules from npm packages (plugins) is the next step and needs its own
privacy ADR.

## ADR-027 Plugins: opt-in per run, no sandbox
Rules can come from npm packages listed in `ctxmedic.config.json`
(`"plugins": [...]`). `loadPlugins` (`packages/core/src/plugins.ts`) looks for
them only in `<project>/node_modules/<name>`, without Node's lookup in parent
folders, and never installs or downloads anything. The entry point comes from
the package's `exports["."]`, `module` or `main` and must stay inside the
package. Each rule is checked by shape (a plugin brings its own zod) and must
use the plugin's `namespace/` (ADR-026).

**Privacy.** A loaded plugin is code that runs inside ctxmedic with its rights:
it can read any file the user can and open network connections, which the
no-network promise (ADR-008) cannot cover. So:
- **Opt-in per run.** Plugins load only with `--plugins` (or
  `CTXMEDIC_PLUGINS=1` for CI). The config only lists them: a checked-in
  config must never run code on `checkup`, the same reason a JS config was
  rejected (ADR-020). Without the flag the report says which plugins were
  skipped.
- **No sandbox.** Node has no reliable in-process sandbox without native
  dependencies; `vm` is not a security boundary, and a worker or child process
  still has network access. A fake sandbox would promise more than it keeps.
- **Visible.** The report (`plugins` in `checkup --json`, and the header in the
  terminal) lists every loaded plugin with its version and rules, and the
  README says what a plugin can reach.

Options for rules of a plugin that is not loaded are kept unchecked (they do
not run), so a run without `--plugins` does not fail on a config written for
one. Presets from plugins (`extends`) are left for later.

## ADR-028 One Markdown segmenter for content rules
Content rules (v0.5) read what instruction files say, so they must agree on
what is code, a comment, a heading or a list item. `segment()`
(`packages/core/src/instructions.ts`) types every line (`frontmatter`,
`heading`, `bullet`, `continuation`, `text`, `quote`, `table`, `fence`, `code`,
`comment`, `hr`, `blank`), records the heading path above it, and groups list
items with their continuation lines into instruction items.
`WARN_STALE_REFERENCE` and `WARN_REPEATED_INSTRUCTION` use it; the next content
rules (#64-#67) build on it.

- **A small hand-written subset, not a Markdown library.** The rules need line
  numbers and line types, not an AST; a parser such as `remark` adds a
  dependency tree for little gain. Known gaps: setext headings and indented code
  blocks are read as text. Swap in a parser when a rule needs nesting.
- **CommonMark where it matters.** A fence closes only with the same character
  and at least the same length; lazy lines right after a list item continue it.
  For duplicate detection this errs towards merging lines (a missed repeat),
  never towards a false one.

`WARN_REPEATED_INSTRUCTION` (#63) compares items, after `normalizeInstruction`
(case, spacing, bold markers, trailing punctuation), in the files one harness
loads at session start (the startup load, minus skills). Exact matches only:
near-matches are semantic judgment and stay in `consult --ai` (#69). The
auto-fix deletes later repeats inside one project file and keeps lines a
line-level disable comment silences; the rule reads those comments itself, so
`ctxmedic-disable` parsing moved to `directives.ts` to keep rules free of an
import cycle with `config.ts`. Repeats across files are reported, never fixed:
which file should keep the rule is the user's call.

## ADR-029 No-effect instructions: whole-line templates, matched word by word
`INFO_NO_EFFECT_INSTRUCTION` (#66) reports instructions such as "Write clean
code" that give the agent nothing to act on. The hard part is not reporting
concrete lines that use the same words ("Write tests with Vitest").

- **Whole-instruction match.** A template must cover the entire instruction,
  after dropping fillers ("you should", "make sure to", "at all times") and
  ignoring "please"/"always". Any concrete word left over (a tool, a path, a
  number) means no match. This trades recall for precision: "write clean code
  and stuff" is missed, a concrete line is never flagged. Lines over 24 words
  are skipped.
- **Templates, not regexes.** Built-in and user phrases share one small
  syntax (`word`, `(a|b)`, `[a|b]`, `{adj}`), matched over word arrays with a
  memoized matcher. Users extend the list from `ctxmedic.config.json`
  without writing regexes, and no user input reaches a regex engine (the
  ReDoS lesson of #122).
- **Detection data lives in core.** The phrase and adjective lists are
  English detection patterns, not user-facing text, so they sit next to the
  rule (`NO_EFFECT_PHRASES`, `NO_EFFECT_ADJECTIVES`) rather than in the
  clinical message catalogs. Instructions in other languages are not
  matched; per-language phrase lists can be added the same way when needed.
- **No auto-fix.** A replacement needs to know the project; the card gives a
  concrete example instead. Semantic vagueness beyond the list stays with
  `consult --ai` (#69).

## ADR-030 Token budget by section type
The report showed tokens per file; #67 shows where they go inside a file.
`tokenBudget()` (`packages/core/src/budget.ts`) reads the segmenter (ADR-028)
and gives each line a section type: `rules` (list items, and text lines that
read as instructions), `examples` (code blocks, and everything under a heading
that mentions "example"), `tables`, `prose`, `headings`, `decoration` (rules,
banners, and emoji or ornaments inside other lines) and `metadata`
(frontmatter, HTML comments). Blank lines join the block around them.

- **Contract.** `SectionType`, `TokenBlock` and `FileBudget` are Zod schemas;
  the budget lives in `PatientVitals.tokenBudget`, so `checkup --json`, the API
  and the UI get it validated, and the history (which stores visits, not
  vitals) does not grow. One entry per real file: a symlink to a file already
  listed is skipped.
- **Sums are exact.** Token counts are not additive: a line counted alone can
  differ from the same line inside the file. Per-line counts are apportioned
  to the file's own count with the largest-remainder method, so `byType` sums
  to `tokens` and the numbers match the rest of the report.
- **Trimmable** means decoration, and examples over `LONG_EXAMPLE_TOKENS`
  (150) that are worth moving into a skill or a linked file. It is a
  measurement, not a rule: no finding, no Health Score change. A rule on top of
  it (for example "decoration over N tokens") can come later.
- **Heuristic types.** `rules` vs `prose` uses an English keyword check
  (marked as a `shortcut:` in code). The split is a guide for trimming, not a
  billing figure; the file totals stay exact.
- **Views.** `checkup --tokens` prints a stacked bar, shares and trimmable
  blocks per file; the UI has a Tokens tab. Their strings live in the CLI
  catalog (`clinical/src/i18n.ts`) and the UI catalog (`App.tsx`).

## ADR-031 Skill size and overlap: a rule of its own
#68 asks for a per-skill size limit and a check for skills whose descriptions
overlap. Both go into a new rule, `WARN_SKILL_BUDGET`, not into
`ERR_INVALID_SKILL`:

- **Different question, different level.** `ERR_INVALID_SKILL` (type
  `problem`) says whether a skill can be discovered at all; a large or
  overlapping skill works, it just costs more (type `suggestion`). Teams that
  gate CI on broken skills should not have to gate on size too, and the
  thresholds need options the validity check does not have.
- **Size is the body only.** Name and description load at session start and
  are already in the startup load; the body loads when the skill does. The
  default limit is 5,000 tokens (3,000 in `ctxmedic:strict`).
- **Overlap reuses the Jaccard core of `similarity`.** `similarity` (ADR-010)
  compares line sets, which says nothing about one-line descriptions, so
  `wordSimilarity` compares content-word sets: lowercase, without trigger
  boilerplate ("use when the user asks", "skill"), with crude suffix
  stripping. On sample descriptions, duplicates scored about 0.4 and
  topic-neighbours at most 0.22; the default threshold is 0.35 (0.25 strict).
  Only pairs one harness loads are compared. Semantic overlap with different
  words stays with `consult --ai` (#69).

## ADR-032 Toolchain overlap: static config reads, word-level claims
`WARN_TOOLCHAIN_OVERLAP` (#62) compares instructions with what Prettier,
Biome, ESLint and EditorConfig enforce.

- **Never run project code.** Only JSON, JSONC, YAML, TOML and INI configs are
  read (`packages/core/src/toolchain.ts`). JS configs (`eslint.config.js`,
  `prettier.config.js`) are skipped, marked as a `shortcut:`; reading them
  would mean `import()` of project code, against the privacy promise
  (ADR-008) and for the same reason a JS ctxmedic config was rejected
  (ADR-020). A static AST read is the upgrade path. ESLint flat config is
  therefore not read yet.
- **Normalized facts.** Every tool maps to the same seven settings (quotes,
  semicolons, indent, line width, trailing commas, `no-var`, `prefer-const`),
  so tools compare with instructions and with each other. Unset formatter
  options count as the tool's default: Prettier enforces double quotes when
  `singleQuote` is missing. The root config stands for the project; nested
  configs and overrides are ignored. When tools disagree, formatters win
  (Prettier, Biome, then ESLint, then EditorConfig).
- **Claims need a value.** Instructions are read word by word (no regexes over
  user text): "use double quotes" is a claim, "semicolons are handled by
  Prettier" is not. Lines that name another language are skipped, since JS
  formatter settings do not reach JSON, YAML or CSS.
- **Graded findings.** A contradiction is a warning, a restatement is info; the
  `redundant` option turns restatements off. No auto-fix: a line often holds
  more than one instruction.

## ADR-033 Off-stack instructions: declared dependencies, precision first
`INFO_OFF_STACK_INSTRUCTION` (#64) reports instructions about languages or
frameworks the project does not use.

- **Stack = declared dependencies.** `detectStack()` (`packages/core/src/stack.ts`)
  reads manifests (`package.json`, `pyproject.toml`, `requirements*.txt`,
  `Pipfile`, `go.mod`, `Cargo.toml`, `Gemfile`, `composer.json`; JVM build
  files for presence) from the root and up to three levels below it, so a
  monorepo counts a technology any workspace uses. Lockfiles and source file
  extensions are not used: declared dependencies are what instructions talk
  about, and a stray `.py` script does not make a Python project. The walk
  skips `node_modules`, build output and hidden folders and stops after 2,000
  folders (`shortcut:`).
- **A table, not a classifier.** About 30 technologies with case-sensitive
  names and the packages that prove them. Ambiguous names ("Go", "Express",
  "Spring") and English lowercase forms ("rust", "jest") are left out: a
  missed mention is cheap, a false "you don't use this" erodes trust.
- **Three guards against false positives.** A line is reported only when
  every technology it names is absent ("Prefer Vitest over Jest" stays); no
  manifest means an unknown stack and no findings; an ecosystem whose manifest
  lists no packages (`setup.py`) does not get its frameworks judged.
- **Info level, project files only.** Global instruction files serve many
  projects, so they are not compared with this one's stack. `ctxmedic:strict`
  raises the rule to a warning; `allow` exempts technologies by label.
- **Reusable for #65.** Path-specific instructions need the same manifest and
  folder knowledge; `detectStack` is exported for that.

## ADR-034 Path-scoped instructions: scope phrases, folder headings, profile targets
`INFO_PATH_SCOPED_INSTRUCTION` (#65) reports lines in root-level instruction
files that apply to one folder, and suggests where each harness would scope
them.

- **Harness profiles carry the target.** `HarnessProfile.scopedRules` (`file`,
  optional `frontmatter`, with `{dir}` and `{name}` placeholders) says where a
  harness keeps folder-scoped instructions: nested `CLAUDE.md` and `AGENTS.md`
  for Claude Code and Codex, glob rule files for Cursor, Windsurf and Copilot.
  OpenCode and Cline have no entry: we only list mechanisms we can vouch for,
  and the card then says no scoped location is known.
- **Scope = the opening words.** An instruction is scoped when it opens with a
  scope phrase ("In X,", "When working in X:", "Files under X") naming an
  existing folder written as a path (slash or backticks). "Tests live in X"
  describes the layout and is not reported; a bare word ("in docs") never
  matches, so case-insensitive file systems cannot turn "## Docs" into a
  folder. A heading that is a folder scopes its whole section, reported once.
- **Only root instruction files.** They load everywhere. Rule files with globs
  are already scoped; nested instruction files are already where the advice
  points.
- **No auto-fix yet.** Moving a line means creating up to five files with the
  right frontmatter and deciding which harnesses the project still uses. The
  finding carries every target, so a later fix can build on it.

## ADR-035 Locked security rules
A project's `ctxmedic.config.json`, `ignores` and `ctxmedic-disable` comments
are part of the repository, so whoever writes the repository writes them. A
cloned repository or a single pull request could set `CRIT_SECRET_LEAK` to
`"off"` and a leaked key would vanish from the report while CI stayed green
(#83). Before this change that worked, and the rule's own page even showed it.

- **`meta.locked`.** A locked rule keeps running and keeps the severity it
  picks: a project level of `"off"`, `"warning"` or `"info"` is ignored
  (`"on"` and `"critical"` are fine), `ignores` cannot drop its findings, and
  disable comments cannot silence them. Locked: `CRIT_SECRET_LEAK` and
  `WARN_LOCKED_SETTING`. Only built-in rules are locked; `LOCKED_RULES` is
  built from the built-in list, so a plugin cannot lock itself in.
- **Reported, not just ignored.** Each attempt becomes a `WARN_LOCKED_SETTING`
  finding with the file and line of the setting. A repository that tries to
  hide a security finding is itself worth a look, so a silent fallback is not
  enough. The rule is locked, so it cannot hide itself.
- **Only the user unlocks, per run.** `--unlock <ids>` and `CTXMEDIC_UNLOCK`
  (comma-separated), read in `checkup` so the CLI, the UI server and CI
  agree. There is no user-level config file yet; the environment is the
  user-level channel. An unlocked run says so (terminal line, UI banner,
  `unlocked` in the JSON report), gets its own history trend, and an unknown
  or unlocked-by-default id is an error.
- **Masking and write limits have no knob.** Secret masking in output and the
  refusal to write outside the project root are not configurable at all, so
  there is nothing to lock; they stay that way. A new setting that touches
  either must be added as locked.

## ADR-036 consult --ai: structured advice, checked against what was sent
#69 extends `consult --ai` to ask for contradictions (with both line
references) and verbose lines (with shorter rewrites), and to show the tokens
each rewrite saves. Deterministic checks stay in rules (v0.5); this is the
place for judgment.

- **One answer format for every provider.** Ollama, Anthropic and OpenAI all
  get the same request: a short prose review, then one fenced `json` block
  with `contradictions` and `rewrites`. Provider-specific structured output
  (JSON schema modes) would mean three code paths and does not exist for
  every Ollama model; a fenced block works everywhere. The request code
  (plain `fetch`, streaming, server-side fallback, ADR-023) is unchanged.
- **Numbered lines, questions first.** Files are sent with `N| ` line numbers
  so the model can point at lines. The questions and the format come before
  the files, so cutting a long config at the size limit never cuts them, and
  the static findings go along so the model does not repeat them.
- **Trust nothing the model says about the files.** `parseConsultAnswer` checks
  every suggestion against the redacted files that were sent: the file must
  exist, the line must exist, a contradiction needs two different lines, a
  rewrite's `original` must be (part of) the line it names, and the rewrite
  must save tokens (`countTokens`). Everything else is dropped and counted;
  broken JSON gives empty advice, and the prose review is still shown.
  `ConsultAdvice` (clinical schema) is the contract.
- **Suggestions only.** Nothing is written. Turning a rewrite into a fix would
  go through `applyFix` (backup, git-dirty check); left for later, because a
  wrong rewrite of an instruction is worse than none and the user should read
  it first.
- **Consent and redaction unchanged.** The CLI still shows the size of the
  exact text and asks before anything leaves the machine (ADR-008); secrets
  are redacted in the prompt and in the copy the answer is checked against.

## ADR-037 Session-waste detectors: aggregates only, per file
`FIN_REPEATED_READ` (#70) is the first v0.6 detector that looks inside tool
calls rather than at token usage. Session logs hold whole file contents, so
the parse has to see them, but nothing else may keep them.

- **Track in the parser, keep aggregates.** `ReadTracker`
  (`packages/finops/src/reads.ts`) follows reads per file and range while a log
  is parsed. `SessionStats.reads` keeps, per file, only the path (secrets
  redacted), read and repeat counts, and token counts; at most 20 files per
  session. Tool inputs and outputs never reach the parse cache. A test reads
  the cache file on disk to prove it. The cache version went to 4, so old
  aggregates are re-parsed.
- **What counts as a repeat.** Same file and range, no change since: `Edit`,
  `MultiEdit`, `Write`, `NotebookEdit` (Claude Code) and `apply_patch` (Codex)
  count as changes, failed reads count as nothing, and compaction starts over
  (a read after it is #77's case). Changes made through the shell are not
  seen (`shortcut:` in the docs page, a known over-count).
- **Codex reads through the shell.** `shellRead` recognizes `cat`, `nl -ba`,
  `head`/`tail`, `sed -n 'A,Bp'` and one `| sed`/`head`/`tail` stage; chains,
  redirects and substitutions are not plain reads. Whitespace splitting, no
  shell quoting (`shortcut:`).
- **Cost = what the copy costs while it stays.** Each repeat is priced as a
  cache write of its tokens plus cache reads for every later step of the
  session, at the session's model price. One finding sums the period and
  names the five worst files.
- **The pattern for #71-#77.** The next detectors (repeated commands, large
  outputs, images, URLs, skills, re-reads after compaction) follow the same
  shape: a small tracker fed by both parsers, aggregates in `SessionStats`,
  the contract in `finopsMeta`.

## ADR-038 Repeated commands: streaks with nothing changed in between
`FIN_REPEATED_COMMAND` (#71) follows the tracker pattern of ADR-037
(`CommandTracker` in `packages/finops/src/commands.ts`, aggregates in
`SessionStats.commands`, cache version 5).

- **A repeat needs no change in between.** The issue counts runs per session;
  counted that way, the healthy edit-test-edit-test loop would be the top
  finding of every session. A run is a repeat only when nothing changed since
  the previous run of the same command. Changes are edit tools,
  `apply_patch`, and shell commands that change files or the checkout
  (`changesWorkspace`: file operations, `--write`/`--fix`, redirects,
  mutating git commands, package installs). The finding's `count` is the
  longest such streak, and `minRuns` (default 3) applies to it.
- **One command, several spellings.** `normalizeCommand` collapses spaces and
  drops `2>&1` and trailing view-only stages (`| tail`, `| head`, `| less`,
  `| more`, `| cat`). Filters such as `| wc` or `| grep` change the output and
  stay. Pipes are split without shell quoting (`shortcut:`).
- **Reads stay with FIN_REPEATED_READ.** A Codex shell command that reads a
  file goes to the read tracker, everything else to the command tracker, so a
  `cat` repeated twice is not reported twice.
- **One finding per command**, top `maxFindings` (default 5) by cost, which is
  estimated as in ADR-037. Commands are stored normalized, secrets redacted,
  at most 200 characters; output never.
- **Known over-count:** output that changes without a file change (polling
  CI, `git log` after an outside commit) looks like a repeat. The threshold
  and the option cover the common polling case.

## ADR-039 Re-reads after compaction, and copies leave context at compaction
`FIN_COMPACTION_REREAD` (#77) extends `ReadTracker` (ADR-037) rather than adding
a tracker: compactions and reads are already there. Its aggregates go to
`SessionStats.rereads` (path, re-reads, tokens, carried tokens); the parse cache
moves to version 6.

- **What a re-read is.** The first read of a file after a compaction, any
  range, when the file was read before it (also several compactions back) and
  did not change since. A read after an edit or patch is new information, as in
  FIN_REPEATED_READ. Later reads of the same unchanged range are repeats and
  stay with FIN_REPEATED_READ, so one read is never counted by both.
- **The issue's scope, narrowed.** The issue asks to count reads after
  compaction of files read before. Counting every such read would double-count
  the repeats; counting the first one per file and compaction measures exactly
  what the summary lost.
- **A copy leaves context at the next compaction.** Carried tokens (the cache
  reads a copy costs while it stays) now run until the next compaction or the
  session end, for both re-reads and FIN_REPEATED_READ's repeats. Before, a
  repeat was carried to the session end even across a compaction, which
  over-counted long sessions. Each copy records how many compactions came
  before it, so a compaction logged at the same step count as a read is
  ordered correctly.
- **The savings are an upper bound.** Some re-reads are needed even with a good
  summary; the docs page says so. Prescriptions are runtime habits: shorter
  sessions, hand-off notes, and telling `/compact` what to keep.
- **Known limit:** shell changes are not seen (same `shortcut:` as ADR-037).

## ADR-040 Large command output: sizes per family, threshold at check time
`FIN_LARGE_OUTPUT` (#72) adds `OutputTracker` (`packages/finops/src/outputs.ts`),
fed by both parsers next to `CommandTracker`, with aggregates in
`SessionStats.outputs`; the parse cache moves to version 7.

- **Shell commands only.** Claude Code's `Bash` and Codex's `shell` and
  `exec_command`. File reads through the shell go to `ReadTracker`, as in
  ADR-038; large file reads are #76's subject.
- **Families from words.** `outputFamily` splits the normalized command into
  words and checks install (a package manager followed by an install verb),
  test, lint and build in that order, else `other`. No regex runs over the
  whole command, so hostile input stays linear. Word matching misreads
  commands that only mention a family word (`grep build`); `shortcut:` in the
  docs page.
- **Sizes, not totals, in the cache.** The threshold is an option, so the
  parser cannot sum only what is large: it keeps, per family, the token count
  and the steps in context of the 20 largest outputs from 1,000 tokens up,
  plus the command of the largest. The detector applies `minTokens` and
  `keepTokens` when it runs, and changing them needs no re-parse.
- **The saving is the part above `keepTokens`** (default 1,000, about the 50
  lines a `tail` keeps), priced as a cache write plus cache reads while it
  stays in context. One finding per family, with a per-family prescription in
  the message catalog.
- **`ContextWindow`** (`window.ts`) holds the compaction steps and the
  "stays until the next compaction" rule of ADR-039, shared by `ReadTracker`
  and `OutputTracker` so carried costs agree; #76 builds on it.

## ADR-041 Skill descriptions: a total budget per harness
Every skill a harness loads puts its name and description in the context at
session start (the startup load already counts them). Each is small, so no
single skill looks expensive, but the sum grows with every installed skill.
`WARN_SKILL_BUDGET` gets a third check, `kind: "descriptions"`: per harness,
the summed name + description tokens above `descriptionTokens`.

- **Same rule, not a new one.** It answers the same question as the size and
  overlap checks: what valid skills cost. A separate option keeps the
  threshold independent.
- **Same count as the startup load** (`vitals.ts`), so the finding and the
  startup numbers agree. Symlinked skills count once.
- **Default 2,000 tokens** (1,000 in `ctxmedic:strict`): about 20 skills at
  the ~100 tokens per description that large skill marketplaces report. The
  fix is fewer skills or one-sentence triggers, so the finding lists skills
  from the longest description down.

## ADR-042 Skill structure: procedures only, file-level checks
`INFO_SKILL_STRUCTURE` lints the shape of skills that read as procedures, after
the checklist large skill marketplaces use (numbered steps with one objective,
a check of each result, an error-recovery table where "try again" does not
count).

- **Procedures only.** Many skills are references, style guides or rule lists;
  asking them for steps and recovery is noise. A skill is a procedure when it
  has at least `minSteps` numbered steps (default 3) of which two run a
  command (inline code) or are `Step N` headings, or two shell blocks. Counting
  any numbered list flagged 47 of 110 real skills, most of them lists of tips;
  requiring commands brought it to 25, nearly all setup and build runbooks.
- **File-level, not per step.** "Has a result check" and "has recovery" are
  checked for the whole skill: splitting prose into steps reliably needs more
  than Markdown gives. `shortcut:` noted in the rule.
- **Info by default** (warning in `ctxmedic:strict`): the skill works, it is
  just likely to fail silently. The exception is `mcp-config`, a `.mcp.json` in
  the skill folder, reported as a warning: it costs tokens in every session.
- **No line limit.** A 500-line cap would duplicate `WARN_SKILL_BUDGET`, which
  limits the body in tokens.

## ADR-043 Skill usage from session logs: cost windows and a relative threshold
Three detectors answer which skills to rewrite and which to remove, from the
skill loads in session logs: `FIN_COSTLY_SKILL`, `FIN_UNUSED_SKILL` and
`FIN_REPEATED_SKILL` (#75). A `SkillTracker` (`packages/finops/src/skills.ts`)
fed by both parsers keeps aggregates only (ADR-037): name, loads, repeats,
body tokens and one cost per invocation. The parse cache went to version 8.

- **What a load is.** Claude Code: the `Skill` tool when a body follows it
  (an "already loaded above" answer is not a load), a slash command followed
  by a skill body, and a `Read` of a `SKILL.md`. Codex: a shell read of a
  `SKILL.md`. Skill names drop a `plugin:` prefix; a `SKILL.md` names its
  folder.
- **`SKILL.md` reads belong to the skill tracker.** `ReadTracker` skips them,
  so `FIN_REPEATED_READ` no longer reports them; otherwise the same reload
  would be reported twice. A partial read counts as a load (`shortcut:`).
  Once a session edits a `SKILL.md` (`Edit`, `Write`, `apply_patch`), its
  reads of that skill are authoring, not use: they are no loads and open no
  windows, so a skill being written is never "repeated" or "costly". Loads
  through the `Skill` tool still count.
- **Cost window.** The cost of the steps from the call through the step
  before the next user prompt (Claude: a `user` line that is not `isMeta` and
  holds no tool result; Codex: a `turn_context` line), or the session end. It
  includes other work in that turn; large skill marketplaces measure it the
  same way. Only invocations that loaded a body get a window.
- **Relative threshold.** No cost per use is "too much" on its own, so
  `FIN_COSTLY_SKILL` compares a skill's mean window with the median of the
  user's skills that have at least `minCalls` uses, and needs `minSkills`
  such skills (defaults 3, 3, 3). The median includes the skill itself.
- **Compaction.** Claude Code puts invoked skills back after compaction. That
  reload is not a repeat (ADR-039's epochs); the user cannot avoid it.
- **Unused skills are judged where they can be used.** A project skill counts
  only sessions whose working directory (`SessionStats.cwd`, new) is in the
  project; a global skill counts all sessions of the harness. Only the Claude
  Code profile lists skill paths, so the rule covers Claude Code for now.
  `FIN_UNUSED_MCP` still counts sessions of all projects; to be aligned.


## ADR-044 Repeated URL fetches: one copy in context per page
`FIN_REPEATED_FETCH` (#74) follows the tracker pattern of ADR-037
(`FetchTracker` in `packages/finops/src/fetches.ts`, aggregates in
`SessionStats.fetches`, cache version 9).

- **A repeat is a fetch while the earlier copy is still in context.** A page
  does not change with the workspace, so unlike `FIN_REPEATED_COMMAND` no edit
  resets it. A compaction does: the summary dropped the page. A failed fetch
  brought no page, so retrying it is no repeat.
- **One page, several spellings.** `normalizeUrl` lowercases the host, drops
  the default port, the fragment and a trailing `/`, and treats `http` like
  `https` (`WebFetch` upgrades it). The query stays, since it can select
  another page.
- **Query values are never stored.** They can hold tokens that the secret
  patterns miss, so the cache keeps `?…` in their place. URLs that differ only
  in their query are therefore grouped as one URL across sessions.
- **Sources.** Claude Code's `WebFetch` gives the result, so tokens and cost
  are known. Codex logs `web_search_call` with `open_page` but not the page,
  so its repeats are counted at 0 tokens. `curl` and `wget` stay commands
  (`FIN_REPEATED_COMMAND`), so one fetch is not reported twice.
- **One finding for all sessions**, like `FIN_REPEATED_READ`: total repeats
  and cost, with the most repeated URL named. `minRepeats` (default 1).
- **Known over-count:** a second `WebFetch` of one URL with another prompt
  asks a new question. It is still reported, because one fetch that asks
  everything costs less.

## ADR-045 Large file reads: carried cost with the session's cache-write tier
`FIN_LARGE_READ` (#76) extends `ReadTracker` (ADR-037, ADR-039) rather than
adding a tracker: it already sees every file read in both harnesses. Sizes go
to `SessionStats.largeReads`; the parse cache moves to version 10.

- **First reads only.** A repeat of an unchanged range belongs to
  `FIN_REPEATED_READ`, the first read after compaction to
  `FIN_COMPACTION_REREAD`. Only the remaining reads are recorded here, so no
  read is counted by two rules. Large shell output that is not a file read
  stays with `FIN_LARGE_OUTPUT`.
- **Sizes, threshold at check time** (as ADR-040). Per session the parser
  keeps the 20 largest reads of 1,000 tokens or more: path, tokens, and steps
  in context until the next compaction (`ContextWindow`). `minTokens` and
  `keepTokens` apply when the detector runs.
- **The formula.** `carriedCost(tokens, steps, price, share1h)` in
  `pricing.ts`: one cache write plus `steps` cache reads. The issue asked to
  check the write tiers. Anthropic charges 1.25× input for 5-minute writes and
  2× for 1-hour writes. Claude Code logs the 1-hour part
  (`cache_creation.ephemeral_1h_input_tokens`), so the parser sums it in
  `SessionStats.cacheWrite1h`. The write rate is then weighted by the
  session's 1-hour share. OpenAI has no separate write charge (`cacheWrite` =
  input). The other detectors still use the 5-minute rate; moving them to
  `carriedCost` is a follow-up (done in ADR-046).
- **The saving is the part above `keepTokens`** (default 1,000), as in
  `FIN_LARGE_OUTPUT`. It is an upper bound, because some large reads are
  needed.
- **One finding for all sessions**, listing the 5 costliest files.

## ADR-046 All carried-cost detectors price cache writes by the session's 1-hour share
Closes the follow-up in ADR-045. `FIN_REPEATED_READ`, `FIN_REPEATED_COMMAND`,
`FIN_REPEATED_FETCH`, `FIN_COMPACTION_REREAD`, `FIN_LARGE_OUTPUT` and
`FIN_REPEATED_SKILL` now price the cache write like `FIN_LARGE_READ`: the
write rate is weighted by the session's 1-hour share (`share1hOf` in
`pricing.ts`: `cacheWrite1h` over the sum of `models[].cacheWrite`).

- **No parse-cache change.** Most trackers keep only `carriedTokens`
  (token-steps), not each copy's steps. The formula is linear, so
  `cachedCost(tokens, carriedTokens, price, share1h)` is exact with what is
  already stored; `carriedCost(tokens, steps, …)` now delegates to it. The
  cache version stays at 10.
- **Codex and old sessions** have no `cacheWrite1h`, so their share is 0 and
  their numbers do not change.
- `FIN_UNUSED_SKILL` (cache reads only) and `FIN_COSTLY_SKILL` (`costOf`, which
  already splits the tiers) are unchanged.

## ADR-047 Large images: size from the header, tokens by provider formula
`FIN_LARGE_IMAGE` (#73) adds `ImageTracker` (`packages/finops/src/images.ts`),
fed by both parsers, with sizes in `SessionStats.images`. The parse cache moves
to version 11.

- **Dimensions from the image header, not from the log.** Claude Code and
  Codex log images as base64 (`source.data`, `data:image/...;base64,` URLs)
  with no size field. `imageDimensions` reads PNG, GIF, WebP and JPEG headers.
  It decodes at most the first 200,000 base64 characters, enough to reach a
  JPEG's frame marker after EXIF. Nothing else of the image is decoded or kept.
- **Tokens by provider.** Anthropic images are scaled to 1568 px on the long
  edge and about 1.15 megapixels, then cost w × h / 750. OpenAI images use the
  tile formula: 85 + 170 per 512-px tile after the fit to 2048 and 768, and 85
  for `low` detail. Both carry a `shortcut:` for model families that change
  the rules.
- **Where images come from.** In Claude Code: image blocks in prompts and in
  tool results. The `toolUseResult` copy and `api-request-blob` lines repeat
  the same image and are skipped. In Codex: `input_image` in
  `function_call_output` and in user messages.
- **Sizes, threshold at check time** (as ADR-040, ADR-045). The parser keeps
  the 20 costliest images of 400 tokens or more per session. The detector
  applies `minTokens` (default 1,000) and `keepTokens` (default 400) and
  prices the part above `keepTokens` with `carriedCost` and `share1hOf` (ADR-046).
- **Defaults from real logs.** Claude Code already caps screenshots at 1568 px.
  A full-screen one costs about 1,500 tokens, while typical crops cost 200 to
  650. The threshold of 1,000 separates the two.

## ADR-048 Detector accuracy: a local corpus script, shares instead of dollars
#78 asks for evidence behind the `FIN_*` thresholds.

- **Logic in `finops`, runner in `scripts/`.** `corpusReport(sessions)`
  (`packages/finops/src/corpus.ts`) runs each detector on each session alone
  (the hit rate) and on all sessions together (the savings, scaled from the
  corpus span to 30 days). It does this at the defaults and with each numeric
  option at half and double. `pnpm corpus` bundles `scripts/finops-corpus.ts`
  with the `tsup` already in the repo (as CommonJS, because `yaml` uses
  `require`) and loads logs through `loadSessions`, so any `CTXMEDIC_HOME`
  works. No new dependency.
- **Aggregates only.** The report holds counts, rates and dollars. It never
  holds finding messages, which carry paths, commands and URLs. A test checks
  this.
- **Not every rule can be measured from logs.** Rules that need config files
  (`FIN_UNUSED_MCP`, `FIN_UNUSED_SKILL`) are marked n/a. Rules that compare
  sessions (`FIN_MODEL_OVERKILL`, `FIN_COSTLY_SKILL`) report corpus savings
  only, since one session never fires them.
- **Published as shares of spend.** `docs/finops-corpus.md` gives hit rates
  and savings as a share of the corpus's run rate. Absolute dollars describe
  the person more than the rules.
- **No threshold changes from one corpus.** The first run (290 sessions, one
  developer) shows a step at each default, so the defaults stay. Changing one
  needs more corpora.

## ADR-049 `ctxmedic explain`: rule docs ship with the CLI
`ctxmedic explain <RULE>` (#81) prints one rule in the terminal.

- **Two sources, no new copy of the text.** Level, type, auto-fix, what the
  rule reads, and the effective options come from `describeRules`, the same
  data as `ctxmedic rules`. Defaults come from the rule's `meta.options`, and
  an option the config changed is shown with its default next to it. "Why"
  and "Example" are the sections of the rule's `docs/rules/<RULE>.md`. The
  card name comes from the message catalog.
- **Docs pages ship in the npm package.** `copy-assets` copies `docs/rules`
  to `packages/cli/rules`, which is in `files` and gitignored. When the CLI
  runs from source, it reads `docs/rules` in the repo. Putting the "why" text
  in the message catalog instead would duplicate each docs page. When other
  languages come (ADR-015), translated docs pages can sit next to the English
  ones.
- **Forgiving ids.** Case is ignored. An id without its prefix works when it
  is unique (`context_bloat`); if several rules share it, the matches are
  listed. An unknown id gets up to 3 close ids (substring first, then edit
  distance), or a hint to `ctxmedic rules`, and exit code 2.
- **Plugin rules** (`--plugins`) are explained from their `meta`. They have
  no docs page here, so the output shows their docs URL.

## ADR-050 `ctxmedic statusline`: a separate light entry that reads cached state only
`ctxmedic statusline` (#84) prints one line for an agent's status bar. It runs
on every refresh, and the issue sets a 100 ms budget.

- **No scan, cached state only.** The score, its change and the urgent count
  come from the project's last visit in `history.json`. Today's spend is the
  sum of `costUsd` over sessions in the parse cache (`cache.json`) that ended
  after local midnight. Both are as of the last checkup. Re-parsing logs on
  each refresh would blow the budget, because the live session's log grows
  all the time.
- **Claude Code's stdin.** Claude Code pipes the session as JSON. The project
  folder comes from `workspace.project_dir` or `current_dir`. The running
  session's cached cost (keyed by `transcript_path`) is replaced by its live
  `cost.total_cost_usd`, so the current session is counted once and up to
  date. Stdin is read when it is not a terminal (`shortcut:` in the code: a
  harness that leaves the pipe open would block).
- **A separate entry.** The full CLI takes about 100 ms just to start, because
  it loads every package. `dist/index.js` is now a small dispatcher:
  `statusline` dynamically imports its own module (`statusline.ts`, which
  imports only `node:` modules and picocolors), and any other command imports
  `main.ts`. tsup splits the chunks, and the statusline answers in about
  25 ms including Node's start. For the same reason it repeats `stateDir()` in
  one line and reads JSON without zod. Its strings sit in a small catalog of
  their own (`statuslineText.ts`), still one entry per language (ADR-015),
  because the clinical catalog would load every package.
- **The budget is tested.** A CLI test runs the built binary on a fixture
  state folder and requires the best of three warm runs to finish under
  100 ms.

## ADR-051 `ctxmedic capabilities` and a network check on the shipped bundle
"No network" (CLAUDE.md, ADR on privacy) is a promise. #82 makes it
checkable.

- **One list, three uses.** `capabilities` (`packages/core/src/capabilities.ts`,
  contract `Capabilities` in `schema.ts`) lists each thing the build can do
  beyond reading project files: the AI consult, the local UI server, plugins,
  fixes, its own state, running `git` and the browser, reading home configs
  and session logs, and secret masking. Each entry carries what turns it on
  and the repo files that enforce its limits. The CLI prints it, `--json`
  prints the validated object, and the texts sit in the message catalog
  (`cli.capabilities`).
- **The check runs on the bundle, not on the source tree.** The test builds
  the CLI with tsup's metafile into a temporary folder, so it does not race
  the other CLI tests' build. For every bundled module, the TypeScript
  compiler API finds:
  - imports, re-exports, dynamic imports and `require` of `http`, `https`,
    `http2`, `net`, `tls`, `dgram`, `undici` and `ws`;
  - calls of global `fetch`, `WebSocket`, `EventSource` and
    `XMLHttpRequest`.

  A method named `fetch` (`app.fetch`) and the text `fetch(es)` do not count,
  which a regex could not tell apart. Only files named by a `network`
  capability may match: `packages/clinical/src/ai.ts`, the consult provider,
  and `packages/server/src/index.ts`, the UI server.
- **npm dependencies are a reviewed list.** npm packages stay external to the
  bundle, so their code is not parsed. Instead the test pins the set of npm
  packages the bundle imports, and adding one fails it until someone checks
  whether it can reach the network. Only `@hono/node-server` can (it serves
  the UI on 127.0.0.1), and only the server may import it.
- **The claims are kept honest.** Every `enforcedBy` path must exist. A
  mutation check during development (a `fetch` added to
  `finops/src/cache.ts`) failed the test with the file named.
- **Plugins are outside the check.** Their code is loaded at run time from
  `node_modules`, so they stay opt-in (`--plugins`), and the capability says
  that they can reach the network.

## ADR-052 Pre-commit hooks: `--fail-on`, and no changed-files mode
#86 asks for git hook recipes (`docs/pre-commit.md`) that gate commits on
changed AI config files.

- **`checkup --fail-on critical|warning|info`.** Exit 1 used to mean 🔴 only.
  A hook may want to block 🟡 too, so the threshold is an option; the default
  stays `critical`, so CI gates and the GitHub Action keep their behavior.
  Exit 2 still means ctxmedic could not run.
- **The hook checks the whole project, only when a config file is staged.**
  Duplicates, the startup budget and broken links compare files with each
  other, so checking the staged files alone would miss them. A checkup with
  `--no-global --no-finops` takes about a quarter of a second, so a
  changed-files mode would save nothing worth its code. The recipes filter on
  the staged file names (grep, lefthook `glob`, pre-commit `files`) and pass
  no file names to ctxmedic.

## ADR-053 `ctxmedic init`: starter files that pass every rule, shared by symlink
#80 gives new projects a healthy start.

- **Templates hold comments, not rules.** The starter instruction file has
  headings (commands, conventions, before you finish) with HTML comments that
  say what to write. Example rules would be guesses about a stack ctxmedic does
  not know, and the stale-reference and off-stack rules would flag them. The
  `--skill <name>` template is a procedure skill with frontmatter, a "Use when"
  description, numbered steps, a verify step and a failure section, so the
  skill rules pass too. Both live in the message catalog (`cli.init`).
- **One file per project, linked for the other harnesses.** The file is the
  harness profile's first project instruction path. When another harness's
  file already exists, `init` writes a relative symlink to it, the same
  hub-and-spoke fix WARN_DUPLICATE_RULES prescribes, so a project inited for
  several harnesses still scores 100.
- **Writes go through `applyFix`,** so `init` gets the root check, a backup
  and `ctxmedic restore`. It never overwrites: an existing file is reported
  and left alone. The test inits every harness into an empty git repo and
  expects a score of 100 with no findings.

## ADR-054 `ctxmedic install`: a skill or a marked block, and a `remove` fix op
#79 lets an agent run a checkup when the user asks for one.

- **A skill where the harness has skills, a block elsewhere.** For Claude Code,
  `install` writes `.claude/skills/ctxmedic/SKILL.md`: a procedure skill
  (checkup, report, explain, treat with a dry run first, verify, failures) whose
  description triggers on requests to check or clean up the AI setup. Harnesses
  without skills get a short block between `<!-- ctxmedic:start -->` and
  `<!-- ctxmedic:end -->` at the end of their main instruction file. Both texts
  live in the message catalog (`cli.install`) and pass every rule: the test
  checks a score of 100 after install.
- **Idempotent, and shared files stay shared.** Re-install replaces the block in
  place and writes nothing when it is unchanged. Writes go to the real file
  behind a symlink, and harnesses that share a file (AGENTS.md for Codex and
  OpenCode, or a symlinked copy) get one block.
- **`install all` covers the harnesses in use,** those with a project
  instruction file. Writing a new file for every supported tool created files
  nobody reads, and identical ones at that (WARN_DUPLICATE_RULES). `uninstall
  all` looks everywhere.
- **Through `applyFix`, with a new `remove` op.** Uninstall deletes the skill,
  and a file that held only the block, so `FixOp` gained `remove` and
  `FixAfter` gained `absent`. `applyFix` also removes the emptied folder, and
  `restore` brings both back and refuses when the file reappeared since. The
  git-dirty check applies as for every fix: an uncommitted install needs a
  commit, `--force` or `ctxmedic restore latest` to undo.

## ADR-055 Programmatic API: one entry in the published package, types inlined
#87 exports `checkup` and `examine` from `ctxmedic` itself
(`packages/cli/src/api.ts`), next to the binary, rather than from a second
package.

- **One package.** Internal packages stay bundled (ADR-001); a separate
  `@ctxmedic/api` would ship the same bundle twice and drift in version. The
  `exports` map has `.` (the API), `./schema.json` and `./package.json`; the
  binary stays `bin`. `exports` closes deep imports into `dist/`, which were
  never a contract.
- **Thin wrappers with library defaults.** `checkup` is the CLI's checkup with
  the same report (`checkup --json`), parsed with `ClinicalReport` before it is
  returned. Two defaults differ from the CLI because a library must not surprise
  its caller: `record` is false (no history write) and `plugins` is false (no
  third-party code in the caller's process). `days` is checked (positive
  integer, else `RangeError`); config errors throw `ConfigError`.
- **`examine` returns a contract, not internals.** The core `Examination` holds
  scanned files with their full text; the API returns `ExaminationResult`
  (`patient`, `findings`), a new Zod schema in core. File contents stay out of
  the result like they stay out of reports.
- **Declarations are bundled.** tsup builds `dist/api.d.ts` from
  `tsconfig.dts.json`, which maps `@ctxmedic/*` to their sources relative to
  `packages/cli` (tsup sets `baseUrl` to the package folder, so the root
  mappings resolve wrong). The declarations import only `zod`, a dependency of
  the package. TypeScript 6 deprecates the `baseUrl` that tsup sets;
  `ignoreDeprecations` silences it until tsup stops setting it (`shortcut:`).
- **Tested as a consumer sees it.** The test builds into
  `node_modules/.api-test/node_modules/ctxmedic`, imports `ctxmedic` by name from
  a child Node process, validates results against the schemas, and type-checks
  a consumer file (including the README example) with `NodeNext` resolution
  against the shipped `api.d.ts`. The consumer folder has its own
  `package.json`: inside `packages/cli` without one, `"ctxmedic"` resolves to
  the package itself (a self-reference) and the installed copy goes untested;
  the test asserts both Node's and TypeScript's resolution. Tests that only run
  the bundle build it with `CTXMEDIC_NO_DTS=1`, since three parallel
  declaration builds slowed the CLI tests past their timeouts on CI.
- **Stability:** semver applies from 1.0; until then a minor release may change
  the API and the changelog says so.

## ADR-056 `ctxmedic history`: one trend per project and scan options
#85 turns `ctxmedic history` from a list of visits into trends in the
terminal; `--list` keeps the old one line per visit.

- **One trend per project and scan options.** Visits are grouped by root and by
  the `ScanSettings` that change a score (ADR-017; `days` only with session
  logs), newest group first. A `--no-finops` run is its own trend, never a jump
  in the main one.
- **Three lines per trend.** Score: a sparkline of the last 30 visits on a fixed
  0-100 scale, so a flat 95 reads high, colored by the latest score, with first
  → last and the change. Cost: the monthly run rate on the series' own range,
  where only the shape matters, with first → last; "no session logs analyzed"
  when no visit has one. Latest: severity counts, possible savings, visit count
  and date range. Sparklines are as wide as the longest trend needs.
- **Plain-text fallback.** Block characters and emoji give way to
  `_.-:=+*#`, `->` and words (`critical 0  warning 1  info 2`) with `--ascii`,
  `CTXMEDIC_ASCII=1`, a C or POSIX locale, the Linux console, or a Windows
  console that is not Windows Terminal or an editor's terminal
  (`supportsUnicode`). Color comes from picocolors (`NO_COLOR`, no TTY) through
  `createColors`, so tests pass both modes explicitly.
- **Texts in the catalog** (`cli.history`), like every user-facing string.
- **Tested by snapshots** of a fixture history in three modes (Unicode with
  color, Unicode without, plain ASCII) and by checks that the plain mode is
  printable ASCII and that incomparable visits stay apart.

## ADR-057 Team Edition boundary: coordination is paid, the checkup is not
Status: proposed (#13); accepted when the design review of
[team-edition.md](team-edition.md) closes. Refines ADR-014.

- **Paid means across people and repositories.** Team and Enterprise add policy
  packs with org locks, reference sync, a CI policy gate, a team dashboard,
  and (Enterprise) SSO, audit and support. Everything CE has today stays in
  CE: rules, detectors, fixes, UI, API, Action, plugins, presets, locked rules.
- **Seams first.** Each Team feature rests on a CE feature that is useful
  alone: package presets, locked rules from presets, the `TeamReport` export,
  extensible capabilities, and a stable API. The seam ships in CE first, then
  the paid part uses it.
- **Fail open.** A missing or expired license turns Team features off with a
  warning; CE behavior and CI results without Team policy are unchanged.

## ADR-058 Policy packs: data through `extends`, code through plugins
Status: proposed (#13).

A pack is an npm package with `ctxmedic-pack.json`. Its parts get the trust
rule of what they are:

- **Data** (config, locked rules, reference files) loads through `extends`, from
  `<project>/node_modules/<name>` only. It runs nothing, so it needs no opt-in,
  as JSON configs need none (ADR-020). CE reads `config` (package presets); the
  Team add-on reads the rest.
- **Code** (rules) loads through the plugin loader with its existing limits:
  `--plugins` or `CTXMEDIC_PLUGINS=1`, project `node_modules` only, listed in the
  report (ADR-027).
- **Org locks** extend ADR-035: a pack adds rules to the locked set and the same
  `weakens` check applies. `--unlock` stays the user's on their own machine.
  The Team CI gate refuses it, and with `CTXMEDIC_POLICY=strict` any unlocked
  run fails.

## ADR-059 Shared reports: an allowlisted `TeamReport`, two keys to upload
Status: proposed (#13).

- **Allowlist, not redaction.** `TeamReport` is its own Zod schema. It keeps:
  - scores and counts;
  - rule ids, severities, project-relative paths (optionally hashed) and lines;
  - USD and token numbers, with each rule's numeric `data` fields allowlisted.

  It drops every free-text field (messages, card texts, commands, URLs, skill
  names). A new rule's fields are dropped until someone allows them, so the
  schema fails closed.
- **Export in CE, upload in Team.** `checkup --team-report <file>` writes it
  without a network. Only the Team add-on sends it.
- **Two keys.** An upload needs the endpoint and token from the environment (CI
  secrets, never the repository config) and `--upload` on the run.
  `--dry-run` prints the exact payload. The add-on declares a `network-report`
  capability (ADR-051). The CE bundle's network test does not change.
- **Identity.** Repositories are named in config or hashed from the remote URL.
  Developer ids are off unless the org turns them on.

## ADR-060 Team distribution: separate commercial packages, offline license
Status: proposed (#13).

- **Separate packages.** `@ctxmedic/team` (CLI add-on) and
  `@ctxmedic/team-server` (Hono, SQLite or Postgres, Docker image) live outside
  the CE bundle under a commercial license, on a private registry. A license
  check inside source-available code would be one edit from gone, and keeping
  Team out keeps the CE bundle network-free.
- **Public seams only.** The add-on uses the programmatic API (ADR-055),
  plugins, package presets and `TeamReport`. A missing seam is built in CE
  first.
- **Offline license.** An Ed25519-signed token (org, seats, features, expiry) is
  verified locally. There is no phone-home and no usage telemetry. Expiry
  warns for 30 days, then fails open to CE (ADR-057).
- **Self-hosted first.** A hosted dashboard comes after the self-hosted server
  works for design partners.

## ADR-061 Rules on non-English text: weigh characters, skip English wording
Instruction files and skills are written in any language, although ctxmedic's
own text is English (ADR-015).

- **Length limits weigh characters.** A Chinese, Japanese or Korean character
  counts as two (`textWidth`), in the 8-character line filter of ADR-010 and in
  the 40-character minimum for skill descriptions. Before, short Chinese lines
  were dropped and near-identical files scored 0.
- **English wording checks skip other languages.** `ERR_INVALID_SKILL` looks for
  "use", "when" and similar words. A description with non-ASCII letters is not
  judged on them: a missed weak trigger costs less than a false finding on every
  valid skill. Languages written in plain ASCII are still judged as English.
- **The duplicate merge does not use the line filter.** The filter is for
  comparing. The hub gets every line with a letter or digit that the larger file
  lacks, except code fences.

## ADR-062 Health Score badge: a static image link, project files only
`checkup --badge` prints Markdown for a shields.io badge.

- **Static, not live.** A live badge needs a server or a committed JSON file.
  The score is in the image URL, so ctxmedic opens no connection (ADR-008); the
  reader's browser loads the image. The score is as old as the last run. This
  repository compares its badge with the real score in CI.
- **Project files only.** The home folder and session logs differ per person, so
  they are left out, and the visit is not recorded in the history.

## ADR-063 Public site: GitHub Pages from `docs/`, home page and rules only
People search for a problem ("unused MCP servers"), not for a rule id, so each
rule page gets a readable title and its own search description.

- **Built by GitHub from `docs/` on `main`.** Jekyll with the plugins Pages
  already has: no package, no workflow, and the site cannot drift from the docs.
- **Rule pages stay the single source.** The `# ` heading is the page title and
  keeps the rule id; `description` in the front matter is the search snippet. A
  test checks both.
- **Internal documents are excluded** in `docs/_config.yml`. A new file in
  `docs/` is published unless it is listed there.
- **No analytics.** Search Console shows search traffic without a script on the page.

## ADR-064 The public site is built with VitePress
Replaces how ADR-063 builds the site and excludes files. Its decisions on rule
pages, titles and analytics stay.

- **VitePress instead of Jekyll.** The site needs a menu, search and a dark
  theme. VitePress has all three, and the repository already uses Node, pnpm and
  Vite. It is a root dev dependency and never ships in the npm package.
- **Addresses do not change.** Pages keep their `.html` names, because search
  engines already know them.
- **An allowlist decides what is public:** `docs/index.md` and `docs/rules/`.
  Other files in `docs/` are not built.
- **A workflow deploys it** (`.github/workflows/pages.yml`). Pull requests that
  touch the docs build the site too, and the build fails on a dead link.
