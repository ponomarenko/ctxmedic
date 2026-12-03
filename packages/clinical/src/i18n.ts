import type { BuiltinRuleId, CapabilityId, Finding, SectionType } from "@ctxmedic/core";
import { MCP_SCHEMA_TOKENS } from "@ctxmedic/finops";
import { Lang, type Triage } from "./schema.js";

export interface CardText {
  name: string;
  prognosis: (f: Finding) => string;
  action: (f: Finding) => string;
}

/** Every user-facing string. A new language is one more `Messages` object; TypeScript enforces completeness (ADR-015). */
export interface Messages {
  cards: Record<BuiltinRuleId, CardText>;
  /** Card for a rule from outside ctxmedic that brings no card of its own (ADR-026). */
  externalCard: { prognosis: (description: string) => string; action: (docs: string | undefined) => string };
  ui: {
    triage: Record<Triage, string>;
    labs: string;
    prognosis: string;
    health: string;
    savings: string;
    perMonth: string;
    healthy: string;
    opinion: (score: number) => string;
    since: (delta: number) => string;
    manual: string;
    noLogs: string;
    spend: string;
    runRate: string;
    estimatedPrice: string;
    pluginsLoaded: (list: string) => string;
    pluginsSkipped: (names: string) => string;
    unlocked: (list: string) => string;
  };
  cli: {
    noBackups: string;
    rulesColumns: { rule: string; level: string; type: string; fix: string; changed: string };
    rulesHint: (configFile: string) => string;
    capabilities: {
      title: string;
      telemetry: string;
      kinds: Record<"network" | "write" | "execute" | "read" | "protect", string>;
      optIn: string;
      always: string;
      settings: string;
      enforcedBy: string;
      items: Record<CapabilityId, { title: string; does: string }>;
    };
    explain: {
      level: string;
      type: string;
      fix: string;
      source: string;
      sources: { config: string; "session-logs": string };
      yes: string;
      no: string;
      why: string;
      example: string;
      options: string;
      noOptions: string;
      defaultValue: (value: string) => string;
      docs: string;
      unknown: (id: string) => string;
      didYouMean: (ids: string) => string;
      listAll: string;
      ambiguous: (id: string, ids: string) => string;
    };
    /** `ctxmedic history`: trends per project and scan settings (#85, ADR-056). */
    history: {
      none: string;
      score: string;
      cost: string;
      latest: string;
      defaultScan: string;
      visits: (n: number, from: string, to: string) => string;
      noCost: string;
      saves: (usd: string) => string;
      severity: Record<"resuscitation" | "therapy" | "preventive", string>;
    };
    init: {
      /** Starter instruction file: every rule passes on it (#80, ADR-053). */
      instructions: string;
      /** Starter SKILL.md for a procedure skill named `name`. */
      skill: (name: string) => string;
      title: (harness: string) => string;
      created: (file: string) => string;
      linked: (file: string, target: string) => string;
      exists: (file: string) => string;
      next: string;
      unknownHarness: (id: string, ids: string) => string;
      noSkills: (harness: string, ids: string) => string;
      badSkillName: (name: string) => string;
    };
    install: {
      /** SKILL.md that lets an agent run a checkup on request (#79, ADR-054). */
      skill: string;
      /** Block appended to the instruction file of a harness without skills. */
      block: string;
      title: (mode: "install" | "uninstall") => string;
      done: (mode: "install" | "uninstall", file: string, harness: string) => string;
      nothing: (mode: "install" | "uninstall") => string;
      unknownHarness: (id: string, ids: string) => string;
      noneInUse: string;
    };
    restoreHint: string;
    restored: (id: string) => string;
    noAutoFix: string;
    confirmApply: string;
    consultTitle: string;
    askPriority: string;
    priority: { economy: string; balanced: string; quality: string };
    askHarness: string;
    askBudget: string;
    enterNumber: string;
    examining: string;
    treatmentPlan: string;
    overBudget: (usd: number) => string;
    withinBudget: string;
    noAiProvider: string;
    confirmSend: (chars: number, provider: string) => string;
    nothingSent: string;
    consulting: (provider: string) => string;
    secondOpinion: string;
    receiving: (chars: number) => string;
    answeredBy: (model: string) => string;
    aiRefused: string;
    aiTimeout: (seconds: number) => string;
    goodbye: string;
    contradictionsTitle: string;
    rewritesTitle: (tokens: string) => string;
    droppedSuggestions: (n: number) => string;
    suggestionsOnly: string;
    cancelled: string;
    tokenBudget: string;
    noTokenBudget: string;
    tokens: (n: string) => string;
    trimmable: (n: string) => string;
    lines: (start: number, end: number) => string;
    sectionTypes: Record<SectionType, string>;
  };
}

const d = (f: Finding, k: string) => f.data[k] as any;
const n = (x: unknown) => Number(x ?? 0).toLocaleString("en");
const usd = (x: unknown) => `$${Number(x ?? 0).toFixed(2)}`;
const pct = (x: unknown) => `${Math.round(Number(x ?? 0) * 100)}%`;

/** FIN_LARGE_OUTPUT: one prescription per command family. */
const LARGE_OUTPUT_ACTION: Record<string, string> = {
  test: "Let the test runner print failures only: a quiet reporter (`vitest --reporter=dot`, `jest --silent`, `pytest -q`, `go test` without `-v`), or pipe through `| tail -n 50`. Tell the agent to do so in its instructions.",
  install: "Install quietly: `npm install --silent`, `pnpm install --reporter=silent`, `yarn --silent`, `pip install -q`, `cargo build -q`. Progress and the dependency tree are never needed in context.",
  build: "Show the build's errors, not its progress: a quiet flag (`--silent`, `-q`, `--logLevel error`), or write the log to a file and show its tail (`> build.log 2>&1; tail -n 50 build.log`).",
  lint: "Report errors only, one per line: `eslint --quiet --format compact`, `ruff check --quiet`, `tsc --noEmit --pretty false`. Fix a long list in batches by file instead of printing all of it.",
  other: "Write long output to a file and let the agent read the part it needs (`cmd > out.log 2>&1; tail -n 50 out.log`, or `grep` it), instead of printing all of it into context.",
};

const en: Messages = {
  cards: {
    ERR_BROKEN_LINK: {
      name: "Symlink Necrosis",
      prognosis: (f) =>
        d(f, "absolute")
          ? "Works on this machine only. Teammates and CI silently lose these instructions."
          : "The agent silently loses these instructions and runs without them. You will see it ignore rules you think are active.",
      action: (f) => (f.fix ? "Rewrite the link as a relative symlink." : `Restore the target or delete the dead link: ${f.files[0]}`),
    },
    WARN_CONTEXT_BLOAT: {
      name: "Context Obesity",
      prognosis: (f) =>
        `${n(d(f, "tokens"))} tokens ride along with every request. Rules in the middle get "lost in the middle", attention drifts and the bill grows with each turn.`,
      action: (f) => `Move rarely-needed sections into skills or path-scoped rules; keep the always-on core under ${n(d(f, "threshold"))} tokens.`,
    },
    WARN_DUPLICATE_RULES: {
      name: "Instruction Duplication Syndrome",
      prognosis: (f) => `${n(d(f, "wastedTokens"))} duplicated tokens. The copies drift apart and the agents get contradictory orders.`,
      action: (f) =>
        f.fix ? `Merge into ${d(f, "hub")} (hub) and symlink every tool's file to it (spokes).` : "Keep one canonical file and symlink the others to it.",
    },
    ERR_INVALID_SKILL: {
      name: "Skill Amnesia",
      prognosis: () => "The harness cannot discover or trigger this skill reliably. It costs tokens and never helps.",
      action: (f) => `Fix the SKILL.md frontmatter: ${d(f, "problem")}.`,
    },
    CRIT_SECRET_LEAK: {
      name: "Credential Hemorrhage",
      prognosis: (f) =>
        d(f, "exposed")
          ? "One `git add .` away from a public leak. Leaked keys are found by scanners within minutes."
          : "Plain-text keys in config files end up in backups, screenshots and support bundles.",
      action: () => "Rotate the key now, then reference it through an environment variable (`${VAR}`) and git-ignore the file.",
    },
    INFO_UNSUPPORTED_SYNTAX: {
      name: "Cross-Harness Allergy",
      prognosis: (f) =>
        `${d(f, "harness")} reads ${(d(f, "directives") ?? []).join(", ")} as plain text: noise at best, wrong instructions at worst.`,
      action: () => "Move tool-specific directives into that tool's own file, or keep shared files directive-free.",
    },
    INFO_UNUSED_DISABLE: {
      name: "Phantom Prescription",
      prognosis: (f) =>
        `${f.files[0]}:${f.line} silences ${(d(f, "ids") ?? []).join(", ") || "every rule"}, but nothing there needed it. A stale disable hides the next real problem.`,
      action: (f) => `Delete the ctxmedic-disable comment on line ${f.line} of ${f.files[0]}.`,
    },
    WARN_LOCKED_SETTING: {
      name: "Tampered Chart",
      prognosis: (f) =>
        `A project setting (${d(f, "setting")}) tries to hide ${d(f, "rule")}. In a cloned repository or a pull request, that is how a leaked key gets past review and CI. ctxmedic ignored it.`,
      action: (f) =>
        `Remove the setting from ${f.files[0]}. If you need it on your machine, run with --unlock ${d(f, "rule")} (or CTXMEDIC_UNLOCK=${d(f, "rule")}); the report then says the rule was unlocked.`,
    },
    WARN_STALE_REFERENCE: {
      name: "Phantom Limb",
      prognosis: (f) =>
        d(f, "kind") === "script"
          ? `The agent will run \`${d(f, "reference")}\`, fail, and spend turns finding the real script.`
          : `The agent will look for ${d(f, "reference")}, waste turns searching, or follow advice about code that is gone.`,
      action: (f) =>
        d(f, "kind") === "script"
          ? `Update or delete the "${d(f, "reference")}" command on line ${f.line} of ${f.files[0]}.`
          : `Point line ${f.line} of ${f.files[0]} at the file's new path, or delete the reference.`,
    },
    WARN_REPEATED_INSTRUCTION: {
      name: "Echolalia",
      prognosis: (f) =>
        `${n(d(f, "wastedTokens"))} tokens restate an instruction ${d(f, "harness")} already loads. Edit one copy and not the other, and the agent gets two versions of the rule.`,
      action: (f) =>
        f.fix
          ? `Delete line ${f.line} of ${f.files[0]}; \`ctxmedic treat\` removes every repeat inside the file at once.`
          : d(f, "sameFile")
            ? `Delete line ${f.line} of ${f.files[0]}, the repeat of line ${String(d(f, "first")).split(":").pop()}.`
            : `Keep the instruction in one place: delete line ${f.line} of ${f.files[0]} or ${d(f, "first")}.`,
    },
    INFO_NO_EFFECT_INSTRUCTION: {
      name: "Placebo",
      prognosis: (f) =>
        `${n(d(f, "tokens"))} tokens in every session for a line the agent cannot act on: it already tries to write good code, and nothing here says what good means or how to check it.`,
      action: (f) =>
        `Replace line ${f.line} of ${f.files[0]} with a concrete, checkable rule that names a tool, a limit or a command (for example "Run pnpm lint before every commit"), or delete it.`,
    },
    WARN_SKILL_BUDGET: {
      name: "Skill Hypertrophy",
      prognosis: (f) =>
        d(f, "kind") === "overlap"
          ? `Skills ${d(f, "skills")} compete for the same requests: the agent may pick the wrong one, or load both and pay twice.`
          : d(f, "kind") === "descriptions"
            ? `${n(d(f, "tokens"))} tokens of skill names and descriptions sit in every ${d(f, "harness")} session from the start, whether any of the ${n(d(f, "skills"))} skills is used or not.`
            : `${n(d(f, "tokens"))} tokens enter the context every time this skill loads, most of them unrelated to the request at hand.`,
      action: (f) =>
        d(f, "kind") === "overlap"
          ? `Merge the two skills, or rewrite their descriptions so each names its own trigger: ${f.files.join(" and ")}.`
          : d(f, "kind") === "descriptions"
            ? `Bring the total under ${n(d(f, "threshold"))} tokens: remove skills this project never uses and shorten the longest descriptions to one trigger sentence, starting with ${f.files.slice(0, 3).join(", ")}.`
            : `Split ${f.files[0]} under ${n(d(f, "threshold"))} tokens: keep a short summary in SKILL.md and move details into reference files it links to.`,
    },
    INFO_SKILL_STRUCTURE: {
      name: "Missing Care Plan",
      prognosis: (f) =>
        ({
          "mcp-config": "The skill's tool server loads all of its tool definitions into every session, whether the skill runs or not.",
          unnumbered: "Without numbered steps the agent may skip or reorder commands, and nobody can tell which step went wrong.",
          "no-verification": "Nothing tells the agent how to check a step worked, so it moves on after a failure and reports success.",
          "no-recovery": "When a step fails, the agent improvises: it retries the same command, guesses a fix or gives up.",
          "retry-only": "Retrying the same command after a failure usually fails the same way and burns tokens until a timeout.",
        })[d(f, "problem") as string] ?? "",
      action: (f) =>
        ({
          "mcp-config": `Remove the .mcp.json next to ${f.files[0]}; call the tools from a script in the skill, so only the result enters the context.`,
          unnumbered: `Number the steps in ${f.files[0]}, one objective and one command each.`,
          "no-verification": `After each command in ${f.files[0]}, say what output or exit code means it worked before the next step.`,
          "no-recovery": `Add an "Errors" section to ${f.files[0]}: a table of the failures each step can hit and the fix for each.`,
          "retry-only": `Replace "try again" in ${f.files[0]} with each known failure and its concrete fix.`,
        })[d(f, "problem") as string] ?? "",
    },
    WARN_TOOLCHAIN_OVERLAP: {
      name: "Double Prescription",
      prognosis: (f) =>
        d(f, "kind") === "contradiction"
          ? `The instruction says ${d(f, "claimed")}, the toolchain enforces ${d(f, "enforced")}. The agent writes one style and the formatter or linter rewrites or rejects it, every time.`
          : `${n(d(f, "tokens"))} tokens in every session repeat what ${d(f, "enforcedBy")} already enforces. The tool is the source of truth; the copy can only drift from it.`,
      action: (f) =>
        d(f, "kind") === "contradiction"
          ? `Fix line ${f.line} of ${f.files[0]} to match ${d(f, "enforcedBy")}, or change the config if the instruction is right. Better: delete the line and let the tool decide.`
          : `Delete line ${f.line} of ${f.files[0]}; if the agent needs a hint, say "run the formatter" once instead of listing its settings.`,
    },
    INFO_OFF_STACK_INSTRUCTION: {
      name: "Transplant Rejection",
      prognosis: (f) =>
        `${n(d(f, "tokens"))} tokens in every session for ${d(f, "technologies")}, which no manifest of this project declares. Copied from another project, the line confuses the agent or makes it reach for the wrong tool.`,
      action: (f) =>
        `Delete line ${f.line} of ${f.files[0]}, or rewrite it for this project's stack. If the project really uses ${d(f, "technologies")}, declare it in a manifest or add it to this rule's "allow" option.`,
    },
    INFO_PATH_SCOPED_INSTRUCTION: {
      name: "Misplaced Dose",
      prognosis: (f) =>
        `${n(d(f, "tokens"))} tokens about ${d(f, "folder")}/ load in every session, also when the agent works elsewhere, and dilute the rules that apply there.`,
      action: (f) =>
        d(f, "targets")
          ? `Move ${d(f, "kind") === "section" ? "the section" : "the line"} at ${f.files[0]}:${f.line} into the folder-scoped file of each harness: ${d(f, "targets")}.`
          : `Move ${d(f, "kind") === "section" ? "the section" : "the line"} at ${f.files[0]}:${f.line} into a file that loads only for ${d(f, "folder")}/; this harness has no folder-scoped rules ctxmedic knows of.`,
    },
    FIN_REPEATED_READ: {
      name: "Perseveration",
      prognosis: (f) =>
        `${n(d(f, "repeats"))} reads of files that had not changed put ${n(d(f, "wastedTokens"))} tokens into context a second time. Each copy then rides along on every later step (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days).`,
      action: (f) =>
        `Read once and refer back: give reads a line range (offset and limit), read the symbol instead of the whole file, or turn on a read cache in the harness. Most repeated: ${d(f, "worstFile")} (${n(d(f, "worstRepeats"))} repeats).`,
    },
    FIN_REPEATED_FETCH: {
      name: "Echolalia",
      prognosis: (f) =>
        `${n(d(f, "repeats"))} fetches of pages already in context put ${n(d(f, "wastedTokens"))} tokens into it again, carried on every later step (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days).`,
      action: (f) =>
        `Fetch a page once and refer back: ask everything you need from it in one fetch, or save it to a file the agent can read in parts. Most fetched: ${d(f, "worstUrl")} (${n(d(f, "worstRepeats"))} repeats).`,
    },
    FIN_LARGE_READ: {
      name: "Gluttony",
      prognosis: (f) =>
        `${n(d(f, "reads"))} large file read(s) put ${n(d(f, "tokens"))} tokens into context, ${n(d(f, "excessTokens"))} of them beyond a narrow read. Each is written to the prompt cache once, then read back on every later step until compaction (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days).`,
      action: (f) =>
        `Read the part you need: search first (\`grep -n\`, a symbol search), then read a line range (offset and limit, \`sed -n '120,180p'\`). Costliest: ${d(f, "worstFile")} (${n(d(f, "worstTokens"))} tokens per read).`,
    },
    FIN_LARGE_IMAGE: {
      name: "Hyperopia",
      prognosis: (f) =>
        `${n(d(f, "images"))} image(s) put ${n(d(f, "tokens"))} tokens into context, ${n(d(f, "excessTokens"))} of them beyond a ${n(d(f, "keepTokens"))}-token image. Each stays there until compaction (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days). Largest: ${d(f, "largestSize")} px.`,
      action: () =>
        "Send what the task needs to see: crop to the element or region, or downscale before sending (a 800 × 600 screenshot costs about 640 tokens, a full-screen one about 1,500). Use a smaller browser window for screenshots, or read the page as text when the layout does not matter.",
    },
    FIN_REPEATED_SKILL: {
      name: "Relapse",
      prognosis: (f) =>
        `${n(d(f, "repeats"))} skill loads put instructions the agent already had into context again: ${n(d(f, "wastedTokens"))} tokens, then carried on every later step (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days).`,
      action: (f) =>
        `Load each skill once per session: avoid re-running its slash command in loops, and start the skill with a short summary so a reload costs little. Most reloaded: ${d(f, "worstSkill")} (${n(d(f, "worstRepeats"))} repeats).`,
    },
    FIN_UNUSED_SKILL: {
      name: "Vestigial Organ",
      prognosis: (f) =>
        `${n(d(f, "descriptionTokens"))} tokens of skill names and descriptions ride in every request, and in ${d(f, "days")} days of ${d(f, "harness")} sessions the agent never loaded ${d(f, "skills")}.`,
      action: (f) => `Delete the skills this project no longer needs, or move them out of the skill folder until it does: ${f.files.join(", ")}.`,
    },
    FIN_COSTLY_SKILL: {
      name: "Hyperactive Gland",
      prognosis: (f) =>
        `Each use of "${d(f, "skill")}" costs about ${d(f, "meanUsd")} USD, ${d(f, "ratio")}x the median of your skills (${d(f, "medianUsd")} USD), over ${n(d(f, "calls"))} uses. The cost covers the whole turn the skill ran in, so the saving is an estimate.`,
      action: (f) =>
        `Rewrite ${f.files[0] ?? `the skill "${d(f, "skill")}"`}: move deterministic steps into a script that returns only the result, hand heavy work to a cheaper subagent that returns a short summary, and load details from reference files on demand. Check its INFO_SKILL_STRUCTURE and WARN_SKILL_BUDGET findings first.`,
    },
    FIN_REPEATED_COMMAND: {
      name: "Checking Compulsion",
      prognosis: (f) =>
        `\`${d(f, "command")}\` ran ${n(d(f, "count"))} times in a row with no file changed in between. Each run returns output the agent already has: ${n(d(f, "wastedTokens"))} tokens again, carried on every later step.`,
      action: (f) =>
        `Run it once and keep the result: pipe long output through \`| tail -n 50\`, save it to a file the agent can read in parts, or tell the agent in its instructions to re-run \`${d(f, "command")}\` only after a change.`,
    },
    FIN_COMPACTION_REREAD: {
      name: "Retrograde Amnesia",
      prognosis: (f) =>
        `After ${n(d(f, "compactions"))} compaction(s) the agent read ${n(d(f, "rereads"))} file(s) again that it had read before: ${n(d(f, "tokens"))} tokens the summary did not keep, paid for a second time and carried until the next compaction.`,
      action: (f) =>
        `Keep sessions short enough not to compact, or start a new one from a hand-off note. If you compact, ask the summary to keep the files read and edited and what they contain (for example \`/compact keep the list of files and their key facts\`). Most re-read: ${d(f, "worstFile")} (${n(d(f, "worstRereads"))} times).`,
    },
    FIN_LARGE_OUTPUT: {
      name: "Logorrhea",
      prognosis: (f) =>
        `${n(d(f, "results"))} ${d(f, "family")} output(s) put ${n(d(f, "tokens"))} tokens into context, ${n(d(f, "excessTokens"))} of them beyond what a trimmed output keeps. They stay there until compaction (${n(d(f, "carriedTokens"))} token-steps in ${d(f, "days")} days). Largest: ${n(d(f, "maxTokens"))} tokens from \`${d(f, "command")}\`.`,
      action: (f) => LARGE_OUTPUT_ACTION[String(d(f, "family"))] ?? LARGE_OUTPUT_ACTION.other!,
    },
    FIN_BLOAT_IGNORE: {
      name: "Indexing Bloat",
      prognosis: (f) => `${d(f, "harness")} indexes build output and lockfiles. Search results fill with junk and retrieval burns tokens.`,
      action: (f) => `Create ${d(f, "ignoreFile")} with the standard exclusions.`,
    },
    FIN_UNUSED_MCP: {
      name: "Toxic MCP Syndrome",
      prognosis: (f) =>
        `${n(d(f, "schemaTokens"))} tokens of tool schemas (${d(f, "estimated") === false ? "measured from session logs" : `estimated at ${n(MCP_SCHEMA_TOKENS)} per server`}) in every request for a server nobody calls.`,
      action: (f) =>
        d(f, "scope") === "global"
          ? `Move "${d(f, "server")}" from the global config into the project-level MCP config of the projects that need it.`
          : `Remove "${d(f, "server")}" from ${f.files[0]} or disable it until needed.`,
    },
    FIN_MODEL_OVERKILL: {
      name: "Model Overkill",
      prognosis: (f) => `${d(f, "sessions")} trivial sessions paid frontier prices (${usd(d(f, "costUsd"))} in ${d(f, "days")} days).`,
      action: (f) => `Route one-shot tasks, routine skills and subagents to ${d(f, "suggested")} (set \`model:\` in the skill/agent frontmatter).`,
    },
    FIN_CONTEXT_SNOWBALL: {
      name: "Context Snowball",
      prognosis: (f) =>
        `Worst case: ${d(f, "worstSteps")} steps, peak context ${n(d(f, "worstMaxContext"))} tokens. Each step re-reads the whole history; quality drops as it grows.`,
      action: () => "Run /compact at task milestones and /clear between unrelated tasks; enable auto-compact.",
    },
    FIN_CACHE_MISS: {
      name: "Prompt Cache Thrashing",
      prognosis: (f) => `Cache hit ratio ${pct(d(f, "cacheHitRatio"))}: you pay full price for context the provider could serve at ~10%.`,
      action: () => "Keep instructions static: no dates, branch names or random IDs at the top; avoid switching models mid-session.",
    },
  },
  externalCard: {
    prognosis: (description) => `Reported by a rule from outside ctxmedic: ${description}.`,
    action: (docs) => (docs ? `See the rule's docs: ${docs}` : "See the docs of the plugin that provides this rule."),
  },
  ui: {
    triage: { resuscitation: "🔴 Resuscitation", therapy: "🟡 Therapy", preventive: "🟢 Preventive" },
    labs: "Vitals",
    prognosis: "Prognosis",
    health: "Health Score",
    savings: "Potential savings",
    perMonth: "/mo",
    healthy: "No complaints. The patient is healthy.",
    opinion: (s) =>
      s >= 90
        ? "Excellent condition. Only preventive care needed."
        : s >= 70
          ? "Stable, but a few conditions need therapy."
          : s >= 40
            ? "The patient needs treatment soon."
            : "Critical condition. Start with the red cards right now.",
    since: (x) => (x === 0 ? "unchanged since the last visit" : x > 0 ? `+${x} since the last visit` : `${x} since the last visit`),
    manual: "manual treatment",
    noLogs: "No session logs found: FinOps analysis skipped.",
    spend: "Spend",
    runRate: "run rate",
    estimatedPrice: "≈ model not in the price table: estimated at Sonnet-class rates",
    pluginsLoaded: (list) => `plugins: ${list}`,
    pluginsSkipped: (names) => `plugins not loaded: ${names}. Run with --plugins to load them (their code runs with ctxmedic's rights).`,
    unlocked: (list) => `Security rules unlocked for this run: ${list}. Project settings may hide their findings.`,
  },
  cli: {
    noBackups: "No backups in .ctxmedic/backups: nothing to restore.",
    rulesColumns: { rule: "Rule", level: "Level", type: "Type", fix: "Fix", changed: "Changed options" },
    rulesHint: (configFile) => `Levels and options come from ${configFile}. Docs: docs/rules/<RULE>.md`,
    capabilities: {
      title: "What this ctxmedic build can do",
      telemetry: "Telemetry: none. Nothing is sent anywhere unless a feature below that uses the network is turned on.",
      kinds: { network: "network", write: "writes", execute: "runs code", read: "reads", protect: "protects" },
      optIn: "off unless turned on",
      always: "always",
      settings: "Controlled by",
      enforcedBy: "Enforced in",
      items: {
        "network-ai": {
          title: "AI second opinion",
          does: "Only `consult --ai` sends anything off this machine: your instruction files with secrets redacted, to local Ollama or to Anthropic or OpenAI with your own key. For a remote provider it shows the size and asks first.",
        },
        "network-ui": {
          title: "Local Web UI",
          does: "`ctxmedic ui` serves the UI on 127.0.0.1 only. Requests that change anything need the token generated for that run.",
        },
        plugins: {
          title: "Plugins",
          does: "Rules from npm packages listed in ctxmedic.config.json. Their code runs with ctxmedic's rights and is not covered by this list (it could use the network), so they load only with --plugins or CTXMEDIC_PLUGINS=1.",
        },
        "write-project": {
          title: "Fixes to your files",
          does: "Only `treat` and `restore` change project files, through applyFix: every original is backed up to .ctxmedic/backups first. Files with uncommitted git changes are refused without --force, and paths outside the project are refused without --global.",
        },
        "write-state": {
          title: "Its own state",
          does: "Every run writes its own files to ~/.ctxmedic: history.json (Health Score visits), cache.json (session-log aggregates, no content) and profile.json (consult answers).",
        },
        "run-programs": {
          title: "Other programs",
          does: "It runs `git` read-only (status and repo checks), and `ui` opens your browser at its local address.",
        },
        "read-home": {
          title: "Global configs",
          does: "It reads AI tool configs in your home directory (~/.claude, ~/.cursor, ~/.codex and others), read-only.",
        },
        "read-logs": {
          title: "Session logs",
          does: "It reads local session logs of Claude Code, Codex and Cursor, read-only, to estimate token spend. Only aggregates are cached.",
        },
        secrets: {
          title: "Secret masking",
          does: "Secrets found in configs are masked in every output: terminal, JSON, UI and anything sent to an AI. A checked-in config cannot turn off security rules; --unlock or CTXMEDIC_UNLOCK must say so for the run.",
        },
      },
    },
    explain: {
      level: "Level",
      type: "Type",
      fix: "Auto-fix",
      source: "Reads",
      sources: { config: "config files", "session-logs": "session logs" },
      yes: "yes",
      no: "no",
      why: "Why",
      example: "Example",
      options: "Options (effective values)",
      noOptions: "No options.",
      defaultValue: (value) => `default ${value}`,
      docs: "Docs",
      unknown: (id) => `Unknown rule: ${id}.`,
      didYouMean: (ids) => `Did you mean: ${ids}?`,
      listAll: "List all rules: ctxmedic rules",
      ambiguous: (id, ids) => `${id} matches several rules: ${ids}. Give the full id.`,
    },
    history: {
      none: "No visits yet. Run `ctxmedic checkup`.",
      score: "Score",
      cost: "Cost",
      latest: "Latest",
      defaultScan: "default scan",
      visits: (n, from, to) => `${n} visit${n === 1 ? "" : "s"}, ${from === to ? from : `${from} to ${to}`}`,
      noCost: "no session logs analyzed",
      saves: (usd) => `could save ${usd}/mo`,
      severity: { resuscitation: "critical", therapy: "warning", preventive: "info" },
    },
    init: {
      instructions: `# Project instructions

<!-- Written by ctxmedic init. Replace each comment with facts about this project, then delete the comment.
Keep this file short: it loads into every session. Put what applies to one folder in that folder's own file. -->

## Commands

<!-- The exact commands to install, build, test and lint, in backticks. -->

## Conventions

<!-- What the agent cannot infer from the code: naming, error handling, files and folders not to touch. -->

## Before you finish

<!-- What to run and check before a task counts as done. -->
`,
      skill: (name) => `---
name: ${name}
description: <What this skill does.> Use when <the request or situation that should load it>.
---

# ${name}

<!-- Written by ctxmedic init. Replace each comment, then delete it. -->

## Steps

1. <!-- First step, with its command in backticks. -->
2. <!-- Next step, with its command in backticks. -->
3. Verify the result: <!-- what output or exit code shows it worked. -->

## If a step fails

<!-- For each failure you know of: how to recognize it and what to do instead of retrying. -->
`,
      title: (harness) => `ctxmedic init: starter files for ${harness}`,
      created: (file) => `created ${file}`,
      linked: (file, target) => `linked ${file} → ${target}, so every harness reads the same rules`,
      exists: (file) => `${file} already exists, left as it is`,
      next: "Fill in the comments, then run ctxmedic checkup.",
      unknownHarness: (id, ids) => `unknown harness "${id}"; one of: ${ids}`,
      noSkills: (harness, ids) => `${harness} has no project skills; --skill works with: ${ids}`,
      badSkillName: (name) => `"${name}" is not a skill name: use lowercase letters, digits and hyphens (at most 64)`,
    },
    install: {
      skill: `---
name: ctxmedic
description: Checks the health and token cost of this project's AI coding setup with ctxmedic. Use when the user asks to check, lint, diagnose or clean up instruction files (CLAUDE.md, AGENTS.md), rules, skills or MCP servers, or asks why agent sessions cost so much.
---

# ctxmedic

## Steps

1. Run \`npx ctxmedic checkup --no-global --json\` and read \`diagnoses\`: each has a severity, a message, the files it names and a prescription (\`rx\`).
2. Report the findings to the user, most severe first, with the file each one names.
3. For a finding the user asks about, run \`npx ctxmedic explain <RULE_ID>\`.
4. To fix, run \`npx ctxmedic treat --all --dry-run\` and show what would change. Apply it with \`npx ctxmedic treat --all -y\` only when the user agrees.
5. Verify: run the checkup again and check that the Health Score went up and the fixed findings are gone.

## If a step fails

- Exit code 1 from checkup is not a failure: it means there are 🔴 findings. Exit code 2 means ctxmedic could not run; show the user its error message.
- If treat refuses because of uncommitted changes, ask the user to commit first instead of passing \`--force\`.
- If npx cannot find ctxmedic, ask the user to install it (\`npm i -D ctxmedic\`).
`,
      block: `## AI config health

When asked to check, lint or diagnose this project's AI coding setup (instruction files, rules, skills, MCP servers) or its token cost, run \`npx ctxmedic checkup --no-global\` and report the findings, most severe first. \`npx ctxmedic explain <RULE_ID>\` explains a finding. \`npx ctxmedic treat --all --dry-run\` previews the automatic fixes; apply them only when the user agrees.`,
      title: (mode) => `ctxmedic ${mode}`,
      done: (mode, file, harness) => `${mode === "install" ? "installed in" : "removed from"} ${file} (${harness})`,
      nothing: (mode) => (mode === "install" ? "already installed, nothing to change" : "not installed, nothing to remove"),
      unknownHarness: (id, ids) => `unknown harness "${id}"; one of: all, ${ids}`,
      noneInUse: "no harness's instruction file found here; name one: ctxmedic install claude-code (or run ctxmedic init first)",
    },
    restoreHint: "Undo a fix: ctxmedic restore <backup> (or latest)",
    restored: (id) => `Restored backup ${id}`,
    noAutoFix: "No auto-fix: follow the prescription by hand.",
    confirmApply: "Apply? (originals are backed up to .ctxmedic/backups)",
    consultTitle: "🩺 ctxmedic consultation",
    askPriority: "What matters most to you?",
    priority: { economy: "Saving tokens and money", balanced: "Balanced", quality: "Maximum answer quality" },
    askHarness: "Your main AI tool?",
    askBudget: "Monthly AI budget in $ (empty = no limit)",
    enterNumber: "Enter a number",
    examining: "Examining the patient",
    treatmentPlan: "Treatment plan",
    overBudget: (x) => `Over budget by $${x.toFixed(2)}/mo`,
    withinBudget: "Within budget",
    noAiProvider: "No Ollama, ANTHROPIC_API_KEY or OPENAI_API_KEY: AI review skipped.",
    confirmSend: (chars, provider) => `Send ${chars.toLocaleString("en")} characters of your instructions (secrets redacted) to ${provider}?`,
    nothingSent: "Nothing was sent.",
    consulting: (provider) => `Consulting ${provider}`,
    secondOpinion: "Second opinion",
    receiving: (chars) => `Receiving the review (${n(chars)} characters)`,
    answeredBy: (model) => `Second opinion from ${model}`,
    aiRefused: "The model declined to review this configuration.",
    aiTimeout: (seconds) => `No answer for ${seconds} s. Set CTXMEDIC_AI_TIMEOUT_MS to wait longer.`,
    goodbye: "Get well soon! Follow-up: ctxmedic checkup",
    contradictionsTitle: "Contradictions",
    rewritesTitle: (tokens) => `Shorter wording (saves ${tokens} tokens per request)`,
    droppedSuggestions: (n) => `${n} suggestion(s) dropped: they pointed at lines that do not exist or misquoted them.`,
    suggestionsOnly: "Suggestions only: no file was changed. Edit the lines yourself, then run `ctxmedic checkup`.",
    cancelled: "Cancelled",
    tokenBudget: "Token budget by section",
    noTokenBudget: "No instruction, rule or skill files to measure.",
    tokens: (n) => `${n} tokens`,
    trimmable: (n) => `${n} tokens trimmable`,
    lines: (start, end) => (start === end ? `line ${start}` : `lines ${start}-${end}`),
    sectionTypes: { rules: "rules", examples: "examples", tables: "tables", prose: "prose", headings: "headings", decoration: "decoration", metadata: "metadata" },
  },
};

const catalogs: Record<Lang, Messages> = { en };

export type UiText = Messages["ui"];
export const messages = (lang: Lang): Messages => catalogs[lang];
export const cards = (lang: Lang) => catalogs[lang].cards;
export const t = (lang: Lang): UiText => catalogs[lang].ui;
/** Unknown or not-yet-supported codes fall back to English. */
export const resolveLang = (x?: string): Lang => {
  const r = Lang.safeParse((x ?? process.env.CTXMEDIC_LANG ?? "en").slice(0, 2).toLowerCase());
  return r.success ? r.data : "en";
};
